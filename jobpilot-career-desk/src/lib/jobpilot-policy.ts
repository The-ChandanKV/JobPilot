import { STRICT_SALARY_FLOOR_LPA as floor, type JobListing, type CompileOutcome, type PayStatus, type PayAssessment } from "./jobpilot-types.ts";

export function isTechnicalTitle(title: string) {
  const role = title.toLowerCase().replace(/[-_/]/g, " ");
  if (/\b(?:recruit\w*|talent|presales|(?:graphic|ux|ui) designer|sales|marketing|account executive|hr|business develop\w*|real estate|non technical|customer success|writer|evangelist|product manager)\b/.test(role)) return false;
  return /\b(?:engineers?|engineering|developers?|programmers?|software architect|architects?|sde\d*|swe|sre|devops|devsecops|mlops|sdet|dba|qa|quality assurance|testers?|sysadmin|system[s]? administrator|network administrator|database administrator|cybersecurity|infosec|technical (?:lead|consultant|support|specialist|analyst)|tech lead|it (?:support|specialist|analyst|technician|administrator|manager)|data (?:scientist|analyst|science|analytics)|(?:business intelligence|security|systems?|soc|bi) analyst|machine learning|research scientist|computer vision|full stack|frontend|backend|front end|back end|embedded systems|robotics|firmware|penetration tester|cloud infrastructure)\b/.test(role);
}

export function clearPay(pay: PayAssessment) {
  if (pay.posted.source === "description" &&
      (!/\b(salary|compensation|base pay|pay range|ctc|lpa|wage)\b/i.test(pay.posted.text) ||
        /\b(allowance|budget|reimbursement|spend|perks?|bonus|equity)\b/i.test(pay.posted.text))) return false;
  const low = pay.converted?.lowLpa ?? 0;
  const high = pay.converted?.highLpa ?? low;
  return pay.status === "eligible" && !pay.excludedByRule && pay.thresholdLpa === floor &&
    pay.thresholdInr === floor * 100000 && !!pay.posted.text.trim() && pay.canProceed && !pay.reviewRequired &&
    pay.confidence === "high" && !pay.ambiguities.length && Number.isFinite(low) && low > floor && high >= low &&
    !/\b(?:estimate[ds]?|approx(?:imately)?|indicative|projected|up to)\b/i.test(pay.posted.text);
}

// Require an explicit city. A substring match would accept "Bangalore / Pune".
function bangaloreLocation(value: string | undefined) {
  if (typeof value !== "string") return false;
  const cities = value.toLowerCase()
    .replace(/\b(?:work from office|in[ -]?office|on[ -]?site|hybrid|office|india|in|karnataka|ka|urban|560\d{3})\b/g, " ")
    .replace(/[\s,().·–—-]+/g, " ");
  return cities.split(/[/|]/).every(city => /^(?:bangalore|bengaluru)(?: (?:bangalore|bengaluru))*$/.test(city.trim()));
}

type JobLocation = Pick<JobListing, "location"> & Partial<Pick<JobListing, "title" | "remote" | "workMode" | "description">>;

export function postedLocations(description: string) {
  const lines = description.matchAll(/^[ \t]*(?:(?:work|job|office) )?locations?[ \t]*:[ \t]*([^\r\n]+)/gim);
  return Array.from(lines, line => line[1]?.trim() || "Unknown");
}

export function isBangaloreJob(job: JobLocation) {
  if (!bangaloreLocation(job.location) || job.remote) return false;
  const remote = /\b(?:remote|telecommut\w*|anywhere|worldwide|pan[ -]?india|work from home|wfh|multiple locations)\b/i;
  if (remote.test(job.workMode || "") || remote.test(job.title || "")) return false;
  // Only consider job-specific statements, not other offices or customers in the text.
  const description = typeof job.description === "string" ? job.description : "";
  if (/\b(?:(?:fully|100%|permanently) remote|remote[ -](?:only|first|position|role|job)|work from anywhere)\b/i.test(description) ||
      /\b(?:work(?:place)? (?:mode|type|model)|job type|work arrangement)\s*:\s*(?:remote|wfh|work from home)\b/i.test(description)) return false;
  return postedLocations(description).every(bangaloreLocation);
}

