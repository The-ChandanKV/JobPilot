'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const Compile = require('../lib/compile.js');
const { launchBrowser } = require('./helpers/cdp.js');

const FAKE_PDF = Buffer.from('%PDF-1.7\n1 0 obj << /Type /Page >> endobj\n%%EOF', 'latin1');
const PDF_LIB_PARSER = { name: 'pdf-lib', label: 'pdf-lib (test seam)', command: null };

const SHORT_RESUME = String.raw`\documentclass[10pt,letterpaper]{article}
\begin{document}
\begin{center}
{\Huge \textbf{Jordan Avery}}\\[3pt]
{\small jordan.avery@example.test \textbar{} +1 555 010 0042}
\end{center}
\section*{SUMMARY}
Synthetic candidate with six years of experience building Python services and data pipelines.
\section*{SKILLS}
\textbf{Languages:} Python, SQL, TypeScript \\
\textbf{Backend:} FastAPI, PostgreSQL, Redis, Docker
\section*{EXPERIENCE}
\textbf{Senior Backend Engineer} \hfill 2022 -- Present \\
\begin{itemize}
\item Built synthetic billing APIs in Python and FastAPI with PostgreSQL storage.
\item Built synthetic Apache Airflow pipelines and dbt models for daily reporting.
\end{itemize}
\section*{EDUCATION}
\textbf{B.S. Computer Science} \hfill 2019
\end{document}`;

function buildLongResume() {
  const lines = [String.raw`\documentclass[10pt,letterpaper]{article}`, String.raw`\begin{document}`];
  lines.push(String.raw`\section*{SUMMARY}`);
  lines.push('Synthetic multi-page overflow fixture. '.repeat(40));
  for (let s = 0; s < 8; s++) {
    lines.push(String.raw`\section*{SECTION ` + (s + 1) + '}');
    lines.push(String.raw`\begin{itemize}`);
    for (let i = 0; i < 22; i++) {
      lines.push(String.raw`\item Synthetic bullet ` + (s + 1) + '.' + (i + 1) + ' describing a fictional accomplishment with enough words to wrap onto a second line in a normal resume layout so the document grows well beyond one page.');
    }
    lines.push(String.raw`\end{itemize}`);
  }
  lines.push(String.raw`\end{document}`);
  return lines.join('\n');
}

function withTimeout(promise, ms, label) {
  let timer;
  const timeout = new Promise(function (_, reject) {
    timer = setTimeout(function () { reject(new Error('Timed out after ' + ms + 'ms waiting for ' + label)); }, ms);
  });
  return Promise.race([promise, timeout]).finally(function () { clearTimeout(timer); });
}

function pdfLibOrNull() {
  return Compile.loadPdfLib();
}

test('pdfGate fails closed for unknown, zero, and multi-page counts and only allows exactly one page', () => {
  assert.deepEqual(Compile.pdfGate(1), { pages: 1, pageCountKnown: true, onePage: true, downloadAllowed: true });
  assert.deepEqual(Compile.pdfGate(2), { pages: 2, pageCountKnown: true, onePage: false, downloadAllowed: false });
  assert.deepEqual(Compile.pdfGate(0), { pages: 0, pageCountKnown: false, onePage: false, downloadAllowed: false });
  assert.deepEqual(Compile.pdfGate(-3), { pages: 0, pageCountKnown: false, onePage: false, downloadAllowed: false });
  assert.deepEqual(Compile.pdfGate(1.5), { pages: 0, pageCountKnown: false, onePage: false, downloadAllowed: false });
  assert.deepEqual(Compile.pdfGate(undefined), { pages: 0, pageCountKnown: false, onePage: false, downloadAllowed: false });
  assert.deepEqual(Compile.pdfGate(NaN), { pages: 0, pageCountKnown: false, onePage: false, downloadAllowed: false });
  assert.deepEqual(Compile.pdfGate(Infinity), { pages: 0, pageCountKnown: false, onePage: false, downloadAllowed: false });
});

