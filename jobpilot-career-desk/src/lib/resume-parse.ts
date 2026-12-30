import type { ProfileData } from "./jobpilot-types.ts";
import { isSkillPhrase } from "./requirements.ts";

type Section = "summary" | "skills" | "experience" | "education" | "projects" | "certifications" | "additional" | "contact";
const headings: Record<Section, RegExp> = {
  summary: /^(?:(?:career|professional|personal|profile|executive) )?(?:summary|profile|objective|about me|overview|about)$/,
  skills: /^(?:(?:technical|professional|key|core|hard|programming|relevant|primary) )?(?:skills(?: and tools)?|technologies|competenc(?:y|ies)|expertise|tech stack|toolkit|proficiencies|skills and technologies)$/,
  experience: /^(?:(?:work|professional|relevant|industry|internship|technical|employment) )?(?:experiences?|employment|career history|work history|employment history|internships?)$/,
  education: /^(?:education(?:al)?(?: background| history| qualifications?)?|academics?|qualifications?|academic background)$/,
  projects: /^(?:(?:key|personal|academic|selected|relevant|major|technical|side|notable) )?projects?(?: experience)?$/,
  certifications: /^(?:licenses and )?(?:certificates?|certifications?|credentials)(?: and courses)?$/,
  additional: /^(?:awards?|achievements?|honors?(?: and awards)?|volunteering|publications?|interests?|hobbies|leadership(?: and (?:awards|achievements|activities))?|positions of responsibility|languages|extracurricular activities|additional(?: information)?|activities|training|courses)$/,
  contact: /^(?:contact(?: details| information)?|personal details|links|profiles)$/,
};


export function sectionKey(label: string): Section | undefined {
  const cleaned = label.toLowerCase().replace(/[&+]/g, " and ").replace(/[^\w ]/g, " ").replace(/\s+/g, " ").trim();
  return Object.entries(headings).find((entry): entry is [Section,RegExp] => entry[1].test(cleaned))?.[0];
}

const emailPattern = /[\w.+%-]{1,64}@[\w.-]{1,253}\.[a-z]{2,}/i;
const phonePattern = /(?:\+?\d{1,3}[ .-]?)?(?:\(?\d{2,5}\)?[ .-]?)?\d(?:[ .-]?\d){6,11}\b/g;
const locationPattern = /\b(?:Bengaluru|Bangalore|Mumbai|New Delhi|Delhi|Delhi NCR|Pune|Hyderabad|Noida|Gurgaon|Gurugram|Chennai|Ahmedabad|Kolkata|Kochi|Indore|Jaipur|Lucknow|Coimbatore|Chandigarh|Nagpur|Visakhapatnam|Mysuru|Surat|Bhubaneswar|Thiruvananthapuram|India)\b/i;
const rolePattern = /\b(?:developer|analyst|architect|engineer|specialist|scientist|designer|consultant|manager|intern|student|programmer|lead|researcher|technician|devops|sde|sre|graduate)\b/i;
const bullet = /^(?:[-–—*•●▪◦‣➢►◆✓]|[0-9]{1,2}[.)])\s*/;
const month = "(?:(?:jan|feb|mar|apr|may|jun|jul|aug|sep|oct|nov|dec)[a-z]{0,6}\\.?\\s+|\\d{1,2}/)?";
const date = month + "(?:19|20)\\d\\d";
const dates = new RegExp(date + "\\s*(?:[-–—]|to)\\s*(?:" + date + "|present|current|ongoing|now)", "i");

function experienceText(lines: string[]) {
  const out: string[] = [];
  for (const line of lines) {
    const previous = out.at(-1);
    if (bullet.test(line)) out.push("- " + line.replace(bullet, ""));
    else if (previous?.includes(" |  |  | ") && !dates.test(line) && line.length < 140 && !line.endsWith(".")) {
      const [company = "", ...where] = line.split(/\s+(?:[|–—-])\s+/);
      out[out.length - 1] = previous.replace(" |  |  | ", () => " | " + company + " | " + where.join(" ") + " | ");
    }
    else if (previous?.startsWith("- ") && !dates.test(line) && !rolePattern.test(line) && !/[.!?]$/.test(previous)) {
      out[out.length - 1] = previous + " " + line;
    } else if (dates.test(line) && line.split("|").length < 4 && !line.startsWith("-")) {
      const range = line.match(dates)?.[0] ?? "";
      const rest = line.replace(range, "").replace(/\s*[|–—-]\s*$/, "").trim();
      if (!rest && previous && !previous.startsWith("- ") && !dates.test(previous)) {
        out[out.length - 1] = previous + " | ".repeat(Math.max(1, 4 - previous.split("|").length)) + range;
      } else if (rest) out.push(rest + " | ".repeat(4 - rest.split("|").length) + range);
      else out.push(line);
    } else out.push(line);
  }
  return out.join("\n");
}

