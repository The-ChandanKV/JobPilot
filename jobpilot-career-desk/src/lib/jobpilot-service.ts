import type {
  BackendCallFailure,
  BackendCallResult,
  BackendSearchResponse,
  BackendStatus,
  CompileInput,
  CompileOutcome,
  ManualInput,
  JobListing,
  PayAssessment,
  PayConverted,
  PayEvidence,
  PayStatus,
  ProfileData,
  SearchInput,
  SourceDiagnostic,
  WorkspaceState,
} from "./jobpilot-types.ts";
import { safeHttpsUrl, withLocalMatch } from "./jobpilot-utils.ts";
import { qualifyingJob, isBangaloreJob } from "./jobpilot-policy.ts";
import { upgradeImport } from "./resume-parse.ts";

const emptyWorkspace: WorkspaceState = {
  version: 1, jobs: [], applications: [], selectedJobId: "", resumeTex: "",
  profile: {
    name: "", email: "", phone: "", city: "", workEligibility: "", skills: [],
    summary: "", experienceYears: "", experience: "", education: "",
  },
};

const STORAGE_KEY = "jobpilot.private-workspace.v2";
const API_BASE = "/api";

export interface JobPilotService {
  load(): WorkspaceState;
  save(state: WorkspaceState): boolean;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

function readString(record: Record<string, unknown>, key: string, fallback = "") {
  const value = record[key];
  return typeof value === "string" ? value : fallback;
}

function readNumber(record: Record<string, unknown>, key: string, fallback: number | null) {
  const value = record[key];
  return typeof value === "number" && Number.isFinite(value) ? value : fallback;
}

function readStringArray(value: unknown) {
  return Array.isArray(value) ? value.filter((item): item is string => typeof item === "string") : [];
}

function validProfile(profile: unknown) {
  if (!isRecord(profile)) return false;
  if (["headline","linkedin","github","website","projects","certifications","additional","importedText","resumeName"]
    .some(key => key in profile && typeof profile[key] !== "string")) return false;
  return Object.keys(emptyWorkspace.profile).every(key => key === "skills" ?
    Array.isArray(profile[key]) && profile[key].every(item => typeof item === "string") :
    typeof profile[key] === "string");
}

function isWorkspaceState(value: unknown): value is WorkspaceState {
  if (!isRecord(value)) return false;
  return (
    value["version"] === 1 &&
    validProfile(value["profile"]) &&
    Array.isArray(value["jobs"]) &&
    value["jobs"].every(job => isRecord(job) && typeof job["id"] === "string" && typeof job["title"] === "string" &&
      typeof job["company"] === "string" && isRecord(job["salary"]) &&
      ["skills", "matchedSkills", "missingSkills"].every(key => Array.isArray(job[key]) && job[key].every(item => typeof item === "string"))) &&
    Array.isArray(value["applications"]) &&
    value["applications"].every(item => isRecord(item) && ["jobId","id","notes","stage","stageDate","resumeChangeNotes"].every(key => typeof item[key] === "string")) &&
    typeof value["resumeTex"] === "string" &&
    (value["templateName"] === undefined || typeof value["templateName"] === "string") &&
    typeof value["selectedJobId"] === "string"
  );
}

export const localJobPilotService: JobPilotService = {
  load() {
    if (typeof window === "undefined") return emptyWorkspace;
    try {
      const stored = window.localStorage.getItem(STORAGE_KEY);
      if (!stored) return emptyWorkspace;
      const parsed: unknown = JSON.parse(stored);
      if (!isWorkspaceState(parsed)) return emptyWorkspace;
      // Retain old tracker records and user-entered data without reopening an out-of-area job.
      const tracked = new Set(parsed.applications.map(record => record.jobId));
      const profile = upgradeImport(parsed.profile);
      const jobs = parsed.jobs
        .filter(job => tracked.has(job.id) || job.id.startsWith("local-role-") ||
          ((!job.expiresAt || job.expiresAt > Date.now()) && isBangaloreJob(job)))
        .map(job => ({
          ...job, pay: parsePay(job.pay), sourceUrl: safeHttpsUrl(job.sourceUrl),
          applicationUrl: safeHttpsUrl(job.applicationUrl),
          unavailable: job.unavailable || (!!job.expiresAt && job.expiresAt <= Date.now()) || !isBangaloreJob(job),
        })).map(job => job.isSample ? job : withLocalMatch(job, profile));
      const selectedJobId = jobs.find(job => job.id === parsed.selectedJobId && isBangaloreJob(job))?.id ?? "";
      return { ...parsed, jobs, selectedJobId, profile };
    } catch {
      return emptyWorkspace;
    }
  },
  save(state) {
    if (typeof window === "undefined") return false;
    try {
      window.localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
      return true;
    } catch {
      return false;
    }
  },
};

/* ----------------------------- API transport ----------------------------- */

interface JsonOk {
  ok: true;
  payload: unknown;
}

async function requestJson(
  path: string,
  method: "GET" | "POST",
  body: unknown,
  timeoutMs: number,
): Promise<JsonOk | BackendCallFailure> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  const headers: Record<string, string> = { Accept: "application/json" };
  const init: RequestInit = {
    method,
    headers,
    mode: "same-origin",
    referrerPolicy: "no-referrer",
    credentials: "omit",
    cache: "no-store",
    redirect: "error",
    signal: controller.signal,
  };
  if (method === "POST") {
    headers["Content-Type"] = "application/json";
    init.body = JSON.stringify(body);
  }
  let response: Response;
  try {
    response = await fetch(`${API_BASE}${path}`, init);
  } catch (error) {
    clearTimeout(timer);
    const aborted = error instanceof Error && error.name === "AbortError";
    return {
      ok: false,
      reason: aborted ? "timeout" : "network",
      message: aborted
        ? "The local JobPilot API did not answer in time. Check the server window and try again."
        : "The local JobPilot API is not reachable. Start JobPilot locally on port 8765 and serve this UI from the same origin.",
      code: null,
    };
  }
  try {
    const contentType = response.headers.get("content-type") ?? "";
    if (!contentType.toLowerCase().includes("application/json")) {
      return {
        ok: false,
        reason: "not_connected",
        message:
          "The local JobPilot API is not connected at this address (the response was not JSON). Build the UI and open it from the JobPilot server at http://127.0.0.1:8765.",
        code: null,
      };
    }
    let payload: unknown;
    try {
      payload = await response.json();
    } catch {
      return {
        ok: false,
        reason: "invalid_response",
        message: "The local API returned unreadable JSON.",
        code: null,
      };
    }
    if (!response.ok) {
      const errorRecord = isRecord(payload) && isRecord(payload["error"]) ? payload["error"] : null;
      return {
        ok: false,
        reason: "http_error",
        message: errorRecord ? readString(errorRecord, "message", "The request failed.") : `The request failed (HTTP ${response.status}).`,
        code: errorRecord ? readString(errorRecord, "code", "") || null : null,
      };
    }
    return { ok: true, payload };
  } finally {
    clearTimeout(timer);
  }
}

