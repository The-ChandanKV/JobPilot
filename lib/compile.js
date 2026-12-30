'use strict';

const fs = require('fs');
const fsp = require('fs/promises');
const os = require('os');
const path = require('path');
const { spawn, spawnSync } = require('child_process');
const { pathToFileURL } = require('url');
const Latex = require('../public/latex-renderer.js');
const { renderTextPdf } = require('./text-pdf.js');
const { preamble, formatMarker } = require('../jobpilot-career-desk/src/lib/resume-format.ts');

const PUBLIC_DIR = path.join(__dirname, '..', 'public');
const MAX_SOURCE_CHARS = 120000;

let resumeCssCache = null;
function resumeCss() {
  if (resumeCssCache == null) resumeCssCache = fs.readFileSync(path.join(PUBLIC_DIR, 'resume.css'), 'utf8');
  return resumeCssCache;
}

/* ----------------------------- Engine discovery --------------------------- */

function canRun(command, args) {
  try {
    const res = spawnSync(command, args, { encoding: 'utf8', timeout: 6000, windowsHide: true });
    return res.status === 0 || (res.stdout && res.stdout.length > 0);
  } catch (_) {
    return false;
  }
}

function findLatexEngine() {
  const forced = process.env.JOBPILOT_LATEX_ENGINE;
  if (forced && forced !== 'none') {
    if (canRun(forced, ['--version'])) return { name: forced, label: path.basename(forced) };
  }
  for (const cmd of ['pdflatex', 'xelatex']) {
    if (canRun(cmd, ['--version'])) return { name: cmd, label: cmd };
  }
  return null;
}

function findBrowser() {
  const forced = process.env.JOBPILOT_BROWSER;
  const candidates = [];
  if (forced) candidates.push({ name: 'configured', path: forced });
  if (process.platform === 'win32') {
    const pf = process.env.ProgramFiles || 'C:\\Program Files';
    const pf86 = process.env['ProgramFiles(x86)'] || 'C:\\Program Files (x86)';
    const local = process.env.LOCALAPPDATA || '';
    candidates.push(
      { name: 'Google Chrome', path: path.join(pf, 'Google', 'Chrome', 'Application', 'chrome.exe') },
      { name: 'Google Chrome', path: path.join(pf86, 'Google', 'Chrome', 'Application', 'chrome.exe') },
      { name: 'Microsoft Edge', path: path.join(pf86, 'Microsoft', 'Edge', 'Application', 'msedge.exe') },
      { name: 'Microsoft Edge', path: path.join(pf, 'Microsoft', 'Edge', 'Application', 'msedge.exe') },
      { name: 'Google Chrome', path: path.join(local, 'Google', 'Chrome', 'Application', 'chrome.exe') }
    );
  } else if (process.platform === 'darwin') {
    candidates.push(
      { name: 'Google Chrome', path: '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome' },
      { name: 'Microsoft Edge', path: '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge' },
      { name: 'Chromium', path: '/Applications/Chromium.app/Contents/MacOS/Chromium' }
    );
  } else {
    for (const [name, p] of [
      ['Google Chrome', '/usr/bin/google-chrome'], ['Google Chrome', '/usr/bin/google-chrome-stable'],
      ['Chromium', '/usr/bin/chromium'], ['Chromium', '/usr/bin/chromium-browser'],
      ['Microsoft Edge', '/usr/bin/microsoft-edge'], ['Microsoft Edge', '/usr/bin/microsoft-edge-stable']
    ]) candidates.push({ name, path: p });
  }
  for (const c of candidates) {
    try {
      if (c.path && fs.existsSync(c.path)) return c;
    } catch (_) { /* ignore */ }
  }
  return null;
}

/* ------------------------------ PDF page count ---------------------------- */

