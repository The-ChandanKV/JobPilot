'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const Latex = require('../public/latex-renderer.js');

const sample = String.raw`\documentclass[10pt,letterpaper]{article}
\begin{document}
\begin{center}
{\Huge \textbf{Jane Doe}}\\[3pt]
{\small jane.doe@example.test \textbar{} +1 555 010 0001}
\end{center}
\section*{SUMMARY}
Backend engineer with 5 years of experience.
\section*{SKILLS}
\textbf{Languages:} Python, SQL \\
\textbf{Cloud:} Docker, Redis \\
\section*{EXPERIENCE}
\textbf{Engineer} \hfill 2020 -- Present \\
\begin{itemize}
\item Built APIs in Python.
\end{itemize}
\end{document}`;

test('renders a common single-column resume and imports contact, summary, and skills', () => {
  const rendered = Latex.renderLatex(sample, { paper: 'letter' });
  assert.ok(rendered.html.includes('Jane Doe'));
  assert.ok(rendered.html.includes('Backend engineer with 5 years'));
  assert.ok(rendered.html.includes('Python, SQL'));
  assert.equal(rendered.meta.paper, 'letter');
  assert.equal(rendered.meta.documentEnvironmentFound, true);
  assert.equal(rendered.warnings.length, 0, JSON.stringify(rendered.warnings));

  const facts = Latex.importProfileFacts(sample);
  assert.equal(facts.contact.fullName, 'Jane Doe');
  assert.equal(facts.contact.email, 'jane.doe@example.test');
  assert.match(facts.contact.phone, /555/);
  assert.match(facts.summary, /Backend engineer/);
  assert.deepEqual(facts.skills.map((s) => s.category), ['Languages', 'Cloud']);
  assert.deepEqual(facts.skills[0].items, ['Python', 'SQL']);
  assert.ok(facts.notes.some((n) => /EXPERIENCE.*not imported automatically/.test(n)));
});

test('HTML escaping blocks script/attribute injection from resume text', () => {
  const evil = String.raw`\section*{X} <script>alert("x")</script> <img src=x onerror=alert(1)> \href{javascript:alert(1)}{click me}`;
  const rendered = Latex.renderLatex(evil, { paper: 'letter' });
  assert.ok(!rendered.html.includes('<script>'));
  assert.ok(!rendered.html.includes('<img'));
  assert.ok(!rendered.html.includes('javascript:'));
  assert.ok(rendered.html.includes('&lt;script&gt;'));
  assert.ok(rendered.warnings.some((w) => /unsupported or unsafe URL/i.test(w)));
});

test('external \\input is not loaded and unsupported commands surface warnings', () => {
  const rendered = Latex.renderLatex(String.raw`\section*{X} \input{/etc/passwd} \write18{calc}`, { paper: 'a4' });
  assert.equal(rendered.meta.paper, 'a4');
  assert.ok(!rendered.html.includes('root:'));
  assert.ok(rendered.html.includes('/etc/passwd'), 'the literal argument is shown as plain text, never read');
  assert.ok(rendered.warnings.some((w) => /not loaded/i.test(w)));
  assert.ok(rendered.warnings.some((w) => /Unsupported command/i.test(w)));
  assert.ok(!rendered.html.includes('<link'));
});

test('escapes special LaTeX characters safely and builds standard links', () => {
  assert.equal(Latex.escapeLatex('A&B 50% #1 $x_y {z} ~^\\'), 'A\\&B 50\\% \\#1 \\$x\\_y \\{z\\} \\textasciitilde{}\\textasciicircum{}\\textbackslash{}');
  assert.equal(Latex.escapeLatexUrl('https://example.test/a_b?x=1&y=2#top'), 'https://example.test/a_b?x=1\\&y=2\\#top');
  assert.equal(Latex.sanitizeHttpUrl('javascript:alert(1)'), '');
  assert.equal(Latex.sanitizeHttpUrl('https://example.test/a'), 'https://example.test/a');
  const href = Latex.renderLatex('\\href{https://example.test/a_b}{Portfolio}', { paper: 'letter' });
  assert.ok(href.html.includes('href="https://example.test/a_b"'));
  assert.ok(href.html.includes('Portfolio'));
});

test('empty or fragment LaTeX renders without throwing and missing document environment is harmless', () => {
  const empty = Latex.renderLatex('', { paper: 'letter' });
  assert.equal(typeof empty.html, 'string');
  const frag = Latex.renderLatex('\\section*{SUMMARY}\nHello world', { paper: 'letter' });
  assert.ok(frag.html.includes('Hello world'));
});