/* ------------------------------ Validators ------------------------------- */

const PAY_STATUSES: PayStatus[] = ["eligible", "ineligible", "uncertain", "unknown"];

function readPayStatus(value: unknown): PayStatus {
  return PAY_STATUSES.find((status) => status === value) ?? "unknown";
}

function parseEvidence(value: unknown): PayEvidence[] {
  if (!Array.isArray(value)) return [];
  const evidence: PayEvidence[] = [];
  for (const item of value) {
    if (!isRecord(item)) continue;
    evidence.push({
      source: readString(item, "source"),
      label: readString(item, "label"),
      detail: readString(item, "detail"),
    });
  }
  return evidence;
}

function parseConverted(value: unknown): PayConverted | null {
  if (!isRecord(value)) return null;
  return {
    currency: readString(value, "currency"),
    rate: readNumber(value, "rate", null),
    lowLpa: readNumber(value, "lowLpa", null),
    highLpa: readNumber(value, "highLpa", null),
    centralLowLpa: readNumber(value, "centralLowLpa", null),
    centralHighLpa: readNumber(value, "centralHighLpa", null),
  };
}

function parsePay(value: unknown): PayAssessment | null {
  if (!isRecord(value)) return null;
  const posted = isRecord(value["posted"]) ? value["posted"] : {};
  return {
    thresholdInr: readNumber(value, "thresholdInr", 1500000) ?? 1500000,
    thresholdLpa: readNumber(value, "thresholdLpa", 15) ?? 15,
    status: readPayStatus(value["status"]),
    canProceed: value["canProceed"] === true,
    reviewed: value["reviewed"] === true,
    decision: readString(value, "decision", "blocked"),
    confidence: readString(value, "confidence", "none"),
    label: readString(value, "label", "Pay needs review"),
    tone: readString(value, "tone", "unknown"),
    summary: readString(value, "summary", "No pay summary is available."),
    reviewRequired: value["reviewRequired"] !== false,
    excludedByRule: value["excludedByRule"] === true,
    posted: {
      text: readString(posted, "text"),
      source: readString(posted, "source", "none"),
      sourceLabel: readString(posted, "sourceLabel", "Pay evidence"),
    },
    converted: parseConverted(value["converted"]),
    evidence: parseEvidence(value["evidence"]),
    assumptions: readStringArray(value["assumptions"]),
    ambiguities: readStringArray(value["ambiguities"]),
  };
}

