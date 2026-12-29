import type { ApplicationRecord, JobListing, WorkspaceState } from "./jobpilot-types.ts";

const SAMPLE_SOURCE = "JobPilot sample feed";

export const sampleJobs: JobListing[] = [
  {
    id: "sample-role-1",
    title: "Product Analyst",
    company: "Northstar Labs (Synthetic)",
    location: "Bengaluru",
    workMode: "Hybrid",
    employmentType: "Full-time",
    summary: "Synthetic role record for exploring the review workflow. It is not sourced from a real employer.",
    description:
      "Synthetic sample only. This role exists to demonstrate search, pay review, local keyword matching, resume compilation, and tracker editing. No real employer posted it.",
    source: SAMPLE_SOURCE,
    sourceLabel: "Sample data",
    sourceUrl: null,
    companyUrl: null,
    applicationUrl: null,
    remote: false,
    publishedAt: "2026-12-18",
    salary: {
      disclosure: "disclosed",
      minLpa: 18,
      maxLpa: 24,
      evidence: "Synthetic disclosed-band example only; no employer posting was checked.",
      uncertainty: null,
      reviewed: false,
    },
    pay: null,
    skills: ["SQL", "Product analytics", "A/B testing", "Python"],
    matchedSkills: ["SQL", "Product analytics", "A/B testing"],
    missingSkills: ["Python"],
    match: 86,
    isSample: true,
  },
  {
    id: "sample-role-2",
    title: "Data Operations Analyst",
    company: "Harborline (Synthetic)",
    location: "Pune",
    workMode: "Remote",
    employmentType: "Full-time",
    summary: "Synthetic role record used to demonstrate salary uncertainty and human review.",
    description:
      "Synthetic sample only. The salary shown is an estimate with high uncertainty, so it must be reviewed by a person and cannot be treated as verified evidence.",
    source: SAMPLE_SOURCE,
    sourceLabel: "Sample data",
    sourceUrl: null,
    companyUrl: null,
    applicationUrl: null,
    remote: true,
    publishedAt: "2026-12-11",
    salary: {
      disclosure: "estimate",
      minLpa: 17,
      maxLpa: 22,
      evidence: "No external evidence available. Synthetic estimate only.",
      uncertainty: "high",
      reviewed: false,
    },
    pay: null,
    skills: ["SQL", "Reporting", "Data quality", "dbt", "Python"],
    matchedSkills: ["SQL", "Reporting", "Data quality"],
    missingSkills: ["dbt", "Python"],
    match: 78,
    isSample: true,
  },
  {
    id: "sample-role-3",
    title: "Business Analyst",
    company: "Maple Works (Synthetic)",
    location: "Chennai",
    workMode: "On-site",
    employmentType: "Full-time",
    summary: "Synthetic role showing why a minimum of exactly 15 LPA does not clear a strict > 15 LPA rule.",
    description:
      "Synthetic sample only. The disclosed band begins at exactly 15 LPA, so the conservative reading is at the threshold and the role does not clear the strict rule.",
    source: SAMPLE_SOURCE,
    sourceLabel: "Sample data",
    sourceUrl: null,
    companyUrl: null,
    applicationUrl: null,
    remote: false,
    publishedAt: "2026-12-05",
    salary: {
      disclosure: "disclosed",
      minLpa: 15,
      maxLpa: 20,
      evidence: "Synthetic band example only; no employer posting was checked.",
      uncertainty: null,
      reviewed: false,
    },
    pay: null,
    skills: ["Requirements analysis", "SQL", "Power BI", "Stakeholder research"],
    matchedSkills: ["Requirements analysis", "SQL"],
    missingSkills: ["Power BI", "Stakeholder research"],
    match: 71,
    isSample: true,
  },
  {
    id: "sample-role-4",
    title: "Research Associate",
    company: "Cedarframe (Synthetic)",
    location: "Bengaluru",
    workMode: "Hybrid",
    employmentType: "Full-time",
    summary: "Synthetic role with no salary information; it cannot be counted as above the salary floor.",
    description:
      "Synthetic sample only. No pay evidence is attached, so the role stays in review-required status and is never guessed as eligible.",
    source: SAMPLE_SOURCE,
    sourceLabel: "Sample data",
    sourceUrl: null,
    companyUrl: null,
    applicationUrl: null,
    remote: false,
    publishedAt: "2026-11-28",
    salary: {
      disclosure: "undisclosed",
      minLpa: null,
      maxLpa: null,
      evidence: "No evidence available in this synthetic record.",
      uncertainty: "high",
      reviewed: false,
    },
    pay: null,
    skills: ["Research", "SQL", "Python", "Experiment design"],
    matchedSkills: ["Research", "SQL"],
    missingSkills: ["Python", "Experiment design"],
    match: 66,
    isSample: true,
  },
];

export const sampleApplications: ApplicationRecord[] = [
  {
    id: "sample-application-1",
    jobId: "sample-role-1",
    stage: "saved",
    stageDate: "2026-12-18",
    notes: "Example tracker note. This is not a real application.",
    checklist: ["Confirm the pay band on the employer posting", "Review the one-page resume"],
    resumeChangeNotes: "",
    isSample: true,
  },
  {
    id: "sample-application-2",
    jobId: "sample-role-2",
    stage: "interview",
    stageDate: "2026-12-11",
    notes: "Synthetic interview-stage example only.",
    checklist: [],
    resumeChangeNotes: "",
    isSample: true,
  },
  {
    id: "sample-application-3",
    jobId: "sample-role-3",
    stage: "applied",
    stageDate: "2026-12-05",
    notes: "Synthetic status only; no application was submitted.",
    checklist: [],
    resumeChangeNotes: "Removed one older project bullet; kept all verified dates unchanged.",
    isSample: true,
  },
];

export const sampleResumeTex = String.raw`\documentclass[10pt,letterpaper]{article}
\begin{document}
\begin{center}
{\Huge \textbf{Sample Candidate}}\\[3pt]
{\small candidate@example.test \textbar{} Bengaluru, India}
\end{center}
\section*{Summary}
Sample profile only. Replace these placeholder facts with details you can verify.
\section*{Experience}
\textbf{Product Analyst} \hfill 2022 -- Present \\
\begin{itemize}
\item Sample bullet describing truthful, verifiable analysis work.
\end{itemize}
\section*{Education}
\textbf{B.A. Economics} \hfill 2021
\section*{Skills}
SQL, Product analytics, A/B testing
\end{document}`;

export const sampleWorkspace: WorkspaceState = {
  version: 1,
  profile: {
    name: "Sample Candidate",
    email: "candidate@example.test",
    phone: "",
    city: "Bengaluru",
    workEligibility: "Unconfirmed",
    skills: ["SQL", "Product analytics", "A/B testing"],
    summary: "Synthetic sample profile only. Replace this with a short summary you can verify.",
    experienceYears: "Synthetic sample",
    experience:
      "Product Analyst | Northstar Labs (Synthetic) | Bengaluru | 2022 – Present\n- Built synthetic SQL dashboards for a fictional product team.\n- Documented sample A/B testing results for a fictional onboarding flow.",
    education: "B.A. Economics | Sample State University (Synthetic) | Bengaluru | 2021",
  },
  jobs: sampleJobs,
  applications: sampleApplications,
  resumeTex: sampleResumeTex,
  selectedJobId: "sample-role-1",
};
