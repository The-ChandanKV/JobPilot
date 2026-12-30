import { automaticMatch, safeHttpsUrl, verifiedPdf } from "./jobpilot-policy.ts";
import { profileToMatcherProfile } from "./jobpilot-tailor.ts";
import { buildAutofillPack } from "./vendor/jobpilot-matcher.js";
import type { BackendStatus, CompileOutcome, JobListing, ProfileData } from "./jobpilot-types.ts";

interface Runtime {
  lastError?: {message: string};
  sendMessage: (id: string, message: unknown, callback: (response: unknown) => void) => void;
}
declare global {
  interface Window { chrome?: { runtime?: Runtime } }
}

type Extension = BackendStatus["extension"] | undefined;

// The connection check contains no job, profile or resume data.
export function checkHelper(extension: Extension): Promise<string> {
  const runtime = window.chrome?.runtime;
  if (!extension?.allowedOrigins.includes(window.location.origin) || !runtime?.sendMessage) {
    return Promise.resolve("");
  }
  return new Promise(resolve => {
    const timer = window.setTimeout(() => resolve(""), 3000);
    try {
      runtime.sendMessage(extension.id, { type: "JOBPILOT_PING" }, result => {
        window.clearTimeout(timer);
        if (runtime.lastError || !result || typeof result !== "object" ||
          !("ok" in result) || result.ok !== true || !("version" in result) || typeof result.version !== "string") {
          resolve("");
        } else resolve(result.version);
      });
    } catch {
      window.clearTimeout(timer);
      resolve("");
    }
  });
}

export function stageApplication(
  extension: BackendStatus["extension"] | undefined,
  profile: ProfileData, job: JobListing, pdf: CompileOutcome, fileName: string,
): Promise<string> {
  const runtime = window.chrome?.runtime;
  if (!extension?.allowedOrigins.includes(window.location.origin) || !runtime?.sendMessage) {
    return Promise.resolve("Load the JobPilot helper in Chrome or Edge and open JobPilot on port 8765. You can also download the PDF and attach it yourself.");
  }
  const destination = safeHttpsUrl(job.applicationUrl);
  if (!automaticMatch(job) || !destination || !verifiedPdf(pdf) || !profile.name.trim() || !profile.email.trim()) {
    return Promise.resolve("Check the match, destination, name, email and one-page PDF first.");
  }
  const pack = buildAutofillPack(profileToMatcherProfile(profile));
  // A past employer may be first on a resume. Never present it as current.
  if (!/\b(?:present|current|ongoing|now)\b/i.test(profile.experience.split("\n")[0] ?? "")) {
    delete pack["currentCompany"];
  }
  const message = {
    type: "JOBPILOT_QUEUE_PACK", pack, resumeReviewed: true,
    // Send the canonical job city only after automaticMatch validates the posting.
    job: { title: job.title, company: job.company, location: "Bengaluru", remote: false, applicationUrl: destination, pay: job.pay },
    pdf: { ok: true, pages: 1, onePage: true, pageCountKnown: true, downloadAllowed: true },
    attachment: { name: fileName, data: pdf.pdfBase64 },
  };
  return new Promise(resolve => {
    const missing = "Helper unavailable. Load the extension folder in Chrome or Edge, then refresh this page.";
    try {
      runtime.sendMessage(extension.id, message, result => {
        if (runtime.lastError || !result || typeof result !== "object") resolve(missing);
        else if ("ok" in result && result.ok === true) resolve("");
        else resolve("error" in result && typeof result.error === "string" ? result.error : missing);
      });
    } catch { resolve(missing); }
  });
}