/*
 * Page counts come only from a proven PDF parser. The approved parser is the
 * optional local npm package `pdf-lib` (see package.json optionalDependencies);
 * if a system `pdfinfo` (Poppler) or `qpdf` happens to be installed it is used
 * as a fallback. Raw byte/regex scanning of PDF object headers or /Count values
 * is deliberately NOT used: compressed object streams, incremental updates,
 * and malformed files make that unreliable.
 *
 * Fail closed: if no parser is installed, the PDF is malformed, loading throws,
 * or the parsed page count is not a positive integer, the count is unknown and
 * download/application stay blocked.
 */

const PDF_PARSER_TIMEOUT_MS = 10000;
const MAX_PDF_BYTES_FOR_COUNT = 32 * 1024 * 1024;
const MAX_REASONABLE_PAGES = 100000;

function loadPdfLib() {
  try {
    // Optional dependency: absence is expected until the user approves installing it.
    return require('pdf-lib');
  } catch (_) {
    return null;
  }
}

function probeCommand(command, args) {
  try {
    const res = spawnSync(command, args, { encoding: 'utf8', timeout: 4000, windowsHide: true });
    if (res.error) return false;
    return res.status === 0 || /pdfinfo|qpdf/i.test(String(res.stdout || '') + String(res.stderr || ''));
  } catch (_) {
    return false;
  }
}

/**
 * Resolve the parser without ever guessing a page count. Order: pdf-lib from
 * optionalDependencies, then pdfinfo, then qpdf. JOBPILOT_PDF_PARSER=none
 * disables all parsers (useful for fail-closed tests).
 */
function findPdfParser() {
  if (String(process.env.JOBPILOT_PDF_PARSER || '').toLowerCase() === 'none') return null;
  if (loadPdfLib()) return { name: 'pdf-lib', label: 'pdf-lib (local optional npm package)', command: null };
  if (process.env.JOBPILOT_PDFINFO === 'none') return null;
  const forced = process.env.JOBPILOT_PDFINFO;
  if (forced) {
    if (probeCommand(forced, ['-v'])) return { name: 'pdfinfo', label: 'pdfinfo (configured)', command: forced };
    if (probeCommand(forced, ['--version'])) return { name: 'qpdf', label: 'qpdf (configured)', command: forced };
    return null;
  }
  if (probeCommand('pdfinfo', ['-v'])) return { name: 'pdfinfo', label: 'pdfinfo (Poppler)', command: 'pdfinfo' };
  if (probeCommand('qpdf', ['--version'])) return { name: 'qpdf', label: 'qpdf', command: 'qpdf' };
  return null;
}

function parseParserOutput(parserName, output) {
  if (parserName === 'pdf-lib') {
    const n = output;
    return Number.isInteger(n) && n > 0 && n < MAX_REASONABLE_PAGES ? n : null;
  }
  const text = String(output == null ? '' : output).replace(/\r/g, '');
  if (parserName === 'qpdf') {
    const trimmed = text.trim();
    if (/^\d+$/.test(trimmed)) {
      const n = parseInt(trimmed, 10);
      if (n > 0 && n < MAX_REASONABLE_PAGES) return n;
    }
    return null;
  }
  // pdfinfo prints exactly one "Pages: <n>" metadata line on success.
  const matches = Array.from(text.matchAll(/^Pages:[ \t]+([0-9]+)[ \t]*$/gm)).map(function (m) { return m[1]; });
  if (matches.length !== 1) return null;
  const n = parseInt(matches[0], 10);
  return n > 0 && n < MAX_REASONABLE_PAGES ? n : null;
}

function validCount(n) {
  return Number.isInteger(n) && n > 0 && n < MAX_REASONABLE_PAGES;
}

async function countWithPdfLib(pdfBuffer, lib) {
  if (!lib || !lib.PDFDocument || typeof lib.PDFDocument.load !== 'function') return null;
  // pdf-lib parses the real cross-reference table / page tree. ignoreEncryption
  // is false so encrypted files fail instead of being guessed at; metadata is
  // not rewritten. Any thrown parse error is treated as unknown, never 1 page.
  const doc = await lib.PDFDocument.load(new Uint8Array(pdfBuffer), {
    ignoreEncryption: false,
    updateMetadata: false,
    throwOnInvalidObject: true
  });
  if (!doc || typeof doc.getPageCount !== 'function') return null;
  const count = doc.getPageCount();
  return validCount(count) ? count : null;
}