test('parseParserOutput reads only exact parser output and rejects malformed or ambiguous counts', () => {
  assert.equal(Compile.parseParserOutput('pdf-lib', 1), 1);
  assert.equal(Compile.parseParserOutput('pdf-lib', 2), 2);
  assert.equal(Compile.parseParserOutput('pdf-lib', 0), null);
  assert.equal(Compile.parseParserOutput('pdf-lib', -1), null);
  assert.equal(Compile.parseParserOutput('pdf-lib', 1.5), null);
  assert.equal(Compile.parseParserOutput('pdf-lib', '1'), null, 'string counts are not trusted');
  assert.equal(Compile.parseParserOutput('pdf-lib', NaN), null);
  assert.equal(Compile.parseParserOutput('pdf-lib', 100000), null);

  assert.equal(Compile.parseParserOutput('pdfinfo', 'Pages: 1\nEncrypted: no\n'), 1);
  assert.equal(Compile.parseParserOutput('pdfinfo', 'Pages: 2\nPages: 2\n'), null, 'duplicate Pages lines are ambiguous');
  assert.equal(Compile.parseParserOutput('pdfinfo', 'Pages: 0\n'), null);
  assert.equal(Compile.parseParserOutput('pdfinfo', 'Pages: 1x\n'), null);
  assert.equal(Compile.parseParserOutput('pdfinfo', 'not pdfinfo output'), null);
  assert.equal(Compile.parseParserOutput('qpdf', '1\n'), 1);
  assert.equal(Compile.parseParserOutput('qpdf', '1 2\n'), null);
});

test('no parser installed fails closed and ignores forged raw /Type /Page and /Count markers', async () => {
  const forgedOnePage = Buffer.from('%PDF-1.7\n1 0 obj << /Type /Page /Count 1 >> endobj\n%%EOF', 'latin1');
  // A null optional module (or parser: null) must yield unknown even when the
  // raw bytes look like a perfect one-page PDF to a regex counter.
  const noLib = await Compile.readPdfPageCount(forgedOnePage, { parser: PDF_LIB_PARSER, loadPdfLib: () => null });
  assert.equal(noLib.known, false);
  assert.equal(noLib.pages, null);
  assert.equal(noLib.parser, 'pdf-lib (test seam)');

  const noParser = await Compile.readPdfPageCount(forgedOnePage, { parser: null });
  assert.deepEqual(noParser, { known: false, pages: null, parser: null });

  const prev = process.env.JOBPILOT_PDF_PARSER;
  process.env.JOBPILOT_PDF_PARSER = 'none';
  try {
    assert.equal(Compile.findPdfParser(), null);
  } finally {
    if (prev == null) delete process.env.JOBPILOT_PDF_PARSER; else process.env.JOBPILOT_PDF_PARSER = prev;
  }
});

test('pdf-lib parsing failures, prototype tricks, and unusable counts fail closed', async () => {
  const attempts = [
    () => { throw new Error('synthetic malformed cross-reference table'); },
    () => ({ PDFDocument: { load: async function () { throw new Error('encrypted'); } } }),
    () => ({ PDFDocument: { load: async function () { return { getPageCount: () => 0 }; } } }),
    () => ({ PDFDocument: { load: async function () { return { getPageCount: () => -2 }; } } }),
    () => ({ PDFDocument: { load: async function () { return { getPageCount: () => NaN }; } } }),
    () => ({ PDFDocument: { load: async function () { return { getPageCount: () => '1' }; } } }),
    () => ({ PDFDocument: { load: async function () { return { getPageCount: () => 100000 }; } } }),
    () => ({ PDFDocument: {} }),
    () => null,
    () => undefined
  ];
  for (const loadPdfLib of attempts) {
    const res = await Compile.readPdfPageCount(FAKE_PDF, { parser: PDF_LIB_PARSER, loadPdfLib });
    assert.equal(res.known, false, 'loader ' + String(loadPdfLib) + ' must fail closed');
    assert.equal(res.pages, null);
  }

  const notPdf = await Compile.readPdfPageCount(Buffer.from('not a pdf', 'latin1'), {
    parser: PDF_LIB_PARSER,
    loadPdfLib: () => ({ PDFDocument: { load: async function () { return { getPageCount: () => 1 }; } } })
  });
  assert.equal(notPdf.known, false, 'a non-PDF byte string must never be parsed as one page');
  const empty = await Compile.readPdfPageCount(Buffer.alloc(0), { parser: PDF_LIB_PARSER, loadPdfLib: () => ({}) });
  assert.equal(empty.known, false);
});