function parseJob(value: unknown, profile: ProfileData): JobListing | null {
  if (!isRecord(value)) return null;
  const title = readString(value, "title");
  const company = readString(value, "company");
  const id = readString(value, "id");
  if (!title || !company || !id) return null;
  const remote = value["remote"] === true;
  const rawUrl = readString(value, "url") || null;
  const rawApplicationUrl = readString(value, "applicationUrl") || rawUrl;
  const description = readString(value, "description");
  const tags = readStringArray(value["tags"]);
  const pay = parsePay(value["pay"]);
  const rawSalary = readString(value, "salary");
  const payText = pay?.posted.text || rawSalary;
  const converted = pay?.converted ?? null;
  const source = readString(value, "source", "search");
  const base: JobListing = {
    id,
    title,
    company,
    location: readString(value, "location", "Not specified"),
    workMode: remote ? "Remote" : readString(value, "workMode", "Not specified"),
    employmentType: readString(value, "employmentType") || "Not specified",
    summary: description.length > 260 ? `${description.slice(0, 257).trimEnd()}…` : description || "No description was provided by the source.",
    description,
    source,
    sourceLabel: readString(value, "sourceLabel", source),
    sourceUrl: safeHttpsUrl(rawUrl),
    companyUrl: null,
    applicationUrl: safeHttpsUrl(rawApplicationUrl),
    remote,
    publishedAt: readString(value, "publishedAt"),
    expiresAt: readNumber(value, "expiresAt", 0) ?? 0,
    minimumYears: readNumber(value, "minimumYears", null) ?? undefined,
    dailyListing: value["dailyListing"] === true,
    salary: {
      disclosure: payText ? "disclosed" : "undisclosed",
      minLpa: converted?.lowLpa ?? null,
      maxLpa: converted?.highLpa ?? null,
      evidence: payText || "No numeric pay evidence in the posting.",
      uncertainty: pay && pay.confidence === "high" ? "low" : "high",
      reviewed: pay?.reviewed === true,
    },
    pay,
    skills: tags,
    matchedSkills: [],
    missingSkills: tags,
    match: 0,
    isSample: false,
  };
  return isBangaloreJob(base) ? withLocalMatch(base, profile) : null;
}

function parseDiagnostics(value: unknown): SourceDiagnostic[] {
  if (!Array.isArray(value)) return [];
  const sources: SourceDiagnostic[] = [];
  for (const item of value) {
    if (!isRecord(item)) continue;
    sources.push({
      asOf: readString(item, "asOf"),
      partial: item["partial"] === true,
      id: readString(item, "id"),
      label: readString(item, "label", readString(item, "id")),
      ok: item["ok"] === true,
      count: readNumber(item, "count", 0) ?? 0,
      error: readString(item, "error") || null,
    });
  }
  return sources;
}

function parseEngine(value: unknown) {
  if (!isRecord(value)) return { name: null, available: false };
  return { name: readString(value, "name") || null, available: value["available"] === true };
}

function parseStatus(payload: unknown): BackendStatus | null {
  if (!isRecord(payload) || payload["ok"] !== true) return null;
  const pdf = isRecord(payload["pdf"]) ? payload["pdf"] : null;
  const frontend = isRecord(payload["frontend"]) ? payload["frontend"] : null;
  const extension = isRecord(payload["extension"]) ? payload["extension"] : null;
  const payRule = isRecord(payload["payRule"]) ? payload["payRule"] : null;
  const limits = isRecord(payload["limits"]) ? payload["limits"] : null;
  if (!pdf || !frontend || !extension || !payRule || !limits) return null;
  return {
    name: readString(payload, "name", "JobPilot"),
    portalsConfigured: payload["portalsConfigured"] === true,
    version: readString(payload, "version", "unknown"),
    origin: readString(payload, "origin"),
    pdf: {
      browser: parseEngine(pdf["browser"]),
      latex: parseEngine(pdf["latex"]),
      autoEngine: readString(pdf, "autoEngine") || null,
      pageCountParser: parseEngine(pdf["pageCountParser"]),
      onePageGate: readString(pdf, "onePageGate", "Page gate status unknown"),
    },
    frontend: {
      mode: readString(frontend, "mode"),
      built: frontend["built"] === true,
      hint: readString(frontend, "hint"),
    },
    extension: {
      id: readString(extension, "id"),
      allowedOrigins: readStringArray(extension["allowedOrigins"]),
    },
    payRule: {
      thresholdInr: readNumber(payRule, "thresholdInr", 1500000) ?? 1500000,
      thresholdLpa: readNumber(payRule, "thresholdLpa", 15) ?? 15,
      comparison: readString(payRule, "comparison", "strictly above"),
      fxReferenceDate: readString(payRule, "fxReferenceDate"),
      fxBandPercent: readNumber(payRule, "fxBandPercent", 3) ?? 3,
      note: readString(payRule, "note"),
    },
    limits: {
      maxLatexChars: readNumber(limits, "maxLatexChars", 120000) ?? 120000,
      maxBodyBytes: readNumber(limits, "maxBodyBytes", 307200) ?? 307200,
    },
  };
}