/**
 * Read the page count of a PDF using a real parser only.
 * Returns { known, pages, parser } where pages is null whenever unknown.
 * `options` is a test seam: { parser, loadPdfLib, runParser } — never forwarded
 * from HTTP.
 */
async function readPdfPageCount(pdfBuffer, options) {
  const o = options || {};
  if (!Buffer.isBuffer(pdfBuffer) || pdfBuffer.length < 5 || pdfBuffer.subarray(0, 5).toString('latin1') !== '%PDF-') {
    return { known: false, pages: null, parser: null };
  }
  if (pdfBuffer.length > MAX_PDF_BYTES_FOR_COUNT) return { known: false, pages: null, parser: null };
  const parser = Object.prototype.hasOwnProperty.call(o, 'parser') ? o.parser : findPdfParser();
  if (!parser) return { known: false, pages: null, parser: null };
  const rawName = String(parser.name || '').toLowerCase();
  const name = rawName === 'pdf-lib' ? 'pdf-lib' : (rawName === 'qpdf' ? 'qpdf' : 'pdfinfo');
  const label = parser.label || parser.name || name;

  let output = null;
  let failed = false;
  if (typeof o.runParser === 'function') {
    try {
      const res = await o.runParser({ name: name, command: parser.command || name }, pdfBuffer);
      if (res && res.status === 0 && res.stdout != null) output = res.stdout;
      else failed = true;
    } catch (_) { failed = true; }
  } else if (name === 'pdf-lib') {
    try {
      const lib = typeof o.loadPdfLib === 'function' ? o.loadPdfLib() : loadPdfLib();
      output = await countWithPdfLib(pdfBuffer, lib);
      if (output == null) failed = true;
    } catch (_) {
      failed = true;
    }
  } else {
    const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'jobpilot-pdfcount-'));
    try {
      const file = path.join(tmp, 'resume.pdf');
      fs.writeFileSync(file, pdfBuffer);
      const args = name === 'qpdf' ? ['--show-npages', file] : [file];
      const res = spawnSync(parser.command || name, args, {
        encoding: 'utf8', timeout: PDF_PARSER_TIMEOUT_MS, windowsHide: true, maxBuffer: 1024 * 1024
      });
      if (!res.error && res.status === 0 && typeof res.stdout === 'string') output = res.stdout;
      else failed = true;
    } catch (_) {
      failed = true;
    } finally {
      try { fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 }); } catch (_) { /* ignore */ }
    }
  }
  if (failed || output == null) return { known: false, pages: null, parser: label };
  const pages = parseParserOutput(name, output);
  if (pages == null) return { known: false, pages: null, parser: label };
  return { known: true, pages: pages, parser: label };
}

/*
 * Fail-closed one-page decision. Unknown page counts and multi-page documents
 * are both blocked from download/application; nothing is clipped automatically.
 */
function pdfGate(pages) {
  const n = Number.isInteger(pages) && pages > 0 ? pages : 0;
  const pageCountKnown = n > 0;
  const onePage = pageCountKnown && n === 1;
  return { pages: n, pageCountKnown: pageCountKnown, onePage: onePage, downloadAllowed: onePage };
}

function attachPdfGate(result, pdf, count) {
  delete result.pdfBase64;
  const gate = pdfGate(count && count.known === true ? count.pages : null);
  result.pages = gate.pages;
  result.pageCountKnown = gate.pageCountKnown;
  result.onePage = gate.onePage;
  result.downloadAllowed = gate.downloadAllowed;
  result.pageCountParser = count && count.parser ? count.parser : null;
  if (gate.downloadAllowed) result.pdfBase64 = pdf.toString('base64');
  else if (gate.pageCountKnown) {
    result.blockedReason = 'The compiled PDF is ' + gate.pages + ' pages. JobPilot requires exactly one page: download and application actions are blocked, and the document is not clipped automatically.';
  } else {
    result.blockedReason = 'The PDF page count is unknown: no approved local parser produced a verified count (optional pdf-lib is not installed, or parsing failed). JobPilot fails closed, so download and application actions are blocked. Raw PDF object headers and /Count values are never guessed at.';
  }
  return result;
}