test('pdf-lib seam: only a real parsed count of one unlocks download; two pages stay blocked with no bytes', async () => {
  const one = await Compile.readPdfPageCount(FAKE_PDF, {
    parser: PDF_LIB_PARSER,
    loadPdfLib: () => ({ PDFDocument: { load: async function (bytes) { assert.ok(bytes instanceof Uint8Array); assert.ok(!(bytes instanceof Buffer), 'pdf-lib gets a plain Uint8Array'); return { getPageCount: () => 1 }; } } })
  });
  assert.deepEqual(one, { known: true, pages: 1, parser: 'pdf-lib (test seam)' });

  const two = await Compile.readPdfPageCount(FAKE_PDF, {
    parser: PDF_LIB_PARSER,
    loadPdfLib: () => ({ PDFDocument: { load: async function () { return { getPageCount: () => 2 }; } } })
  });
  assert.deepEqual(two, { known: true, pages: 2, parser: 'pdf-lib (test seam)' });

  // pdf-lib is asked not to trust encrypted or malformed input.
  const seenOptions = [];
  await Compile.readPdfPageCount(FAKE_PDF, {
    parser: PDF_LIB_PARSER,
    loadPdfLib: () => ({ PDFDocument: { load: async function (_bytes, opts) { seenOptions.push(opts); return { getPageCount: () => 1 }; } } })
  });
  assert.equal(seenOptions.length, 1);
  assert.equal(seenOptions[0].ignoreEncryption, false);
  assert.equal(seenOptions[0].updateMetadata, false);
  assert.equal(seenOptions[0].throwOnInvalidObject, true);
});

test('optional pdf-lib integration with real PDF documents (runs automatically once pdf-lib is installed)', async (t) => {
  const lib = pdfLibOrNull();
  if (!lib) return t.skip('pdf-lib is not installed yet; approve installing optional dependency pdf-lib@1.17.1 and rerun this suite');

  const oneDoc = await lib.PDFDocument.create();
  oneDoc.addPage();
  const oneBytes = Buffer.from(await oneDoc.save());
  const one = await Compile.readPdfPageCount(oneBytes, { parser: PDF_LIB_PARSER });
  assert.deepEqual(one, { known: true, pages: 1, parser: 'pdf-lib (test seam)' });

  const multiDoc = await lib.PDFDocument.create();
  multiDoc.addPage();
  multiDoc.addPage();
  multiDoc.addPage();
  const multiBytes = Buffer.from(await multiDoc.save());
  const multi = await Compile.readPdfPageCount(multiBytes, { parser: PDF_LIB_PARSER });
  assert.deepEqual(multi, { known: true, pages: 3, parser: 'pdf-lib (test seam)' });

  const malformed = await Compile.readPdfPageCount(Buffer.from('%PDF-1.7\n1 0 obj << /Type /Page >> endobj\n%%EOF', 'latin1'), { parser: PDF_LIB_PARSER });
  assert.equal(malformed.known, false, 'a malformed PDF with a page-looking header must fail closed');
  assert.equal(malformed.pages, null);

  const truncated = await Compile.readPdfPageCount(oneBytes.subarray(0, Math.floor(oneBytes.length / 2)), { parser: PDF_LIB_PARSER });
  assert.equal(truncated.known, false, 'a truncated PDF must fail closed');

  // The automatic parser (findPdfParser) must now pick pdf-lib.
  const auto = await Compile.readPdfPageCount(oneBytes);
  assert.equal(auto.known, true);
  assert.equal(auto.pages, 1);
  assert.match(auto.parser, /pdf-lib/);
});

