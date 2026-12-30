export interface MatcherContact {
  fullName?: string;
  headline?: string;
  email?: string;
  phone?: string;
  location?: string;
  linkedin?: string;
  github?: string;
  website?: string;
}

export interface MatcherSkillGroup {
  category?: string;
  items?: string[];
}

export interface MatcherExperience {
  title?: string;
  company?: string;
  location?: string;
  start?: string;
  end?: string;
  bullets?: string[];
}

export interface MatcherProject {
  name?: string;
  link?: string;
  description?: string;
}

export interface MatcherEducation {
  degree?: string;
  institution?: string;
  location?: string;
  dates?: string;
  details?: string;
}

export interface MatcherCertification {
  name?: string;
  issuer?: string;
  year?: string;
}

export interface MatcherProfile {
  additional?: string;
  contact?: MatcherContact;
  summary?: string;
  skills?: MatcherSkillGroup[];
  experience?: MatcherExperience[];
  projects?: MatcherProject[];
  education?: MatcherEducation[];
  certifications?: MatcherCertification[];
  answers?: Record<string, string>;
}

export interface MatcherJob {
  title: string;
  company: string;
  tags?: string[];
  description?: string;
  location?: string;
  url?: string;
  salary?: string;
}

export interface MatcherKeyword {
  term: string;
  via?: string;
  weight: number;
  inTitle: boolean;
  source: string;
}

export interface MatcherAnalysis {
  score: number;
  band: string;
  matched: MatcherKeyword[];
  missing: MatcherKeyword[];
  keywordCount: number;
  method: string;
}

export interface MatcherModelSkillItem {
  text: string;
  score: number;
  originalIndex: number;
}

export interface MatcherModelSkillGroup {
  category: string;
  score: number;
  originalIndex: number;
  items: MatcherModelSkillItem[];
}

export interface MatcherModelBullet {
  id: string;
  text: string;
  score: number;
  matchedTerms: string[];
  originalIndex: number;
}

export interface MatcherModelExperience {
  title: string;
  company: string;
  location: string;
  start: string;
  end: string;
  bullets: MatcherModelBullet[];
}

export interface MatcherModelProject {
  id: string;
  name: string;
  link: string;
  description: string;
  score: number;
  matchedTerms: string[];
  originalIndex: number;
}

export interface MatcherModelCertification {
  id: string;
  name: string;
  issuer: string;
  year: string;
  score: number;
  matchedTerms: string[];
  originalIndex: number;
}

export interface MatcherModel {
  additional?: string;
  contact: MatcherContact;
  summaryBase: string;
  summaryAddon: string;
  skills: MatcherModelSkillGroup[];
  experience: MatcherModelExperience[];
  projects: MatcherModelProject[];
  education: MatcherEducation[];
  certifications: MatcherModelCertification[];
  analysis: MatcherAnalysis;
  addedFacts: string[];
}

export interface DropCandidate {
  id: string;
  type: string;
  score: number;
  label: string;
}

export interface ResumeToLatexOptions {
  dropped?: string[] | Set<string>;
  paper?: "letter" | "a4";
}

export function buildTailoredResume(profile: MatcherProfile, job: MatcherJob): MatcherModel;
export function matchJob(job: MatcherJob, profile: MatcherProfile): MatcherAnalysis;
export function resumeToLatex(model: MatcherModel, options?: ResumeToLatexOptions): string;
export function dropCandidates(model: MatcherModel): DropCandidate[];
export function buildAutofillPack(profile: MatcherProfile): Record<string, unknown>;
export function extractKeywords(job: MatcherJob): MatcherKeyword[];