function skillList(lines: string[]) {
  const skills: string[] = [];
  let continuation = false;
  for (const line of lines) {
    const rest = line.replace(bullet, "").replace(/^[^:]{1,45}:\s*/, "");
    for (const [index, part] of rest.split(/[,;|•·●▪]+/).entries()) {
      const item = part.trim().replace(/\.$/, "");
      if (!item || item.length > 85) continue;
      // A PDF line break can fall inside a multi-word skill. Respect list
      // separators, new categories and bullets even when two words could join.
      const previous = skills.at(-1);
      if (continuation && index === 0 && rest === line && previous && isSkillPhrase(previous + " " + item)) {
        skills[skills.length - 1] = previous + " " + item;
      } else skills.push(item);
    }
    continuation = !/[,;|•·●▪.]\s*$/.test(line);
  }
  return Array.from(new Set(skills));
}

function normalizedUrl(url?: string) {
  if (!url) return "";
  const cleaned = url.replace(/[.,;)]+$/, "");
  return /^https?:\/\//i.test(cleaned) ? cleaned : "https://" + cleaned;
}

// Normalize physical PDF lines before ranking or trimming. A project and
// its description stay together even when PDF extraction wrapped a bullet.
export function joinBullets(lines: string[]) {
  const result: string[] = [];
  for (const line of lines.map(s => s.trim()).filter(Boolean)) {
    const previous = result.at(-1);
    if (bullet.test(line)) result.push("- " + line.replace(bullet, ""));
    else if (previous?.startsWith("- ") && !/[.!?]$/.test(previous) &&
        !/\s\|\s/.test(line) && !sectionKey(line)) {
      result[result.length - 1] = previous + " " + line;
    } else result.push(line);
  }
  return result;
}

function lineHeading(line: string, section: Section, legacy: boolean) {
  if (!legacy && bullet.test(line)) return undefined;
  if (legacy && /^leadership\s*(?:&|and|\+)\s*(?:achievements|awards|activities)/i.test(line)) return undefined;
  if (section === "skills" && /^languages?:/i.test(line)) return undefined;
  const label = line.split(":", 1)[0] ?? "";
  return label.length < 60 ? sectionKey(label) : undefined;
}