test('buildResumeHtml locks the document down with CSP, escapes the title, and makes no script or remote request in a real DOM', async (t) => {
  const rendered = { html: '<div class="resume-page">ok</div>', meta: { paper: 'a4', fontSize: 11 }, warnings: [] };
  const injected = '</title><script>alert(1)</script><img src=https://evil.example.test/x><link rel=stylesheet href=https://evil.example.test/x.css>';
  const html = Compile.buildResumeHtml(rendered, { title: injected });
  assert.match(html, /http-equiv="Content-Security-Policy"/);
  assert.match(html, /default-src 'none'/);
  assert.match(html, /style-src 'unsafe-inline'/);
  assert.match(html, /img-src data:/);
  assert.match(html, /font-src 'none'/);
  assert.ok(!html.includes('<script>alert(1)</script>'));
  assert.ok(!html.includes('<img'), 'injected markup must stay escaped text');
  assert.match(html, /&lt;script&gt;alert\(1\)&lt;\/script&gt;/);
  assert.match(html, /&lt;img src=https:\/\/evil\.example\.test\/x&gt;/, 'the title is inert escaped text, not an element or URL reference');
  assert.equal((html.match(/<script/gi) || []).length, 0);
  assert.equal((html.match(/<img/gi) || []).length, 0);
  assert.equal((html.match(/<link/gi) || []).length, 0);
  assert.match(html, /@page \{ size: A4; margin: 0; \}/);
  assert.match(html, /paper-a4 resume-size-11/);
  const letter = Compile.buildResumeHtml({ html: '<p>x</p>', meta: {}, warnings: [] }, {});
  assert.match(letter, /@page \{ size: letter; margin: 0; \}/);

  if (!Compile.findBrowser()) {
    t.diagnostic('No local browser: DOM/network title-injection assertion skipped (static CSP/escaping assertions still ran)');
    return;
  }
  const browser = await launchBrowser();
  try {
    const page = await browser.newPage();
    await page.send('Network.enable');
    const requests = [];
    page.on('Network.requestWillBeSent', function (event) {
      if (event && event.request && event.request.url) requests.push(event.request.url);
    });
    await page.navigate('data:text/html;charset=utf-8,' + encodeURIComponent(html));
    // Let any incorrectly-injected subresource try to load before inspecting.
    await new Promise(function (resolve) { setTimeout(resolve, 400); });
    const dom = JSON.parse(await page.evaluate(`JSON.stringify({
      titleText: document.title,
      scripts: document.querySelectorAll('script').length,
      imgs: document.querySelectorAll('img').length,
      links: document.querySelectorAll('link').length,
      resourceUrls: performance.getEntriesByType('resource').map(function (e) { return e.name; }),
      bodyText: document.body.textContent
    })`));
    assert.equal(dom.scripts, 0, 'no script element may exist in the resume DOM');
    assert.equal(dom.imgs, 0, 'injected <img> must remain title text, not an element');
    assert.equal(dom.links, 0, 'injected <link> must remain title text, not an element');
    assert.match(dom.titleText, /<script>alert\(1\)<\/script>/, 'the payload is inert title text');
    assert.ok(!dom.bodyText.includes('alert(1)'), 'the injected payload must not leak into the resume body');
    const remoteRequests = requests.filter(function (url) { return /^https?:/i.test(url); });
    assert.deepEqual(remoteRequests, [], 'loading the resume HTML must make zero remote network requests');
    assert.deepEqual(dom.resourceUrls, [], 'no subresource may be loaded by the resume document');
    page.close();
  } finally {
    await browser.close();
  }
});

test('compileResume validates input before touching any engine', async () => {
  const empty = await Compile.compileResume({ source: '   ' });
  assert.equal(empty.ok, false);
  assert.equal(empty.error.code, 'EMPTY_SOURCE');

  const tooBig = await Compile.compileResume({ source: 'x'.repeat(Compile.MAX_SOURCE_CHARS + 1) });
  assert.equal(tooBig.ok, false);
  assert.equal(tooBig.error.code, 'SOURCE_TOO_LARGE');

  const prevEngine = process.env.JOBPILOT_LATEX_ENGINE;
  process.env.JOBPILOT_LATEX_ENGINE = 'none';
  try {
    const noLatex = await Compile.compileResume({ source: SHORT_RESUME, engine: 'pdflatex' });
    assert.equal(noLatex.ok, false);
    assert.equal(noLatex.error.code, 'LATEX_NOT_INSTALLED');
    assert.match(noLatex.error.message, /never installs software/i);
  } finally {
    if (prevEngine == null) delete process.env.JOBPILOT_LATEX_ENGINE; else process.env.JOBPILOT_LATEX_ENGINE = prevEngine;
  }
});

test('local text layout blocks forced page breaks, unsupported characters and missing verification', async t => {
  for (const key of ['JOBPILOT_PRINT', 'JOBPILOT_PDF_PARSER']) {
    const previous = process.env[key];
    t.after(() => {
      if (previous === undefined) delete process.env[key];
      else process.env[key] = previous;
    });
  }
  process.env.JOBPILOT_PRINT = 'text';
  const render = body => Compile.compileResume({
    source: '\\begin{document}' + body + '\\end{document}', engine: 'html', paper: 'a4'
  });
  const multiple = await render('First\\newpage Second');
  assert.equal(multiple.ok, true);
  if (Compile.findPdfParser()) {
    assert.equal(multiple.pageCountKnown, true);
    assert.equal(multiple.pages, 2);
  }
  assert.equal(multiple.downloadAllowed, false);
  assert.equal(multiple.pdfBase64, undefined);
  const unsupported = await render('Name \u0c95');
  assert.equal(unsupported.ok, false);
  assert.equal(unsupported.error.code, 'PDF_RENDER_FAILED');
  assert.equal(unsupported.pdfBase64, undefined);
  process.env.JOBPILOT_PDF_PARSER = 'none';
  const unknown = await render('One page');
  assert.equal(unknown.pageCountKnown, false);
  assert.equal(unknown.downloadAllowed, false);
  assert.equal(unknown.pdfBase64, undefined);
});

