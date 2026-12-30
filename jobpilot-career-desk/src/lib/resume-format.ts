import type { MatcherModel } from "./vendor/jobpilot-matcher.js";
import { templateLayout } from "./resume-template.ts";
import { safeHttpsUrl } from "./jobpilot-policy.ts";

const tex = String.raw;
const escapes: Record<string, string> = {
  "\\": "\\textbackslash{}", "&": "\\&", "%": "\\%", "$": "\\$", "#": "\\#",
  "_": "\\_", "{": "\\{", "}": "\\}", "~": "\\textasciitilde{}", "^": "\\textasciicircum{}",
};
function escape(value = "") {
  return value.replace(/\s+/g, " ").trim().replace(/[\\&%$#_{}~^]/g, character => escapes[character] ?? "");
}

export function hasResumeMacros(source: string) {
  return ["resumeSubheading", "resumeItem", "resumeProjectHeading"].every(name =>
    new RegExp("\\\\newcommand\\s*\\{\\\\" + name + "\\}").test(source));
}

// These are trusted definitions. Only numeric dimensions are read from a
// template. Uploaded package declarations and macro bodies are never run.
function length(source: string, name: string, fallback: number, min: number, max: number) {
  const match = new RegExp("\\\\addtolength\\s*\\{\\\\" + name + "\\}\\s*\\{(-?[\\d.]+)in\\}").exec(source);
  const value = Number(match?.[1]);
  return Number.isFinite(value) && value >= min && value <= max ? value : fallback;
}

export const formatMarker = "% JobPilot resume macros v1";
export function preamble(source: string, paper: "a4" | "letter", font: string) {
  const side = length(source, "oddsidemargin", -0.5, -0.7, 0);
  const top = length(source, "topmargin", -0.55, -0.75, 0);
  const width = length(source, "textwidth", -2 * side, 0, 1.4);
  const height = length(source, "textheight", -2 * top, 0, 1.5);
  return [
    formatMarker,
    "\\documentclass[" + paper + "paper," + font + "pt]{article}",
    tex`\usepackage[empty]{fullpage}
\usepackage{titlesec,enumitem}
\usepackage[hidelinks]{hyperref}
\pagestyle{empty}
\urlstyle{same}
\raggedbottom\raggedright
\setlength{\tabcolsep}{0in}`,
    "\\addtolength{\\oddsidemargin}{" + side + "in}",
    "\\addtolength{\\evensidemargin}{" + side + "in}",
    "\\addtolength{\\textwidth}{" + width + "in}",
    "\\addtolength{\\topmargin}{" + top + "in}",
    "\\addtolength{\\textheight}{" + height + "in}",
    tex`\titleformat{\section}{\vspace{-6pt}\scshape\raggedright\large}{}{0em}{}[\titlerule\vspace{-6pt}]
\newcommand{\resumeItem}[1]{\item\small{#1\vspace{-2pt}}}
\newcommand{\resumeSubheading}[4]{\vspace{-1pt}\item
  \begin{tabular*}{0.98\textwidth}[t]{l@{\extracolsep{\fill}}r}
  \textbf{#1} & #2 \\ \textit{\small #3} & \textit{\small #4}
  \end{tabular*}\vspace{-6pt}}
\newcommand{\resumeProjectHeading}[1]{\item\small #1\vspace{-7pt}}
\newcommand{\resumeSubHeadingListStart}{\begin{itemize}[leftmargin=0.10in,label={}]}
\newcommand{\resumeSubHeadingListEnd}{\end{itemize}\vspace{-4pt}}
\newcommand{\resumeItemListStart}{\begin{itemize}[leftmargin=0.18in,itemsep=0pt,topsep=2pt]}
\newcommand{\resumeItemListEnd}{\end{itemize}\vspace{-6pt}}
\newcommand{\resumeSkillList}[1]{\begin{itemize}[leftmargin=0.10in,label={}]\small{\item{#1}}\end{itemize}\vspace{-6pt}}
\begin{document}`,
  ].join("\n") + "\n";
}

const plain = (s: string) => s.replace(/\\([&%#$])/g, "$1").replace(/\s+/g, " ").trim();
const key = (s: string) => plain(s).replace(/--|[–—]/g, "-").toLowerCase();
function link(url: string | undefined, label: string) {
  const safe = safeHttpsUrl(url);
  return safe ? "\\href{" + escape(safe) + "}{" + label + "}" : label;
}

function skillLines(source: string, model: MatcherModel) {
  const values = model.skills.flatMap(group => group.items.map(item => item.text));
  const remaining = new Set(values);
  const rows: string[] = [];
  const skills = source.split(/\\section\*?\s*\{(?:technical )?skills\}/i)[1]?.split("\\section")[0] ?? "";
  for (const match of skills.matchAll(/\\textbf\{([^{}]+):\}\s*([^\\}]+)/g)) {
    const names = new Set((match[2] ?? "").split(",").map(key));
    const group = values.filter(value => names.has(key(value)));
    if (!group.length) continue;
    for (const item of group) remaining.delete(item);
    rows.push("\\textbf{" + escape(plain(match[1] ?? "")) + ":} " + group.map(escape).join(", "));
  }
  if (remaining.size) rows.push("\\textbf{Skills:} " + [...remaining].map(escape).join(", "));
  return rows.length ? "\\resumeSkillList{" + rows.join(" \\\\\n") + "}" : "";
}

function subheading(...values: string[]) {
  return "\\resumeSubheading" + values.map(value => "{" + escape(value) + "}").join("");
}
function splitPlace(value: string, city = "") {
  const place = city && value.endsWith(" " + city) ? city : "";
  return [place ? value.slice(0, -place.length).trim() : value, place];
}

const outer = (lines: string[]) => lines.length ? ["\\resumeSubHeadingListStart", ...lines, "\\resumeSubHeadingListEnd"].join("\n") : "";
const lines = (text: string) => text.split("\n").map(line => line.replace(/^[-–—•*]\s*/, "").trim()).filter(Boolean);

export function formatResume(source: string, model: MatcherModel, paper: "a4" | "letter", omitted: string[]) {
  const layout = templateLayout(source);
  const dropped = new Set(omitted);
  const contact = model.contact;
  const body = source.split("\\begin{document}").at(-1) ?? "";
  const sameOwner = !!contact.email && !!contact.fullName && body.includes(contact.email) && body.includes(contact.fullName);
  const links = new Map<string, string>();
  if (sameOwner) {
    for (const match of body.matchAll(/\\href\{(https:\/\/[^{}\s]+)\}\s*\{(?:\\textbf\{)?([^{}]+)\}/g)) {
      if (match[2] && match[1]) links.set(key(match[2]), match[1]);
    }
  }
  // Styling may be borrowed, never the template's example accomplishments.
  const bold = new Set(Array.from(body.matchAll(/\\textbf\{([^{}]{3,140})\}/g), m => plain(m[1] ?? "")));
  function styled(value: string) {
    let text = escape(value);
    for (const term of bold) {
      const target = escape(term);
      if (target && !target.includes("\\") && !text.includes("\\textbf{" + target + "}")) {
        text = text.replaceAll(target, () => "\\textbf{" + target + "}");
      }
    }
    return text;
  }
  const list = (lines: string[]) => lines.length ? ["\\resumeItemListStart", ...lines.map(s => "\\resumeItem{" + styled(s) + "}"), "\\resumeItemListEnd"].join("\n") : "";

  const details = [escape(contact.phone), escape(contact.location),
    contact.email ? "\\href{mailto:" + escape(contact.email) + "}{" + escape(contact.email) + "}" : "",
    contact.linkedin && link(contact.linkedin, "LinkedIn"), contact.github && link(contact.github, "GitHub"),
    (contact.website || links.get("portfolio")) && link(contact.website || links.get("portfolio"), "Portfolio")];
  const header = ["\\begin{center}", "{\\" + layout.nameSize + " \\textbf{" + escape(contact.fullName) + "}} \\\\",
    "\\vspace{2pt}\\small " + details.filter(Boolean).join(" $|$ "), "\\end{center}", "\\vspace{-10pt}"];
  const sections = new Map<string, [string, string]>();
  const education: string[] = [];
  for (let i = 0; i < model.education.length; i++) {
    const row = model.education[i];
    if (!row) continue;
    const next = model.education[i + 1];
    if (!row.dates && !row.institution && next?.dates && !next.institution) {
      education.push(subheading(...splitPlace(row.degree ?? "", contact.location), next.degree ?? "", next.dates));
      i++;
    } else if (row.degree?.startsWith("- ")) {
      education.push(list([row.degree.slice(2)]));
    } else {
      education.push(subheading(row.institution || row.degree || "", row.location ?? "", row.institution ? row.degree ?? "" : "", row.dates ?? ""));
    }
  }
  sections.set("summary", ["Summary", model.summaryBase ? "\\small{" + styled(model.summaryBase) + "}" : ""]);
  sections.set("education", ["Education", outer(education)]);
  sections.set("experience", ["Experience", outer(model.experience.flatMap((role, index) => {
    if (dropped.has("role" + index)) return [];
    const place = role.location ? [role.company, role.location] : splitPlace(role.company, contact.location);
    return [subheading(role.title, [role.start, role.end].filter(Boolean).join(" -- "), ...place),
      list(role.bullets.filter(b => !dropped.has(b.id)).map(b => b.text))];
  }))]);
  sections.set("projects", ["Projects", outer(model.projects.filter(p => !dropped.has(p.id)).flatMap(project => {
    const [name = "", ...stack] = project.name.split(/\s*\|\s*/);
    const title = link(links.get(key(name)), "\\textbf{" + escape(name) + "}");
    return ["\\resumeProjectHeading{" + title + (stack.length ? " $|$ \\emph{" + escape(stack.join(", ")) + "}" : "") + "}",
      list(lines(project.description))];
  }))]);
  sections.set("skills", ["Technical Skills", skillLines(body, model)]);
  sections.set("certifications", ["Certifications", list(model.certifications.filter(c => !dropped.has(c.id)).map(c => c.name))]);
  sections.set("additional", ["Additional information", list(lines(model.additional ?? ""))]);
  const output = [preamble(source, paper, layout.fontSize), ...header];
  for (const id of new Set([...layout.headings.keys(), ...sections.keys()])) {
    const section = sections.get(id);
    if (!section?.[1]) continue;
    output.push("\\section{" + (layout.headings.get(id) ?? section[0]) + "}", section[1]);
  }
  return output.concat("\\end{document}", "").join("\n");
}