function parse(text: string, resumeName: string, legacy: boolean): ProfileData {
  const lines = text.split(/\r?\n/).map(line => line.replace(/\s+/g, " ").trim()).filter(Boolean);
  const sections: Record<Section,string[]> = {
    contact: [], summary: [], experience: [], education: [], skills: [], projects: [], certifications: [], additional: [],
  };
  let key: Section = "contact";
  for (const line of lines) {
    const colon = line.indexOf(":");
    const label = colon < 0 ? line : line.slice(0, colon);
    const header = lineHeading(line, key, legacy);
    if (header) {
      key = header;
      if (key === "additional" && (legacy || sections.additional.length > 0)) sections[key].push(label);
      if (colon >= 0 && line.slice(colon+1).trim()) sections[key].push(line.slice(colon+1).trim());
    } else if (!/^page \d+(?: of \d+)?$/i.test(line)) sections[key].push(line);
  }
  const contact = sections.contact.join("\n");
  const bits = sections.contact.flatMap(line => line.split(/\s*[|•·]\s*/)).filter(Boolean);
  const email = text.match(emailPattern)?.[0] ?? "";
  const phone = (contact || lines.slice(0, 8).join("\n")).match(phonePattern)?.find(value => {
    const count = value.replace(/\D/g, "").length;
    return count >= 10 && count <= 15 && !dates.test(value);
  }) ?? "";
  const city = contact.match(/(?:^|[\n|•·])\s*(?:location|city|based in|address)\s*[:–-]?\s*([^|\n•·]+)/i)?.[1]?.trim() ||
    bits.find(item => item.length < 55 && !/[@:\d]/.test(item) && (locationPattern.test(item) || /^[\p{L} ]+, ?[\p{L} ]+$/u.test(item))) ||
    contact.match(locationPattern)?.[0] || "";
  const names = bits.map(part => part.replace(/^(?:full )?name\s*:\s*/i, "").split(/\s+[-–—]\s+|\s+(?=\S+@|\+?\d{5})/)[0]?.trim() ?? "");
  const name = names.find(n => n !== city && n.length < 70 && n.split(" ").length <= 6 &&
    /^[\p{L}][\p{L}\p{M} .’'-]+$/u.test(n) && !rolePattern.test(n) && !/[\p{L}]{2,}\.[a-z]{2,}$/iu.test(n) &&
    !/^(?:resume|cv|curriculum vitae|contact|email|linkedin|github|portfolio|phone|mobile)$/i.test(n)) ?? "";
  const headline = bits.find(s => s.length <= 110 && rolePattern.test(s) && !/[@:/]/.test(s) && (!name || !s.includes(name))) ?? "";
  const linkedin = normalizedUrl(text.match(/(?:https?:\/\/)?(?:[\w-]+\.)?linkedin\.com\/in\/[^\s,|•)]+/i)?.[0]);
  const github = normalizedUrl(contact.match(/(?:https?:\/\/)?(?:www\.)?github\.com\/[^\s,|•)]+/i)?.[0]);
  const website = normalizedUrl(contact.match(/(?<![\w@.-])(?:https?:\/\/|www\.|[\w-]+\.[a-z]{2,}\/)[^\s|•]+/gi)?.find(url => !/github\.com|linkedin\.com/i.test(url)));
  const workEligibility = text.match(/(?:work (?:eligibility|authori[sz]ation)|visa status)\s*:\s*([^\n|]+)/i)?.[1]?.trim() ||
    text.match(/(?:authori[sz]ed|eligible) to work in [^\n|.]+/i)?.[0] || "";
  const experienceYears = (sections.summary.join(" ") + " " + contact).match(/\b\d{1,2}(?:\.\d+)?\+?\s*(?:years?|yrs?)\b/i)?.[0] ||
    text.match(/\b\d{1,2}(?:\.\d+)?\+?\s*(?:years?|yrs?)\b(?=\s+(?:of\s+)?(?:work |professional )?experience)/i)?.[0] || "";
  const summary = sections.summary.join(" ") || sections.contact.filter(s => s.length > 65 && !/@|https?:|www\./i.test(s)).join(" ");
  const skills = skillList(sections.skills);
  if (!skills.length) {
    const known = /\b(?:python|java(?:script)?|typescript|react(?:\.js)?|node\.?js|git|aws|azure|docker|kubernetes|html|css|angular|vue|sql|postgresql|mysql|mongodb|linux|spring boot|django|flask|golang|rust|swift|kotlin|scala|spark|power bi|tableau|tensorflow|pytorch|machine learning|excel)\b|\bC(?:\+\+|#)/gi;
    const work = [summary, ...sections.projects, ...sections.experience].join("\n");
    skills.push(...new Set(work.match(known) ?? []));
  }
  if (!email && !phone && !(name && (sections.experience.length || sections.education.length || skills.length))) {
    throw new Error("Couldn’t identify a resume. Try a text-based PDF, DOCX or TXT with a name and contact details.");
  }
  return {
    name, headline, email, phone, city, linkedin, github, website, summary, skills, workEligibility, experienceYears,
    experience: experienceText(sections.experience), education: experienceText(sections.education),
    projects: (legacy ? sections.projects : joinBullets(sections.projects)).join("\n"), certifications: sections.certifications.join("\n"),
    additional: (legacy ? sections.additional : joinBullets(sections.additional)).join("\n"), importedText: text, resumeName, importVersion: legacy ? 1 : 2,
  };
}


export function parseResumeText(text: string, resumeName: string) {
  return parse(text, resumeName, false);
}

// Reparse previously imported fields only when they still equal the old
// parser's output. In particular, don't overwrite changes made in Profile.
export function upgradeImport(profile: ProfileData): ProfileData {
  if (profile.importVersion === 2 || !profile.importedText || !profile.resumeName) return profile;
  try {
    const old = parse(profile.importedText, profile.resumeName, true);
    const fresh = parseResumeText(profile.importedText, profile.resumeName);
    const result = { ...profile, importVersion: 2 };
    const fields: ("summary" | "projects" | "additional" | "certifications")[] = ["summary", "projects", "additional", "certifications"];
    for (const field of fields) {
      if (profile[field] === old[field]) result[field] = fresh[field] ?? "";
    }
    if (JSON.stringify(profile.skills) === JSON.stringify(old.skills)) result.skills = fresh.skills;
    return result;
  } catch {
    return profile;
  }
}