test('built-in renderer output is genuine, but unsafe LaTeX never executes shell or includes local files', async (t) => {
  const marker = 'JOBPILOT_WRITE18_MARKER_' + process.pid;
  const evil = String.raw`\documentclass{article}
\begin{document}
\section*{X}
\write18{echo ` + marker + String.raw` > pwned.txt}
\input{/etc/passwd}
Literal text: <script>alert(1)</script>
\end{document}`;
  const result = await withTimeout(Compile.compileResume({ source: evil, engine: 'html', paper: 'letter' }), 60000, 'evil-source compile');
  assert.equal(result.ok, true, JSON.stringify(result.error));
  assert.equal(result.engine, 'html');
  assert.ok(result.warnings.some((w) => /not loaded/i.test(w)), 'input warning expected');
  assert.ok(result.warnings.some((w) => /Unsupported command/i.test(w)), 'unsupported command warning expected');
  assert.equal(typeof result.bytes, 'number');
  const pdf = Buffer.from(result.bytes > 0 && result.pdfBase64 ? result.pdfBase64 : '', 'base64');
  if (result.pageCountKnown) {
    assert.equal(result.pageCountParser !== null, true);
    assert.equal(result.onePage, result.pages === 1);
    assert.equal(result.downloadAllowed, result.onePage);
    if (result.downloadAllowed) {
      assert.equal(pdf.subarray(0, 5).toString(), '%PDF-');
      assert.equal(pdf.length, result.bytes);
    }
  } else {
    assert.equal(result.pages, 0);
    assert.equal(result.onePage, false);
    assert.equal(result.downloadAllowed, false);
    assert.equal(result.pdfBase64, undefined, 'unverified PDF bytes must not be returned');
    assert.match(result.blockedReason, /fail/i);
  }
});

test('PDF gate end to end: verified one-page short resume passes; multi-page long resume is blocked without clipping', async (t) => {
  const parserInstalled = Boolean(Compile.findPdfParser());

  const short = await withTimeout(Compile.compileResume({ source: SHORT_RESUME, engine: 'html', paper: 'letter' }), 60000, 'short resume compile');
  assert.equal(short.ok, true, JSON.stringify(short.error));
  assert.equal(short.meta.paper, 'letter');
  assert.equal(short.meta.documentEnvironmentFound, true);
  assert.ok(short.compileMs >= 0);

  const longSource = buildLongResume();
  const long = await withTimeout(Compile.compileResume({ source: longSource, engine: 'html', paper: 'letter' }), 60000, 'long resume compile');
  assert.equal(long.ok, true, 'the compiler still reports the render result, but the gate blocks it: ' + JSON.stringify(long.error));
  assert.equal(long.downloadAllowed, false);
  assert.equal(long.onePage, false);
  assert.equal(long.pdfBase64, undefined, 'blocked PDF bytes must not be returned to the caller');
  assert.ok(!long.warnings.some((w) => /clipped/i.test(w)), 'no silent clipping is reported');

  if (!parserInstalled) {
    // Without pdf-lib even the multi-page overflow PDF has no trusted page count.
    assert.equal(long.pageCountKnown, false);
    assert.equal(long.pages, 0);
    assert.match(long.blockedReason, /PDF page count is unknown/i);
    // Approval gate: without pdf-lib no page count is available, so even the
    // short resume must fail closed and return no PDF bytes.
    assert.equal(short.pageCountKnown, false);
    assert.equal(short.pages, 0);
    assert.equal(short.onePage, false);
    assert.equal(short.downloadAllowed, false);
    assert.equal(short.pdfBase64, undefined);
    assert.match(short.blockedReason, /PDF page count is unknown/i);
    assert.ok(short.warnings.some((w) => /could not be verified/i.test(w)));
    t.diagnostic('pdf-lib is not installed: real one-page/multi-page PDF gate checks ran in fail-closed mode; install optional pdf-lib@1.17.1 to activate verified page counts');
  } else {
    assert.equal(long.pageCountKnown, true);
    assert.ok(long.pages >= 2, 'expected a genuinely multi-page PDF, got pages=' + long.pages);
    assert.match(long.blockedReason, /not clipped automatically/i);

    assert.equal(short.pages, 1);
    assert.equal(short.pageCountKnown, true);
    assert.equal(short.onePage, true);
    assert.equal(short.downloadAllowed, true);
    assert.equal(typeof short.pdfBase64, 'string');
    assert.equal(short.blockedReason, undefined);
    assert.match(short.pageCountParser, /pdf-lib|pdfinfo|qpdf/);
  }
});