function getEngineStatus() {
  const browser = findBrowser();
  const latex = findLatexEngine();
  const parser = findPdfParser();
  return {
    browser: browser ? { name: browser.name, available: true } : { name: null, available: false },
    latex: latex ? { name: latex.label, available: true } : { name: null, available: false },
    autoEngine: latex ? 'pdflatex' : 'html',
    pageCountParser: parser
      ? { name: parser.label, available: true }
      : { name: 'pdf-lib (optional npm package, not installed)', available: false },
    onePageGate: parser
      ? 'enabled: ' + parser.label + ' parses the PDF page tree'
      : 'blocked (fail closed): page count is unknown until the optional pdf-lib package is installed with approval; raw PDF bytes are never counted'
  };
}

/* ----------------------------- Browser PDF path --------------------------- */

function paperCss(paper) {
  return '@page { size: ' + (paper === 'a4' ? 'A4' : 'letter') + '; margin: 0; }\n';
}

function buildResumeHtml(rendered, options) {
  const opts = options || {};
  const meta = rendered.meta || {};
  const paper = meta.paper === 'a4' ? 'a4' : 'letter';
  const sizeClass = meta.fontSize === 11 ? ' resume-size-11' : (meta.fontSize === 12 ? ' resume-size-12' : '');
  const title = Latex.escapeHtml(opts.title || 'JobPilot resume');
  return '<!doctype html>\n<html lang="en"><head><meta charset="utf-8">' +
    '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'; img-src data:; font-src \'none\'">' +
    '<title>' + title + '</title><style>\n' + paperCss(paper) + '\n' + resumeCss() +
    (Number.isFinite(meta.marginPt) ? '\n.resume-page { padding: ' + meta.marginPt + 'pt; }' : '') +
    '\n</style></head><body><div class="resume-page paper-' + paper + sizeClass + '">' + rendered.html + '</div></body></html>';
}

function runBrowserPdf(browserPath, html, timeoutMs) {
  return new Promise(async function (resolve, reject) {
    const tmp = await fsp.mkdtemp(path.join(os.tmpdir(), 'jobpilot-pdf-'));
    const htmlPath = path.join(tmp, 'resume.html');
    const pdfPath = path.join(tmp, 'resume.pdf');
    const profileDir = path.join(tmp, 'profile');
    let child = null;
    let settled = false;
    const finish = function (err, buffer) {
      if (settled) return;
      settled = true;
      const cleanup = function () {
        try { fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 8, retryDelay: 150 }); } catch (_) { /* OS may still hold a lock briefly */ }
      };
      if (err) { cleanup(); reject(err); } else { cleanup(); resolve(buffer); }
    };
    try {
      await fsp.writeFile(htmlPath, html, 'utf8');
      const args = [
        '--headless=new', '--disable-gpu', '--no-first-run', '--no-default-browser-check',
        '--disable-background-networking', '--disable-component-update', '--disable-sync',
        '--host-resolver-rules=MAP * ~NOTFOUND', '--metrics-recording-only', '--disable-default-apps', '--disable-extensions', '--mute-audio',
        '--hide-scrollbars', '--disable-dev-shm-usage',
        '--user-data-dir=' + profileDir,
        '--no-pdf-header-footer', '--print-to-pdf=' + pdfPath,
        pathToFileURL(htmlPath).href
      ];
      child = spawn(browserPath, args, { stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
      let stderr = '';
      let stdout = '';
      child.stdout.on('data', function (d) { if (stdout.length < 8000) stdout += d.toString(); });
      child.stderr.on('data', function (d) { if (stderr.length < 16000) stderr += d.toString(); });
      const timer = setTimeout(function () {
        try { child.kill(); } catch (_) { /* ignore */ }
        finish(new Error('PDF rendering timed out after ' + Math.round(timeoutMs / 1000) + 's.'));
      }, timeoutMs);
      child.on('error', function (err) { clearTimeout(timer); finish(err); });
      child.on('close', function (code) {
        clearTimeout(timer);
        try {
          if (code === 0 && fs.existsSync(pdfPath)) {
            const buf = fs.readFileSync(pdfPath);
            if (buf.length > 500 && buf.slice(0, 5).toString() === '%PDF-') return finish(null, buf);
          }
        } catch (_) { /* fall through */ }
        const detail = (stderr || stdout || '').trim().split(/\r?\n/).filter(Boolean).slice(-3).join(' | ');
        finish(new Error('Browser PDF rendering failed (exit ' + code + ')' + (detail ? ': ' + detail : '.')));
      });
    } catch (err) {
      finish(err);
    }
  });
}