export function qualifyingJob(job: JobListing) {
  return !job.unavailable && !job.isSample && isBangaloreJob(job) && isTechnicalTitle(job.title) && !!job.pay && clearPay(job.pay);
}

export function automaticMatch(job: JobListing) {
  return qualifyingJob(job) && !job.experienceGap && !job.checkExperience;
}

export function payStatus(job: JobListing): PayStatus {
  const pay = job.pay;
  if (job.isSample) return "unknown";
  if (!pay) {
    const { disclosure, minLpa, maxLpa } = job.salary;
    if (disclosure === "disclosed" && (maxLpa ?? minLpa ?? Infinity) <= floor) return "ineligible";
    return "unknown";
  }
  if (pay.status === "ineligible" || pay.excludedByRule) return "ineligible";
  if (pay.status !== "eligible") return pay.status;
  return clearPay(pay) ? "eligible" : "uncertain";
}

export function isJobPayReady(job: JobListing) {
  if (job.isSample || job.unavailable || !job.pay || !isBangaloreJob(job)) return false;
  const status = payStatus(job);
  if (status === "ineligible") return false;
  if (status === "eligible") return true;
  return job.pay.reviewed === true && job.pay.decision === "user-reviewed" && job.pay.canProceed === true;
}

export function reviewPay(job: JobListing): JobListing {
  if (job.isSample || !job.pay || !isBangaloreJob(job) || payStatus(job) === "ineligible" || isJobPayReady(job)) return job;
  return { ...job, pay: {
    ...job.pay, status: payStatus(job), reviewed: true, canProceed: true,
    decision: "user-reviewed", reviewRequired: false,
  } };
}

export function payLabel(job: JobListing) {
  if (job.unavailable) return "No longer matched";
  if (job.isSample) return "Synthetic sample";
  switch (payStatus(job)) {
    case "eligible": return "Above ₹15 LPA";
    case "ineligible": return "Blocked · ≤ ₹15 LPA";
    default: return isJobPayReady(job) ? "Unverified · reviewed" : "Unverified · review pay";
  }
}

export function verifiedPdf(value: CompileOutcome | null): value is CompileOutcome & { pdfBase64: string } {
  return value?.ok === true && value.pageCountKnown === true && value.pages === 1 &&
    value.onePage === true && value.downloadAllowed === true && !value.blockedReason && !value.error &&
    typeof value.pdfBase64 === "string" && value.pdfBase64.startsWith("JVBERi0");
}

export function safeHttpsUrl(value: string | null | undefined) {
  if (!value || !/^https:\/\//i.test(value) || /[\s\\]/.test(value)) return null;
  try {
    const url = new URL(value);
    const host = url.hostname.replace(/\.$/, "");
    if (url.protocol !== "https:" || url.username || url.password || url.port ||
        !host.includes(".") || /(?:^|\.)(?:localhost|local|internal|lan)$|^[\d.]+$|:/i.test(host)) return null;
    return url.href;
  } catch {
    return null;
  }
}

export function employerDestination(job: JobListing, proof: CompileOutcome | null, confirmed: boolean) {
  if (!confirmed || !verifiedPdf(proof) || !isJobPayReady(job)) return null;
  return safeHttpsUrl(job.applicationUrl);
}

// Search refreshes must retain manually entered and tracked roles. Replace a
// returning record with its fresh evidence, even if it has since been excluded.
export function mergeJobs(previous: JobListing[], tracked: string[], active: JobListing[], excluded: JobListing[]) {
  const keep = new Set(tracked);
  const jobs = new Map(active.map(job => [job.id, job]));
  const blocked = new Map(excluded.map(job => [job.id, job]));
  for (const job of previous) {
    if (!keep.has(job.id) && !job.id.startsWith("local-role-")) continue;
    const replacement = blocked.get(job.id) ?? jobs.get(job.id) ?? job;
    jobs.set(job.id, replacement);
  }
  return Array.from(jobs.values());
}
