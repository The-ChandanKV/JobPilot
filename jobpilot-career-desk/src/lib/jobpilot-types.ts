export const STRICT_SALARY_FLOOR_LPA = 15;
export const MANUAL_JOB_SOURCE = "Manual entry";

export type ActiveView = "overview" | "profile" | "resume" | "jobs" | "application" | "tracker";
export type ApplicationStage = "saved" | "applied" | "screening" | "interview" | "offer" | "closed";
export type SalaryDisclosure = "disclosed" | "estimate" | "undisclosed";
export type SalaryUncertainty = "low" | "medium" | "high";
export type PayStatus = "eligible" | "ineligible" | "uncertain" | "unknown";

export interface PayEvidence {
  source: string;
  label: string;
  detail: string;
}

export interface PayConverted {
  currency: string;
  rate: number | null;
  lowLpa: number | null;
  highLpa: number | null;
  centralLowLpa: number | null;
  centralHighLpa: number | null;
}

export interface PayAssessment {
  thresholdInr: number;
  thresholdLpa: number;
  status: PayStatus;
  canProceed: boolean;
  reviewed: boolean;
  decision: string;
  confidence: string;
  label: string;
  tone: string;
  summary: string;
  reviewRequired: boolean;
  excludedByRule: boolean;
  posted: { text: string; source: string; sourceLabel: string };
  converted: PayConverted | null;
  evidence: PayEvidence[];
  assumptions: string[];
  ambiguities: string[];
}

export interface SalaryInfo {
  disclosure: SalaryDisclosure;
  minLpa: number | null;
  maxLpa: number | null;
  evidence: string;
  uncertainty: SalaryUncertainty | null;
  reviewed: boolean;
}

export interface JobListing {
  dailyListing?: boolean;
  checkExperience?: boolean;
  minimumYears?: number | undefined;
  profileMonths?: number | undefined;
  experienceGap?: boolean;
  unavailable?: boolean;
  expiresAt?: number;
  id: string;
  title: string;
  company: string;
  location: string;
  workMode: string;
  employmentType: string;
  summary: string;
  description: string;
  source: string;
  sourceLabel: string;
  sourceUrl: string | null;
  companyUrl: string | null;
  applicationUrl: string | null;
  remote: boolean;
  publishedAt: string;
  salary: SalaryInfo;
  pay: PayAssessment | null;
  skills: string[];
  matchedSkills: string[];
  missingSkills: string[];
  match: number;
  isSample: boolean;
}

export interface ProfileData {
  name: string;
  email: string;
  phone: string;
  city: string;
  workEligibility: string;
  skills: string[];
  summary: string;
  experienceYears: string;
  experience: string;
  education: string;
  headline?: string;
  linkedin?: string;
  github?: string;
  website?: string;
  projects?: string;
  certifications?: string;
  additional?: string;
  importedText?: string;
  importVersion?: number;
  resumeName?: string;
}

export interface ApplicationRecord {
  id: string;
  jobId: string;
  stage: ApplicationStage;
  stageDate: string;
  notes: string;
  checklist: string[];
  resumeChangeNotes: string;
  isSample: boolean;
}

export interface WorkspaceState {
  version: 1;
  profile: ProfileData;
  jobs: JobListing[];
  applications: ApplicationRecord[];
  resumeTex: string;
  templateName?: string;
  selectedJobId: string;
}

export interface BackendEngineInfo {
  name: string | null;
  available: boolean;
}

export interface BackendPdfStatus {
  browser: BackendEngineInfo;
  latex: BackendEngineInfo;
  autoEngine: string | null;
  pageCountParser: BackendEngineInfo;
  onePageGate: string;
}

export interface BackendStatus {
  name: string;
  portalsConfigured: boolean;
  version: string;
  origin: string;
  pdf: BackendPdfStatus;
  frontend: { mode: string; built: boolean; hint: string };
  extension: { id: string; allowedOrigins: string[] };
  payRule: {
    thresholdInr: number;
    thresholdLpa: number;
    comparison: string;
    fxReferenceDate: string;
    fxBandPercent: number;
    note: string;
  };
  limits: { maxLatexChars: number; maxBodyBytes: number };
}

export interface SourceDiagnostic {
  asOf?: string;
  partial?: boolean;
  id: string;
  label: string;
  ok: boolean;
  count: number;
  error: string | null;
}

export interface BackendSearchResponse {
  query: string;
  location: string;
  limit: number;
  results: JobListing[];
  sources: SourceDiagnostic[];
  networkReceiptNote: string;
  excludedByPay: JobListing[];
}

export interface BackendCallFailure {
  ok: false;
  reason: "not_connected" | "http_error" | "invalid_response" | "timeout" | "network";
  message: string;
  code: string | null;
}

export type BackendCallResult<T> = { ok: true; data: T } | BackendCallFailure;

export interface CompileOutcome {
  ok: boolean;
  engine: string;
  engineLabel: string;
  warnings: string[];
  meta: { paper: string; fontSize: number | null; documentEnvironmentFound: boolean | null };
  bytes: number;
  compileMs: number;
  sourceChars: number | null;
  pages: number;
  pageCountKnown: boolean;
  onePage: boolean;
  downloadAllowed: boolean;
  pageCountParser: string | null;
  blockedReason: string | null;
  pdfBase64: string | null;
  error: { code: string; message: string } | null;
}

export interface ManualInput {
  title: string;
  company: string;
  location: string;
  description: string;
  skills: string;
  url: string;
  salary: string;
}

export interface SearchInput {
  q: string;
  location: string;
  sources: string[];
  limit: number;
}

export interface CompileInput {
  source: string;
  paper: "letter" | "a4";
  engine: "html";
}


export const APPLICATION_STAGES: { value: ApplicationStage; label: string }[] = [
  { value: "saved", label: "Saved" },
  { value: "applied", label: "Applied" },
  { value: "screening", label: "Screening" },
  { value: "interview", label: "Interview" },
  { value: "offer", label: "Offer" },
  { value: "closed", label: "Closed" },
];

export function isApplicationStage(value: string): value is ApplicationStage {
  return APPLICATION_STAGES.some((stage) => stage.value === value);
}

export function isSalaryDisclosure(value: string): value is SalaryDisclosure {
  return value === "disclosed" || value === "estimate" || value === "undisclosed";
}