/* ------------------------------ pdfLaTeX path ----------------------------- */

function runProcess(command, args, cwd, timeoutMs, envExtra) {
  return new Promise(function (resolve) {
    let child;
    try {
      child = spawn(command, args, {
        cwd: cwd,
        env: Object.assign({}, process.env, envExtra || {}),
        stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true
      });
    } catch (err) {
      return resolve({ code: -1, stdout: '', stderr: String(err && err.message || err), timedOut: false });
    }
    let stdout = '';
    let stderr = '';
    let timedOut = false;
    const limit = 120000;
    child.stdout.on('data', function (d) { if (stdout.length < limit) stdout += d.toString(); });
    child.stderr.on('data', function (d) { if (stderr.length < limit) stderr += d.toString(); });
    const timer = setTimeout(function () {
      timedOut = true;
      try { child.kill(); } catch (_) { /* ignore */ }
    }, timeoutMs);
    child.on('error', function (err) { clearTimeout(timer); resolve({ code: -1, stdout, stderr: String(err && err.message || err), timedOut }); });
    child.on('close', function (code) { clearTimeout(timer); resolve({ code: code == null ? -1 : code, stdout, stderr, timedOut }); });
  });
}

function latexErrorExcerpt(log) {
  const lines = String(log || '').replace(/\r/g, '').split('\n');
  let at = lines.findIndex(function (l) { return /^! /.test(l) || /^[^:\n]+:\d+: /.test(l); });
  if (at === -1) return lines.filter(function (l) { return l.trim(); }).slice(-6).join('\n');
  return lines.slice(at, at + 7).map(function (l) { return l.replace(/^!\s*/, ''); }).filter(Boolean).join('\n');
}

function compileWithLatex(engine, source, tmp, timeoutMs) {
  return new Promise(async function (resolve) {
    try {
      const texPath = path.join(tmp, 'resume.tex');
      const pdfPath = path.join(tmp, 'resume.pdf');
      const logPath = path.join(tmp, 'resume.log');
      await fsp.writeFile(texPath, source, 'utf8');
      const args = ['-no-shell-escape', '-interaction=nonstopmode', '-halt-on-error', '-file-line-error', 'resume.tex'];
      const run = await runProcess(engine.name, args, tmp, timeoutMs, { max_print_line: '1000' });
      let log = '';
      try { log = await fsp.readFile(logPath, 'utf8'); } catch (_) { log = ''; }
      if (run.timedOut) {
        return resolve({ ok: false, error: { code: 'LATEX_TIMEOUT', message: 'LaTeX compilation timed out. Check for an infinite loop or very large document.' } });
      }
      if (run.code === 0 && fs.existsSync(pdfPath)) {
        const pdf = await fsp.readFile(pdfPath);
        if (pdf.length > 500 && pdf.slice(0, 5).toString() === '%PDF-') return resolve({ ok: true, pdf: pdf });
      }
      const excerpt = latexErrorExcerpt(log || (run.stdout + '\n' + run.stderr));
      resolve({
        ok: false,
        error: {
          code: 'LATEX_ERROR',
          message: engine.label + ' could not compile this LaTeX. Fix the error or switch to the built-in renderer (subset of LaTeX).',
          details: excerpt || ('exit code ' + run.code)
        }
      });
    } catch (err) {
      resolve({ ok: false, error: { code: 'LATEX_ERROR', message: 'LaTeX compilation failed: ' + String(err && err.message || err) } });
    }
  });
}

