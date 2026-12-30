import { experienceMonths, jobMinimumYears } from "./experience.ts";
import {
  APPLICATION_STAGES,
  type JobListing,
  type ProfileData,
  type SalaryInfo,
} from "./jobpilot-types.ts";

export function formatSalary(salary: SalaryInfo) {
  if (salary.disclosure === "undisclosed") return "Not disclosed";
  if (salary.minLpa === null && salary.maxLpa === null) return "Range not entered";
  const lower = salary.minLpa === null ? "?" : String(salary.minLpa);
  const upper = salary.maxLpa === null ? "?" : String(salary.maxLpa);
  return `₹${lower}–${upper} LPA`;
}

export { safeHttpsUrl, payLabel, payStatus, isJobPayReady } from "./jobpilot-policy.ts";

export function formatDate(value: string) {
  if (!value) return "—";
  const date = new Date(value);
  if (Number.isNaN(date.getTime())) return value;
  return date.toLocaleDateString("en-GB", { day: "numeric", month: "short", year: "numeric" });
}

export function stageLabel(stage: string) {
  return APPLICATION_STAGES.find((item) => item.value === stage)?.label ?? stage;
}

export function todayIso() {
  const date = new Date();
  return new Date(date.getTime() - date.getTimezoneOffset() * 60000).toISOString().slice(0, 10);
}

export function splitCommaList(value: string) {
  return value
    .split(",")
    .map((item) => item.trim())
    .filter((item, index, all) => item.length > 0 && all.indexOf(item) === index);
}

function includesTerm(haystack: string, term: string) {
  const needle = term.trim().toLowerCase();
  if (!needle) return false;
  const escaped = needle.replace(/[.*+?^$()|[\]{}\\]/g, "\\$&");
  return new RegExp("(?:^|[^a-z0-9])" + escaped + "(?![a-z0-9])").test(haystack);
}

/**
 * Deterministic local keyword overlap. It reads only the user's profile text
 * and the job text; nothing leaves the browser for matching.
 */
export function withLocalMatch(job: JobListing, profile: ProfileData) {
  const evidence = [
    profile.skills.join(" "),
    profile.experience,
    profile.education,
    profile.projects,
    profile.certifications,
  ]
    .join(" ")
    .toLowerCase();
  const terms = Array.from(new Set([...job.skills, ...job.missingSkills])).filter(Boolean);
  const matched = terms.filter((term) => includesTerm(evidence, term));
  const missing = terms.filter((term) => !includesTerm(evidence, term));
  const score = terms.length > 0 ? Math.round((matched.length / terms.length) * 100) : 0;
  const minimumYears = jobMinimumYears(job);
  const profileMonths = experienceMonths(profile);
  const experienceGap = minimumYears !== undefined && profileMonths !== undefined && minimumYears * 12 > profileMonths;
  // Without a work history, show only explicit fresher openings by default.
  const checkExperience = !experienceGap && minimumYears !== 0 && !job.id?.startsWith("local-role-") &&
    (profileMonths === undefined || (minimumYears === undefined && (profileMonths < 12 || !!job.dailyListing)));
  return { ...job, minimumYears, profileMonths, experienceGap, checkExperience, skills: terms, matchedSkills: matched, missingSkills: missing, match: score };
}

export interface ResumeChangeReview {
  matchedInResume: string[];
  addFromProfile: string[];
  notEvidenced: string[];
}

/**
 * Truthful tailoring hints. A skill can be suggested only when it already
 * appears in the candidate's own profile; unsupported job terms are listed
 * as "do not add" instead of being written into the resume.
 */
export function reviewResumeForJob(profile: ProfileData, resumeTex: string, job: JobListing): ResumeChangeReview {
  const resume = resumeTex.toLowerCase();
  const evidence = [profile.skills.join(" "), profile.experience].join(" ").toLowerCase();
  const terms = Array.from(new Set([...job.skills, ...job.missingSkills])).filter(Boolean);
  const matchedInResume: string[] = [];
  const addFromProfile: string[] = [];
  const notEvidenced: string[] = [];
  for (const term of terms) {
    if (includesTerm(resume, term)) matchedInResume.push(term);
    else if (includesTerm(evidence, term)) addFromProfile.push(term);
    else notEvidenced.push(term);
  }
  return { matchedInResume, addFromProfile, notEvidenced };
}

export function joinOrNone(values: string[], none = "None") {
  return values.length > 0 ? values.join(", ") : none;
}