function validPdfBytes(encoded: string) {
  if (!encoded.startsWith("JVBERi0")) return false;
  try {
    return atob(encoded).startsWith("%PDF-");
  } catch {
    return false;
  }
}

export function parseCompile(payload: unknown, fallbackMessage: string): CompileOutcome | null {
  if (!isRecord(payload)) return null;
  const rawMeta = isRecord(payload["meta"]) ? payload["meta"] : {};
  const rawError = isRecord(payload["error"]) ? payload["error"] : null;
  const downloadAllowed = payload["ok"] === true && payload["pageCountKnown"] === true &&
    payload["pages"] === 1 && payload["downloadAllowed"] === true && payload["onePage"] === true &&
    !payload["blockedReason"] && !payload["error"];
  const rawBase64 = readString(payload, "pdfBase64");
  const safeBase64 = downloadAllowed && validPdfBytes(rawBase64) ? rawBase64 : null;
  const error = rawError
    ? { code: readString(rawError, "code", "COMPILE_FAILED"), message: readString(rawError, "message", fallbackMessage) }
    : payload["ok"] === true
      ? null
      : { code: "COMPILE_FAILED", message: fallbackMessage };
  return {
    ok: payload["ok"] === true,
    engine: readString(payload, "engine", "unknown"),
    engineLabel: readString(payload, "engineLabel", readString(payload, "engine", "Unknown engine")),
    warnings: readStringArray(payload["warnings"]),
    meta: {
      paper: readString(rawMeta, "paper", "letter"),
      fontSize: readNumber(rawMeta, "fontSize", null),
      documentEnvironmentFound: typeof rawMeta["documentEnvironmentFound"] === "boolean" ? rawMeta["documentEnvironmentFound"] : null,
    },
    bytes: readNumber(payload, "bytes", 0) ?? 0,
    compileMs: readNumber(payload, "compileMs", 0) ?? 0,
    sourceChars: readNumber(payload, "sourceChars", null),
    pages: readNumber(payload, "pages", 0) ?? 0,
    pageCountKnown: payload["pageCountKnown"] === true,
    onePage: safeBase64 !== null,
    downloadAllowed: safeBase64 !== null,
    pageCountParser: readString(payload, "pageCountParser") || null,
    blockedReason: readString(payload, "blockedReason") || null,
    pdfBase64: safeBase64,
    error,
  };
}

/* ------------------------------ API adapter ------------------------------ */

