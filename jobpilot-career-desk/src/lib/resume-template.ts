import { sectionKey } from "./resume-import.ts";

// Read layout hints only. The uploaded source may include someone else's facts
// and arbitrary TeX commands. Neither belongs in a generated application.
export function templateLayout(source: string) {
  const clean = source.replace(/(?<!\\)%[^\n]*/g, "");
  const options = clean.match(/\\documentclass\s*\[([^\]]*)\]/)?.[1] ?? "";
  const body = clean.split(/\\begin\s*\{document\}/).at(-1) ?? "";
  const margin = clean.match(/\bmargin\s*=\s*(\d*\.?\d+)\s*(in|cm|mm|pt)\b/i);
  const headings = new Map<string, string>();
  for (const match of body.matchAll(/\\(?:section|resumeSection|cvsection|subsection)\*?\s*\{((?:[^{}]|\{[^{}]*\}){1,90})\}/gi)) {
    const title = match[1]?.replace(/\\[a-zA-Z]+|[{}]/g, "").replace(/\\&/g, "&").trim() ?? "";
    const key = sectionKey(title);
    if (key && key !== "contact" && !headings.has(key) && /^[a-zA-Z &/-]+$/.test(title)) {
      headings.set(key, title.replace(/&/g, "\\&"));
    }
  }
  return {
    headings,
    fontSize: options.match(/\b(10|11|12)pt\b/)?.[1] ?? "10",
    paper: /\ba4paper\b/.test(options) ? "a4" : "letter",
    margin: margin ? margin[1] + String(margin[2]) : "",
    centered: !source.trim() || /\\(?:begin\s*\{center\}|centering|make(?:cv)?title)/.test(body),
    nameSize: body.match(/\\(Huge|huge|LARGE|Large)\b/)?.[1] ?? "Huge",
    numbered: /\\section\s*\{/.test(body) && !/\\section\*/.test(body) && !/\\titleformat|secnumdepth/.test(clean),
  };
}

export function validateTemplate(source: string) {
  if (source.length > 120000 || !/\\begin\s*\{document\}[\s\S]+\\end\s*\{document\}/.test(source) || source.includes("\u0000")) {
    throw new Error("Choose a complete LaTeX document with a document environment, up to 120,000 characters.");
  }
}

export function applyTemplate(latex: string, source: string) {
  if (!source.trim()) return latex;
  const layout = templateLayout(source);
  const [header = "", ...blocks] = latex.replace(/\n\\end\{document\}\s*$/, "").split(/\n(?=\\section\*\{)/);
  let top = header.replace("[10pt,", "[" + layout.fontSize + "pt,").replace("\\Huge ", "\\" + layout.nameSize + " ");
  if (layout.margin) top = top.replace("margin=0.55in", "margin=" + layout.margin);
  if (!layout.centered) top = top.replace("\\begin{center}", "").replace("\\end{center}", "");
  const sections = new Map<string,string>();
  for (const block of blocks) {
    const label = block.match(/^\\section\*\{([^}]+)\}/)?.[1] ?? "";
    const key = sectionKey(label) ?? label;
    const title = layout.headings.get(key) ?? label;
    sections.set(key, block.replace(/^\\section\*\{[^}]+\}/, () => (layout.numbered ? "\\section{" : "\\section*{") + title + "}"));
  }
  const order = new Set([...layout.headings.keys(), ...sections.keys()]);
  return [top, ...Array.from(order, key => sections.get(key)).filter(Boolean), "\\end{document}", ""].join("\n");
}