/* -------------------------------- Public API ------------------------------ */

// Only the app's fixed resume definitions and its limited formatting vocabulary
// may reach the native TeX engine. Never compile a user's arbitrary preamble.
function validateResumeSource(source) {
  const options = source.match(/\\documentclass\[(a4|letter)paper,(10|11|12)pt\]\{article\}/);
  if (!options) return false;
  const header = preamble(source, options[1], options[2]);
  if (!source.startsWith(header) || !source.trimEnd().endsWith('\\end{document}')) return false;
  const body = source.slice(header.length, source.lastIndexOf('\\end{document}'));
  if (/[\x00-\x08\x0b\x0c\x0e-\x1f]|\^\^/.test(body)) return false;
  const allowed = /\\(?:begin\{center\}|end\{center\}|vspace\{(?:2|-10)pt\}|(?:resume(?:Item|Subheading|ProjectHeading|SubHeadingListStart|SubHeadingListEnd|ItemListStart|ItemListEnd|SkillList)|textbf|emph|textit|textbackslash|textasciitilde|textasciicircum|small|Huge|huge|LARGE|Large|section|href)(?![a-zA-Z])|[\\%$#&{}_])/g;
  if (/[\\%#^]/.test(body.replace(allowed, ''))) return false;
  if (/\\href(?![a-zA-Z])(?!\{(?:https:\/\/|mailto:)[^{}\s]+\}\{)/.test(body)) return false;
  return true;
}

async function compileFormattedResume(source, tmp, started) {
  const fail = (code, message) => ({ ok:false, error:{code, message} });
  if (!validateResumeSource(source)) return fail('INVALID_FORMAT', 'The draft contains unsupported LaTeX. Regenerate the draft or undo the edit.');
  const engine = process.env.JOBPILOT_TECTONIC || 'tectonic';
  await fsp.writeFile(path.join(tmp,'resume.tex'), source, 'utf8');
  const result = await runProcess(engine, ['-X','compile','--untrusted','--only-cached','--reruns','0','--keep-logs','resume.tex'],
    tmp, 25000, { TECTONIC_UNTRUSTED_MODE: '1' });
  const file = path.join(tmp, 'resume.pdf');
  if (result.code !== 0 || !fs.existsSync(file)) {
    return fail('TEMPLATE_RENDER_FAILED', 'Could not compile the template. Install Tectonic and run npm run setup:latex in the project folder, or check the draft for formatting errors.');
  }
  const log = await fsp.readFile(path.join(tmp, 'resume.log'), 'utf8');
  if (/Overfull \\[hv]box \((?:[2-9]\d+|\d{3,})(?:\.\d+)?pt|Missing character:/.test(log)) {
    return fail('TEMPLATE_OVERFLOW', 'A line is too wide or a character is missing. Shorten the line or correct the unsupported character.');
  }
  const pdf = await fsp.readFile(file);
  const count = await readPdfPageCount(pdf);
  return attachPdfGate({
    ok:true, engine:'tectonic', engineLabel:'Tectonic · LaTeX resume template', warnings:[],
    meta:{paper:source.includes('a4paper')?'a4':'letter', fontSize:Number(source.match(/,(\d+)pt\]/)?.[1])},
    bytes:pdf.length, compileMs:Date.now()-started, sourceChars:source.length
  }, pdf, count);
}

/**
 * Compile LaTeX source into a PDF.
 * @param {{source:string, paper?:string, engine?:'auto'|'html'|'pdflatex', title?:string}} input
 */
async function compileResume(input) {
  const started = Date.now();
  const opts = input || {};
  const source = String(opts.source == null ? '' : opts.source);
  if (!source.trim()) return { ok: false, error: { code: 'EMPTY_SOURCE', message: 'Paste or generate some LaTeX first.' } };
  if (source.length > MAX_SOURCE_CHARS) return { ok: false, error: { code: 'SOURCE_TOO_LARGE', message: 'The LaTeX source is too large (limit ' + MAX_SOURCE_CHARS.toLocaleString() + ' characters).' } };

  const requested = opts.engine === 'html' || opts.engine === 'pdflatex' ? opts.engine : 'auto';
  const latex = requested === 'html' ? null : findLatexEngine();
  let engine = requested;
  if (engine === 'auto') engine = latex ? 'pdflatex' : 'html';
  if (engine === 'pdflatex' && !latex) {
    return {
      ok: false,
      error: {
        code: 'LATEX_NOT_INSTALLED',
        message: 'No local pdflatex or xelatex was found. Use the built-in renderer for common resume LaTeX, or install a TeX distribution yourself (JobPilot never installs software).'
      }
    };
  }

  const tmp = await fsp.mkdtemp(path.join(os.tmpdir(), 'jobpilot-compile-'));
  try {
    if (source.startsWith(formatMarker)) return await compileFormattedResume(source, tmp, started);
    if (engine === 'pdflatex') {
      const result = await compileWithLatex(latex, source, tmp, 30000);
      if (!result.ok) return Object.assign({ engine: 'pdflatex', canFallback: true }, result);
      const pdf = result.pdf;
      const count = await readPdfPageCount(pdf);
      const base = {
        ok: true, engine: 'pdflatex', engineLabel: latex.label,
        warnings: count.known ? [] : ['PDF page count could not be verified; this PDF cannot be marked ready.'],
        meta: { paper: /a4paper/.test(source) ? 'a4' : 'letter' },
        bytes: pdf.length, compileMs: Date.now() - started
      };
      return attachPdfGate(base, pdf, count);
    }

    // Built-in safe subset renderer -> headless browser print-to-PDF.
    const rendered = Latex.renderLatex(source, { paper: opts.paper });
    const browser = process.env.JOBPILOT_PRINT === 'text' ? null : findBrowser();
    if (!Latex.htmlToText(rendered.html).trim()) {
      return {ok:false, engine:'html', error:{code:'EMPTY_RENDER',message:'No printable text was found in the supplied source.'}};
    }
    let pdf;
    let label;
    if (browser) {
      try {
        pdf = await runBrowserPdf(browser.path, buildResumeHtml(rendered,{title:opts.title}), 30000);
        label = browser.name + ' (built-in LaTeX subset)';
      } catch {
        rendered.warnings.push('Browser printing failed. Check the alternate layout carefully.');
      }
    }
    if (!pdf) {
      try {
        pdf = renderTextPdf(rendered);
        label = 'Local text layout (built-in LaTeX subset)';
        rendered.warnings.push('Simple text layout. Links are plain labels and spacing and styles may differ. Inspect the file before use.');
      } catch (error) {
        return {ok:false, engine:'html', error:{code:'PDF_RENDER_FAILED', message:error.message}};
      }
    }
    const count = await readPdfPageCount(pdf);
    if (count.known && count.pages === 1 && rendered.html.includes('class="latex-page-break"')) {
      return {ok:false, engine:'html', error:{code:'PAGE_BREAK_CONFLICT',message:'The source requests a page break. Remove it and review again.'}};
    }
    const base = {
      ok: true, engine: 'html', engineLabel: label,
      warnings: rendered.warnings.slice(), meta: rendered.meta,
      bytes: pdf.length, compileMs: Date.now() - started, sourceChars: source.length
    };
    if (!count.known) base.warnings.push('PDF page count could not be verified; this PDF cannot be marked ready.');
    return attachPdfGate(base, pdf, count);
  } finally {
    try { fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 8, retryDelay: 150 }); } catch (_) { /* ignore */ }
  }
}

module.exports = {
  validateResumeSource,
  compileResume,
  getEngineStatus,
  findBrowser,
  findLatexEngine,
  findPdfParser,
  loadPdfLib,
  readPdfPageCount,
  parseParserOutput,
  pdfGate,
  buildResumeHtml,
  MAX_SOURCE_CHARS
};
