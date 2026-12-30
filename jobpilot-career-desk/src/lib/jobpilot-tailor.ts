import type { JobListing, ProfileData } from "./jobpilot-types.ts";
import { applyTemplate } from "./resume-template.ts";
import { joinBullets } from "./resume-parse.ts";
import { hasResumeMacros, formatResume } from "./resume-format.ts";
import {
  buildTailoredResume,
  dropCandidates,
  resumeToLatex,
  type DropCandidate,
  type MatcherEducation,
  type MatcherExperience,
  type MatcherJob,
  type MatcherModel,
  type MatcherProfile,
} from "./vendor/jobpilot-matcher.js";

export interface TailoredDraft {
  template: string;
  jobId: string;
  jobTitle: string;
  company: string;
  paper: "letter" | "a4";
  model: MatcherModel;
  latex: string;
  matchedSkills: string[];
  missingSkills: string[];
  matchScore: number;
  matchMethod: string;
  summaryAddon: string;
  addedFacts: string[];
  optionalDrops: DropCandidate[];
}

export function draftSourceKey(profile: ProfileData, job: JobListing) {
  return JSON.stringify([profile, job.id, job.title, job.company, job.description, job.skills,
    job.location, job.summary, job.applicationUrl, job.sourceUrl, job.pay?.posted.text, job.unavailable]);
}

export function hasResumeFacts(profile: ProfileData) {
  return Boolean(profile.name.trim() && (profile.skills.length || profile.experience.trim() ||
    profile.education.trim() || profile.projects?.trim() || profile.summary.trim()));
}

/**
 * Convert the local profile into the fact-only matcher input. Free-text
 * experience uses one role per block: "Title | Company | Location | Dates"
 * followed by "- bullet" lines. No values are synthesized.
 */
export function profileToMatcherProfile(profile: ProfileData): MatcherProfile {
  const skills = profile.skills.map((skill) => skill.trim()).filter(Boolean);
  const experience: MatcherExperience[] = [];
  let current: MatcherExperience | null = null;
  for (const rawLine of (profile.experience ?? "").split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;
    const bullet = /^[-*•]\s+(.*)$/.exec(line);
    if (bullet?.[1]) {
      if (!current) {
        current = { title: "", company: "", location: "", start: "", end: "", bullets: [] };
        experience.push(current);
      }
      current.bullets?.push(bullet[1].trim());
      continue;
    }
    const parts = line.split("|").map((part) => part.trim());
    current = {
      title: parts[0] ?? "",
      company: parts[1] ?? "",
      location: parts[2] ?? "",
      start: parts.slice(3).join(" | "),
      end: "",
      bullets: [],
    };
    experience.push(current);
  }

  const education: MatcherEducation[] = (profile.education ?? "")
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter(Boolean)
    .map((line) => {
      const parts = line.split("|").map((part) => part.trim());
      return {
        degree: parts[0] ?? "",
        institution: parts[1] ?? "",
        location: parts[2] ?? "",
        dates: parts.slice(3).join(" | "),
        details: "",
      };
    });

  return {
    contact: {
      fullName: profile.name?.trim() ?? "",
      headline: profile.headline?.trim() ?? "",
      linkedin: profile.linkedin ?? "",
      github: profile.github ?? "",
      website: profile.website ?? "",
      email: profile.email?.trim() ?? "",
      phone: profile.phone?.trim() ?? "",
      location: profile.city?.trim() ?? "",
    },
    summary: profile.summary?.trim() ?? "",
    skills: skills.length > 0 ? [{ category: "Skills", items: skills }] : [],
    experience,
    projects: joinBullets((profile.projects ?? "").split(/\r?\n/)).join("\n").split(/\n(?!- )/).filter(Boolean).map(block => {
      const [name = "", ...lines] = block.split("\n");
      return { name, description: lines.join("\n") };
    }),
    education,
    certifications: (profile.certifications ?? "").split("\n").filter(Boolean).map(name => ({ name })),
    additional: profile.additional ?? "",
    answers: { city: profile.city?.split(",")[0]?.trim() ?? "" },
  };
}

export function jobToMatcherJob(job: JobListing): MatcherJob {
  return {
    title: job.title,
    company: job.company,
    tags: job.skills,
    description: job.description || job.summary,
    location: job.location,
    url: job.applicationUrl ?? job.sourceUrl ?? "",
    salary: job.salary?.evidence,
  };
}

export function generateTailoredDraft(
  profile: ProfileData,
  job: JobListing,
  paper: "letter" | "a4",
  template = "",
): TailoredDraft {
  const model = buildTailoredResume(profileToMatcherProfile(profile), jobToMatcherJob(job));
  // Matcher aliases can match a broader term. Emit only the user's literal skill names.
  const matched = new Set(model.analysis.matched.map(item => item.term.toLowerCase()));
  const exact = profile.skills.filter(skill => matched.has(skill.toLowerCase())).slice(0, 4);
  const native = hasResumeMacros(template);
  model.summaryAddon = !native && model.summaryBase && exact.length >= 2 ? "Relevant skills: " + exact.join(", ") + "." : "";
  const optionalDrops = dropCandidates(model);
  // Keep the highest-ranked project and research/leadership through automatic fitting.
  const firstProject = model.projects[0]?.id;
  const bestProject = optionalDrops.findIndex(item => item.id === firstProject);
  if (bestProject >= 0) optionalDrops.splice(bestProject, 1);
  for (let index = model.experience.length - 1; index > 0; index--) {
    const role = model.experience[index];
    if (role) optionalDrops.push({ id: "role" + index, label: "Earlier role · " + role.title, type: "role", score: 0 });
  }
  return {
    template,
    jobId: job.id,
    jobTitle: job.title,
    company: job.company,
    paper,
    model,
    latex: native ? formatResume(template, model, paper, []) : applyTemplate(resumeToLatex(model, { paper }), template),
    matchedSkills: model.analysis.matched.map((keyword) => keyword.term),
    missingSkills: model.analysis.missing.map((keyword) => keyword.term),
    matchScore: model.analysis.score,
    matchMethod: model.analysis.method,
    summaryAddon: model.summaryAddon,
    addedFacts: model.addedFacts,
    optionalDrops,
  };
}

/** Re-render the already-built fact-only model with user-chosen optional omissions. */
export function renderTailoredLatex(draft: TailoredDraft, droppedIds: string[], paper: "letter" | "a4") {
  if (hasResumeMacros(draft.template)) return formatResume(draft.template, draft.model, paper, droppedIds);
  return applyTemplate(resumeToLatex(draft.model, { dropped: droppedIds, paper }), draft.template);
}