export const backendApi = {
  async importResume(type: string, data: string): Promise<BackendCallResult<string>> {
    const result = await requestJson("/resume/import", "POST", { type, data }, 25000);
    if (!result.ok) return result;
    const text = isRecord(result.payload) ? readString(result.payload, "text") : "";
    return text.trim() ? { ok: true, data: text } :
      { ok: false, reason: "invalid_response", message: "No readable resume text found.", code: null };
  },

  async configurePortals(key: string): Promise<BackendCallResult<boolean>> {
    const result = await requestJson("/jobs/portals", "POST", { key }, 6000);
    if (!result.ok) return result;
    const payload = result.payload;
    if (!isRecord(payload) || typeof payload["portalsConfigured"] !== "boolean") {
      return { ok: false, reason: "invalid_response", message: "Could not update the portal connection.", code: null };
    }
    return { ok: true, data: payload["portalsConfigured"] };
  },
  async discover(profile: ProfileData): Promise<BackendCallResult<{jobs: JobListing[]; sources: SourceDiagnostic[]}>> {
    const result = await requestJson("/jobs/discover", "POST", {}, 25000);
    if (!result.ok) return result;
    const payload = result.payload;
    if (!isRecord(payload) || !Array.isArray(payload["results"])) {
      return { ok: false, reason: "invalid_response", message: "No job feed received.", code: null };
    }
    const jobs = payload["results"].map(item => parseJob(item, profile))
      .filter((job): job is JobListing => !!job && !!job.applicationUrl && qualifyingJob(job));
    return { ok: true, data: { jobs, sources: parseDiagnostics(payload["sources"]) } };
  },
  async getStatus(): Promise<BackendCallResult<BackendStatus>> {
    const result = await requestJson("/status", "GET", null, 6000);
    if (!result.ok) return result;
    const status = parseStatus(result.payload);
    return status
      ? { ok: true, data: status }
      : { ok: false, reason: "invalid_response", message: "The local API status response was not in the expected format.", code: null };
  },

  async searchJobs(input: SearchInput, profile: ProfileData): Promise<BackendCallResult<BackendSearchResponse>> {
    const payload = {
      q: input.q.trim(),
      location: input.location.trim(),
      sources: input.sources,
      limit: input.limit,
    };
    const result = await requestJson("/jobs/search", "POST", payload, 22000);
    if (!result.ok) return result;
    if (!isRecord(result.payload) || result.payload["ok"] !== true) {
      return { ok: false, reason: "invalid_response", message: "The search response was not in the expected format.", code: null };
    }
    const rawResults = result.payload["results"];
    if (!Array.isArray(rawResults)) {
      return { ok: false, reason: "invalid_response", message: "The search response did not include a results list.", code: null };
    }
    const results = rawResults
      .map((item) => parseJob(item, profile))
      .filter((item): item is JobListing => item !== null);
    const rawExcluded = result.payload["excludedByPay"];
    const excludedByPay = Array.isArray(rawExcluded)
      ? rawExcluded.map((item) => parseJob(item, profile)).filter((item): item is JobListing => item !== null)
      : [];
    const receipt = isRecord(result.payload["networkReceipt"]) ? result.payload["networkReceipt"] : {};
    return {
      ok: true,
      data: {
        query: readString(result.payload, "query", payload.q),
        location: readString(result.payload, "location", payload.location),
        limit: readNumber(result.payload, "limit", payload.limit) ?? payload.limit,
        results,
        sources: parseDiagnostics(result.payload["sources"]),
        networkReceiptNote: readString(receipt, "note", "Only the search query, optional location, and source names were sent."),
        excludedByPay,
      },
    };
  },

  async manualJob(input: ManualInput, profile: ProfileData): Promise<BackendCallResult<JobListing>> {
    const { title, company, location, skills, description, url, salary } = input;
    const result = await requestJson("/jobs/manual", "POST", { title, company, location, skills, description, url, salary }, 6000);
    if (!result.ok) return result;
    const job = isRecord(result.payload) && result.payload["ok"] === true ? parseJob(result.payload["job"], profile) : null;
    return job?.pay ? { ok: true, data: job } :
      { ok: false, reason: "invalid_response", message: "Could not assess this posting locally.", code: null };
  },

  async extractJob(url: string, profile: ProfileData): Promise<BackendCallResult<JobListing>> {
    const result = await requestJson("/job/extract", "POST", { url: url.trim() }, 28000);
    if (!result.ok) return result;
    if (!isRecord(result.payload) || result.payload["ok"] !== true) {
      return { ok: false, reason: "invalid_response", message: "The imported job response was not in the expected format.", code: null };
    }
    const job = parseJob(result.payload["job"], profile);
    return job
      ? { ok: true, data: job }
      : { ok: false, reason: "invalid_response", message: "The imported job did not contain a usable title, company, and id.", code: null };
  },

  async compileResume(input: CompileInput): Promise<BackendCallResult<CompileOutcome>> {
    const result = await requestJson(
      "/resume/compile",
      "POST",
      { source: input.source, paper: input.paper, engine: input.engine, title: "JobPilot resume" },
      70000,
    );
    if (!result.ok) {
      if (result.reason === "http_error") {
        const parsed = parseCompile({ ok: false, error: { code: result.code ?? "COMPILE_FAILED", message: result.message } }, result.message);
        if (parsed) return { ok: true, data: parsed };
      }
      return result;
    }
    const outcome = parseCompile(result.payload, "Resume compilation failed.");
    return outcome
      ? { ok: true, data: outcome }
      : { ok: false, reason: "invalid_response", message: "The compile response was not in the expected format.", code: null };
  },
};
