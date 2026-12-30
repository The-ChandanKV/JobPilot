import type { JobListing, ProfileData } from "./jobpilot-types.ts";

const months = ["jan", "feb", "mar", "apr", "may", "jun", "jul", "aug", "sep", "oct", "nov", "dec"];
const date = String.raw`(?:(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]*\.?\s+|(?:0?[1-9]|1[012])/)?(?:19|20)\d\d`;
const ranges = new RegExp("\\b(" + date + ")\\s*(?:[-–—]|to)\\s*(" + date + "|present|current|ongoing|now)\\b", "gi");

function monthIndex(value: string, current: number) {
  if (!/\d/.test(value)) return current;
  const month = value.includes("/") ? Number(value.split("/")[0]) - 1 : months.indexOf(value.slice(0, 3).toLowerCase());
  return Number(value.slice(-4)) * 12 + Math.max(month, 0);
}

// Only count dated work. Concurrent roles share calendar months, and a degree
// or project timeline is never counted toward professional experience.
export function experienceMonths(profile: Pick<ProfileData, "experienceYears" | "experience">, now = new Date()) {
  const explicit = profile.experienceYears?.trim() ?? "";
  const amount = /^(\d{1,2}(?:\.\d+)?)\+?\s*(years?|yrs?|months?|mos?)?$/i.exec(explicit);
  if (amount) return Math.round(Number(amount[1]) * (/^m/i.test(amount[2] ?? "") ? 1 : 12));
  if (/^(?:fresher|no experience)$/i.test(explicit)) return 0;
  const current = now.getFullYear() * 12 + now.getMonth();
  const covered = new Set<number>();
  let dated = false;
  for (const line of profile.experience.split("\n")) {
    if (/^\s*[-•*]/.test(line)) continue;
    for (const match of line.matchAll(ranges)) {
      const start = monthIndex(match[1] ?? "", current);
      const end = Math.min(current, monthIndex(match[2] ?? "", current));
      if (start > end) continue;
      dated = true;
      for (let i = start; i < end; i++) covered.add(i);
    }
  }
  return dated ? covered.size : undefined;
}

export function jobMinimumYears(job: Pick<JobListing, "title" | "description" | "minimumYears">) {
  if (typeof job.minimumYears === "number" && job.minimumYears >= 0 && job.minimumYears <= 60) return job.minimumYears;
  const duration = /\b(\d{1,2}(?:\.\d+)?)\s*(\+|plus|(?:[-–—]|to)\s*\d{1,2}(?:\.\d+)?\+?)?\s*(?:years?|yrs?)\b/gi;
  for (const line of [job.title, ...(typeof job.description === "string" ? job.description.split("\n") : [])]) {
    for (const match of line.matchAll(duration)) {
      const before = line.slice(Math.max(0, match.index - 65), match.index);
      const after = line.slice(match.index + match[0].length, match.index + match[0].length + 75);
      if (/up to|at most|maximum|preferred|optional|nice to have|founded|past |last |company history/i.test(before) ||
          /^[^.;]{0,50}\b(?:preferred|optional|a plus|ago|old)\b/i.test(after)) continue;
      if (/\b(?:min(?:imum)?|at least|exp(?:erience)?|requires?)\b[^.!?]*$/i.test(before) ||
          /^[^.;]{0,60}\b(?:experience|exp|expertise|building|developing|engineering|required)\b/i.test(after) ||
          (match[2] && (line === job.title || !before.trim() || /^\s+(?:of|in|as)\s/i.test(after)))) {
        const years = Number(match[1]);
        if (years <= 60) return years;
      }
    }
  }
  const text = job.title + "\n" + (job.description || "");
  if (/\b(?:no freshers|freshers? (?:are )?not|not (?:open to|for) freshers|senior|principal|staff engineer|technical lead)\b/i.test(job.title) ||
      /\b(?:no freshers|freshers? (?:are )?not|not (?:open to|for) freshers)\b/i.test(text)) return undefined;
  if (/\b(?:freshers?|new grad(?:uate)?s?|recent graduates?)\b/i.test(job.title) ||
      /\b(?:(?:freshers?|new grad(?:uate)?s?|recent graduates?) (?:are )?(?:welcome|eligible|ok|encouraged|can apply|may apply)|open to (?:freshers?|new grad(?:uate)?s?)|no (?:prior |previous |minimum |work )?experience (?:is )?(?:needed|required)|experience\s*:\s*freshers?|welcome applicants at all career stages)\b/i.test(text)) return 0;
  return undefined;
}

export function compensationNote(job: JobListing) {
  const text = job.description ?? "";
  return /\bequity\b/i.test(text) && /\bcash (?:pay|and equity|compensation)\b/i.test(text)
    ? "The posting mentions cash and equity. Confirm the cash offer for freshers with the employer." : "";
}

export function experienceNote(job: JobListing) {
  const minimum = job.minimumYears;
  if (minimum === undefined) return "";
  const required = minimum === 0 ? "Open to freshers" : minimum + (minimum === 1 ? " year" : " years") + " minimum";
  if (job.profileMonths === undefined) return required;
  const years = Math.floor(job.profileMonths / 12);
  const rest = job.profileMonths % 12;
  const total = [years && years + (years === 1 ? " year" : " years"), (rest || !years) && rest + (rest === 1 ? " month" : " months")].filter(Boolean);
  return required + " · " + total.join(" ") + " in your profile";
}
