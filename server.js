#!/usr/bin/env node
'use strict';

const http = require('http');
const fs = require('fs');
const fsp = require('fs/promises');
const path = require('path');
const { spawn } = require('child_process');

const compile = require('./lib/compile.js');
const jobsLib = require('./lib/jobs.js');
const payLib = require('./lib/pay.js');
const { importResume } = require('./lib/resume-import.js');
const { isBangaloreJob, isTechnicalTitle, clearPay } = require('./jobpilot-career-desk/src/lib/jobpilot-policy.ts');
const locationError = res => sendError(res, 422, 'BANGALORE_ONLY',
  'This posting must specify Bangalore or Bengaluru as its only job location. Remote and multi-city jobs are excluded.');

const VERSION = '1.0.0';
// Resume rendering assets (resume.css, latex-renderer.js) still live in public/.
// The served web frontend is the Lovable clone's static SPA build (same origin).
const PUBLIC_DIR = path.join(__dirname, 'public');
const EXTENSION_DIR = path.join(__dirname, 'extension');
const EXTENSION_ID = 'ejlgdickaalagbaoplhpijjbhffodpnd';
const DEFAULT_PORT = 8765;
const MAX_BODY_BYTES = 300 * 1024;
const FRONTEND_CANDIDATES = [
  path.join(__dirname, 'jobpilot-career-desk', 'dist')
];
const FRONTEND_SHELLS = ['index.html', '_shell.html'];

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml; charset=utf-8',
  '.png': 'image/png',
  '.ico': 'image/x-icon',
  '.txt': 'text/plain; charset=utf-8'
};

function securityHeaders(res, opts) {
  const o = opts || {};
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'no-referrer');
  res.setHeader('X-Frame-Options', 'DENY');
  res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
  res.setHeader('Permissions-Policy', 'camera=(), microphone=(), geolocation=(), payment=(), usb=(), serial=(), hid=()');
  if (o.html) {
    res.setHeader('Content-Security-Policy', "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; font-src 'self'; connect-src 'self'; frame-src 'self' blob:; object-src 'none'; base-uri 'none'; form-action 'none'; frame-ancestors 'none'");
  }
  res.setHeader('Cache-Control', o.noStore ? 'no-store' : 'no-cache');
}

function sendJson(res, status, data) {
  if (res.headersSent) return;
  const body = JSON.stringify(data);
  securityHeaders(res, { noStore: true });
  res.writeHead(status, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': Buffer.byteLength(body) });
  res.end(body);
}

function sendError(res, status, code, message, extra) {
  sendJson(res, status, Object.assign({ ok: false, error: { code: code, message: message } }, extra || {}));
}

function readJsonBody(req, limit = MAX_BODY_BYTES) {
  return new Promise(function (resolve, reject) {
    const ct = String(req.headers['content-type'] || '').toLowerCase();
    if (!/^application\/json\s*(?:;|$)/.test(ct)) {
      const err = new Error('Requests must use Content-Type: application/json.');
      err.status = 415; err.code = 'UNSUPPORTED_MEDIA_TYPE';
      return reject(err);
    }
    const declared = Number(req.headers['content-length']);
    if (Number.isFinite(declared) && declared > limit) {
      const err = new Error('Request body is too large.');
      err.status = 413; err.code = 'PAYLOAD_TOO_LARGE';
      return reject(err);
    }
    const chunks = [];
    let total = 0;
    let done = false;
    req.on('data', function (chunk) {
      if (done) return;
      total += chunk.length;
      if (total > limit) {
        done = true;
        const err = new Error('Request body is too large.');
        err.status = 413; err.code = 'PAYLOAD_TOO_LARGE';
        reject(err);
        req.resume();
        return;
      }
      chunks.push(chunk);
    });
    req.on('error', function (err) { if (!done) { done = true; reject(err); } });
    req.on('end', function () {
      if (done) return;
      done = true;
      const raw = Buffer.concat(chunks).toString('utf8');
      if (!raw.trim()) return resolve({});
      try {
        const parsed = JSON.parse(raw);
        if (!parsed || typeof parsed !== 'object' || Array.isArray(parsed)) {
          const err = new Error('JSON body must be an object.');
          err.status = 400; err.code = 'INVALID_JSON';
          return reject(err);
        }
        resolve(parsed);
      } catch (_) {
        const err = new Error('Invalid JSON body.');
        err.status = 400; err.code = 'INVALID_JSON';
        reject(err);
      }
    });
  });
}

/**
 * Localhost boundary for every request:
 *  - Host must be 127.0.0.1 or localhost on this server's port (DNS-rebinding guard).
 *  - Sec-Fetch-Site, when present, must be same-origin or none.
 *  - Origin, when present, must exactly equal http://<Host>.
 * No CORS headers are emitted anywhere. There is no OPTIONS handler.
 */
function requestBoundary(req, port) {
  const host = String(req.headers.host || '').toLowerCase();
  const allowedHosts = new Set(['127.0.0.1:' + port, 'localhost:' + port]);
  if (!allowedHosts.has(host)) return { ok: false, reason: 'Host header is not this local JobPilot origin.' };
  const site = String(req.headers['sec-fetch-site'] || '').toLowerCase();
  if (site && site !== 'same-origin' && site !== 'none') return { ok: false, reason: 'Cross-site requests to the local API are blocked.' };
  const origin = req.headers.origin;
  if (origin && String(origin).toLowerCase() !== 'http://' + host) return { ok: false, reason: 'Cross-origin requests to the local API are blocked.' };
  return { ok: true };
}

function statFile(filePath) {
  return fsp.stat(filePath).then(function (st) { return st.isFile() ? st : null; }).catch(function () { return null; });
}

function findFrontendShell(webDir) {
  if (!webDir) return null;
  for (const name of FRONTEND_SHELLS) {
    const candidate = path.join(webDir, name);
    try { if (fs.lstatSync(candidate).isFile()) return candidate; } catch (_) { /* keep looking */ }
  }
  return null;
}

/**
 * Locate the static SPA build of the Lovable clone that JobPilot serves on its
 * own trusted origin. An explicit webDir (tests) is used alone; otherwise
 * JOBPILOT_WEB_DIR wins, then the default nested clone build output.
 */
function resolveFrontend(webDirOverride) {
  if (webDirOverride) {
    const dir = path.resolve(String(webDirOverride));
    return { webDir: dir, shellPath: findFrontendShell(dir) };
  }
  const candidates = [];
  if (process.env.JOBPILOT_WEB_DIR) candidates.push(path.resolve(process.env.JOBPILOT_WEB_DIR));
  for (const c of FRONTEND_CANDIDATES) if (candidates.indexOf(c) === -1) candidates.push(c);
  for (const dir of candidates) {
    const shell = findFrontendShell(dir);
    if (shell) return { webDir: dir, shellPath: shell };
  }
  return { webDir: candidates[0] || null, shellPath: null };
}

function sendPlain(res, status, text, extraHeaders) {
  const body = String(text);
  securityHeaders(res, { noStore: true });
  const headers = Object.assign({
    'Content-Type': 'text/plain; charset=utf-8',
    'Content-Length': Buffer.byteLength(body)
  }, extraHeaders || {});
  res.writeHead(status, headers);
  res.end(body);
}

function sendFrontendMissing(res) {
  const body = '<!doctype html>\n<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">' +
    '<title>JobPilot frontend build not found</title><style>body{font:15px/1.55 system-ui,sans-serif;max-width:44rem;margin:3rem auto;padding:0 1.25rem;color:#17211f}' +
    'code{background:#eef2f1;padding:.1rem .35rem;border-radius:.25rem}h1{font-size:1.35rem}</style></head><body>' +
    '<h1>The JobPilot frontend has not been built yet</h1>' +
    '<p>The local API is running, but the static frontend build was not found. JobPilot serves the Lovable clone from this same origin after an approved dependency install and build.</p>' +
    '<p>See <code>README.md</code> in the JobPilot folder for the exact dependency approval list and build steps, then restart <code>npm start</code>.</p>' +
    '</body></html>';
  securityHeaders(res, { html: true, noStore: true });
  res.setHeader('Content-Security-Policy', "default-src 'none'; style-src 'unsafe-inline'");
  res.writeHead(503, { 'Content-Type': 'text/html; charset=utf-8', 'Content-Length': Buffer.byteLength(body) });
  res.end(body);
}

async function serveFrontendFile(req, res, filePath, pathname) {
  const st = await statFile(filePath);
  if (!st) return false;
  const ext = path.extname(filePath).toLowerCase();
  const isHtml = ext === '.html';
  securityHeaders(res, { html: isHtml, noStore: isHtml });
  if (!isHtml) {
    const immutable = pathname.indexOf('/assets/') === 0;
    res.setHeader('Cache-Control', immutable ? 'public, max-age=31536000, immutable' : 'no-cache');
  }
  res.writeHead(200, {
    'Content-Type': MIME[ext] || 'application/octet-stream',
    'Content-Length': st.size
  });
  if (req.method === 'HEAD') { res.end(); return true; }
  await new Promise(function (resolve) {
    const stream = fs.createReadStream(filePath);
    stream.on('error', function () { try { res.destroy(); } catch (_) { /* ignore */ } resolve(); });
    stream.on('end', resolve);
    res.on('close', resolve);
    stream.pipe(res);
  });
  return true;
}

/**
 * Same-origin SPA server for the built clone. Every unknown extension-less
 * navigation path falls back to the SPA shell; missing assets stay 404.
 */
async function serveFrontend(req, res, pathname, frontend) {
  if (req.method !== 'GET' && req.method !== 'HEAD') {
    return sendPlain(res, 405, 'Method not allowed', { Allow: 'GET, HEAD' });
  }
  if (!frontend || !frontend.shellPath) return sendFrontendMissing(res);
  let rel;
  try { rel = decodeURIComponent(pathname); } catch (_) { return sendPlain(res, 400, 'Bad request'); }
  if (rel === '/' || rel === '') return serveFrontendFile(req, res, frontend.shellPath, '/');
  if (rel.includes(':') || rel.indexOf('\0') !== -1 || rel.indexOf('\\') !== -1) return sendPlain(res, 404, 'Not found');
  const normalized = path.posix.normalize(rel);
  if (!normalized.startsWith('/') || normalized.indexOf('/../') !== -1 || normalized === '/..') return sendPlain(res, 404, 'Not found');
  const webDir = frontend.webDir;
  const filePath = path.resolve(webDir, '.' + normalized);
  if (filePath !== webDir && !filePath.startsWith(webDir + path.sep)) return sendPlain(res, 404, 'Not found');
  // A link inside dist must not expose files from outside the built client.
  if (await statFile(filePath)) {
    const [root, target] = await Promise.all([fsp.realpath(webDir), fsp.realpath(filePath)]);
    if (!target.startsWith(root + path.sep)) return sendPlain(res, 404, 'Not found');
    return serveFrontendFile(req, res, target, normalized);
  }
  // SPA fallback only for navigation-like paths (no file extension).
  if (path.posix.extname(normalized) === '') return serveFrontendFile(req, res, frontend.shellPath, normalized);
  return sendPlain(res, 404, 'Not found');
}

function createAppServer(options) {
  const opts = options || {};
  const jobs = opts.jobsService || jobsLib.createJobsService({searchApiKey: process.env.JOBPILOT_SEARCHAPI_KEY});
  const compileFn = opts.compileResume || compile.compileResume;
  const engineStatusFn = opts.getEngineStatus || compile.getEngineStatus;
  const frontend = resolveFrontend(opts.webDir);

  const server = http.createServer(async function (req, res) {
    let port = DEFAULT_PORT;
    try { const addr = server.address(); if (addr && typeof addr === 'object') port = addr.port; } catch (_) { /* ignore */ }
    const boundary = requestBoundary(req, port);
    if (!boundary.ok) {
      // Never add CORS headers, even to rejections. Browsers cannot read this body cross-origin.
      securityHeaders(res, { noStore: true });
      const body = JSON.stringify({ ok: false, error: { code: 'FORBIDDEN_ORIGIN', message: boundary.reason } });
      res.writeHead(403, { 'Content-Type': 'application/json; charset=utf-8', 'Content-Length': Buffer.byteLength(body) });
      return res.end(body);
    }

    let url;
    try { url = new URL(req.url, 'http://' + req.headers.host); } catch (_) { return sendError(res, 400, 'BAD_URL', 'Bad request URL.'); }
    const pathname = url.pathname;

    if (pathname === '/api/status') {
      if (req.method !== 'GET') return sendError(res, 405, 'METHOD_NOT_ALLOWED', 'Use GET for /api/status.');
      const engines = engineStatusFn();
      return sendJson(res, 200, {
        ok: true, name: 'JobPilot', version: VERSION,
        portalsConfigured: jobs.portalsConfigured?.() === true,
        origin: 'http://' + req.headers.host,
        pdf: { ...engines, autoEngine: 'html' },
        frontend: {
          mode: 'clone-static-same-origin',
          built: Boolean(frontend.shellPath),
          hint: frontend.shellPath
            ? 'Serving the local clone build from this same origin.'
            : 'Frontend build not found. Install approved dependencies and build jobpilot-career-desk (see README.md).'
        },
        extension: { enabled: port === DEFAULT_PORT, id: EXTENSION_ID, allowedOrigins: ['http://127.0.0.1:8765', 'http://localhost:8765'] },
        payRule: payLib.PAY_RULE,
        limits: { maxLatexChars: compile.MAX_SOURCE_CHARS, maxBodyBytes: MAX_BODY_BYTES, maxResumeBytes: 5 * 1024 * 1024 },
        privacy: {
          profileStorage: 'Browser localStorage on this device. Files are parsed in memory by the local server.',
          searchPayload: 'Search terms, optional location, source names, and limit only — never profile fields',
          resumeCompile: 'Local renderer uses temporary files and attempts cleanup after compilation.',
          autofill: 'Optional browser helper. Only fills a reviewed application after confirmation.',
          submission: 'Never automatic. You submit on the company site and confirm manually in JobPilot.',
          serverPersistence: 'No server database. Workspace data persists only in browser storage.'
        }
      });
    }

    if (pathname.startsWith('/api/')) {
      if (req.method === 'OPTIONS') return sendError(res, 405, 'METHOD_NOT_ALLOWED', 'CORS preflight is not supported.');
      if (req.method !== 'POST') return sendError(res, 405, 'METHOD_NOT_ALLOWED', 'Use POST with Content-Type: application/json.');

      let body;
      try { body = await readJsonBody(req, pathname === '/api/resume/import' ? 7 * 1024 * 1024 : MAX_BODY_BYTES); }
      catch (err) { return sendError(res, err.status || 400, err.code || 'BAD_REQUEST', String(err.message || err)); }

      if (pathname === '/api/resume/import') {
        try { return sendJson(res, 200, { ok: true, text: await importResume(body) }); }
        catch (err) { return sendError(res, 422, 'RESUME_IMPORT_FAILED', err.message); }
      }

      if (pathname === '/api/jobs/portals') {
        if (typeof body.key !== 'string' || (body.key !== '' && !/^[A-Za-z0-9._-]{12,256}$/.test(body.key))) {
          return sendError(res, 400, 'INVALID_KEY', 'Enter a valid SearchApi key.');
        }
        jobs.configurePortals(body.key);
        return sendJson(res, 200, {ok: true, portalsConfigured: jobs.portalsConfigured()});
      }

      if (pathname === '/api/jobs/discover') {
        try {
          const { results, sources } = await jobs.discover();
          if (!sources.some(source => source.ok)) return sendError(res, 502, 'NO_FEEDS', 'All public feeds are unavailable. Try again later.');
          const roles = new Map();
          for (const job of results) {
            if (job.expiresAt && job.expiresAt <= Date.now()) continue;
            if (!isBangaloreJob(job) || !isTechnicalTitle(job.title) || !job.applicationUrl?.startsWith('https://')) continue;
            const pay = payLib.assessJobPay(job);
            if (clearPay(pay)) roles.set(job.applicationUrl, { ...job, description: job.description.slice(0, 8000), pay });
          }
            const matches = [...roles.values()].sort((a,b) =>
              Number(b.minimumYears === 0) - Number(a.minimumYears === 0) ||
              (Date.parse(b.publishedAt) || 0) - (Date.parse(a.publishedAt) || 0));
          return sendJson(res, 200, {ok: true, sources, results: matches});
        } catch {
          return sendError(res, 502, 'SEARCH_FAILED', 'Could not refresh public listings. Your saved roles are unchanged.');
        }
      }

      if (pathname === '/api/jobs/manual') {
        const fields = ['title','company','description','location','url','salary','skills'];
        const limits = [180,140,30000,140,2048,120,1000];
        if (fields.some((key, i) => body[key] != null && (typeof body[key] !== 'string' || body[key].length > limits[i])) ||
            !body.title?.trim() || !body.company?.trim() || !body.description?.trim()) {
          return sendError(res, 400, 'INVALID_JOB', 'Provide a title, company and description within the field limits.');
        }
        const url = body.url?.trim() || '';
        if (url && (!jobsLib.safeHttpUrl(url) || !/^https:\/\//i.test(url))) {
          return sendError(res, 400, 'INVALID_URL', 'Use an HTTPS posting URL without credentials.');
        }
        // No DNS or network operation for manual entries.
        const job = jobsLib.baseJob('Manual entry', {
          title: body.title, company: body.company, description: body.description, location: body.location,
          tags: (body.skills || '').split(','), salary: body.salary, url
        });
        if (!isBangaloreJob(job)) return locationError(res);
        job.pay = payLib.assessJobPay(job);
        return sendJson(res, 200, { ok: true, job });
      }

      if (pathname === '/api/jobs/search') {
        if (typeof body.q !== 'string' || (body.location != null && typeof body.location !== 'string') ||
            !Array.isArray(body.sources) || !body.sources.length ||
            body.sources.some(id => !['remotive', 'arbeitnow', 'jobicy'].includes(id))) {
          return sendError(res, 400, 'INVALID_SEARCH', 'Enter a query and select at least one supported job board.');
        }
        try {
          const result = await jobs.search({ q: body.q, location: body.location, sources: body.sources, limit: body.limit });
          if (!result.ok) return sendError(res, 400, result.error.code, result.error.message);
          const gated = payLib.annotateJobs(result.results.filter(isBangaloreJob));
          return sendJson(res, 200, Object.assign({}, result, {
            results: gated.active,
            excludedByPay: gated.excludedByPay,
            payRule: payLib.PAY_RULE
          }));
        } catch (err) {
          return sendError(res, 502, 'SEARCH_FAILED', 'Job search failed unexpectedly. Check your internet connection and try fewer sources.');
        }
      }

      if (pathname === '/api/job/extract') {
        if (typeof body.url !== 'string' || body.url.length > 2048) return sendError(res, 400, 'INVALID_URL', 'Provide a job URL up to 2,048 characters.');
        try {
          const result = await jobs.extractJobFromUrl(body.url);
          if (!result.ok) {
            const status = result.error.code === 'INVALID_URL' ? 400 : (result.error.code === 'PRIVATE_ADDRESS' ? 403 : 422);
            return sendJson(res, status, { ok: false, error: result.error });
          }
          if (!isBangaloreJob(result.job)) return locationError(res);
          return sendJson(res, 200, Object.assign({}, result, {
            job: Object.assign({}, result.job, { pay: payLib.assessJobPay(result.job) }),
            payRule: payLib.PAY_RULE
          }));
        } catch (err) {
          return sendError(res, 500, 'EXTRACT_FAILED', 'Could not extract that job page. Paste the job description manually instead.');
        }
      }

      if (pathname === '/api/resume/compile') {
        if (typeof body.source !== 'string') return sendError(res, 400, 'INVALID_SOURCE', 'Provide LaTeX source as a string.');
        if (body.paper != null && body.paper !== 'letter' && body.paper !== 'a4') return sendError(res, 400, 'INVALID_PAPER', 'Paper must be letter or a4.');
        if (body.engine != null && ['auto', 'html'].indexOf(body.engine) === -1) return sendError(res, 400, 'INVALID_ENGINE', 'Only the local HTML renderer is available through the API.');
        try {
          const result = await compileFn({
            source: body.source, paper: body.paper || 'letter', engine: 'html',
            title: typeof body.title === 'string' ? body.title.slice(0, 180) : 'JobPilot resume'
          });
          if (result.ok !== true || result.pageCountKnown !== true || result.pages !== 1 ||
              result.onePage !== true || result.downloadAllowed !== true || result.error || result.blockedReason ||
              typeof result.pdfBase64 !== 'string' || !result.pdfBase64.startsWith('JVBERi0')) {
            delete result.pdfBase64;
            result.downloadAllowed = false;
            result.onePage = false;
            if (result.ok) result.blockedReason ||= 'An exact one-page PDF could not be verified.';
          }
          if (!result.ok) return sendJson(res, 422, result);
          return sendJson(res, 200, result);
        } catch (err) {
          return sendError(res, 500, 'COMPILE_FAILED', 'Resume compilation failed unexpectedly.');
        }
      }

      return sendError(res, 404, 'NOT_FOUND', 'Unknown API endpoint.');
    }

    try { return await serveFrontend(req, res, pathname, frontend); }
    catch (_) { if (!res.headersSent) return sendPlain(res, 404, 'Not found'); res.destroy(); }
  });
  return server;
}

function openBrowser(url) {
  try {
    if (process.platform === 'win32') spawn('cmd', ['/c', 'start', '', url], { detached: true, stdio: 'ignore', windowsHide: true }).unref();
    else if (process.platform === 'darwin') spawn('open', [url], { detached: true, stdio: 'ignore' }).unref();
    else spawn('xdg-open', [url], { detached: true, stdio: 'ignore' }).unref();
  } catch (_) { /* opening a browser is a convenience, not required */ }
}

function startFromCli() {
  const port = parseInt(process.env.PORT || String(DEFAULT_PORT), 10);
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    console.error('Invalid PORT. Use a number between 1 and 65535 (default 8765).');
    process.exit(1);
  }
  const server = createAppServer();
  server.on('error', async function (err) {
    if (err.code === 'EADDRINUSE') {
      const url = 'http://127.0.0.1:' + port + '/';
      try {
        const response = await fetch(url + 'api/status', { redirect: 'error', signal: AbortSignal.timeout(3000) });
        const info = await response.json();
        if (info.name === 'JobPilot' && info.frontend?.built && info.limits?.maxResumeBytes) {
          console.log('JobPilot is already running at ' + url);
          if (process.env.JOBPILOT_NO_OPEN !== '1') openBrowser(url);
          return;
        }
      } catch { /* The port belongs to a different or unavailable service. */ }
      console.error('Port ' + port + ' is already in use. Close the other process or run with a different PORT.');
      console.error('Note: the browser helper is preconfigured for port ' + DEFAULT_PORT + '.');
    } else {
      console.error('Could not start JobPilot: ' + err.message);
    }
    process.exit(1);
  });
  server.listen(port, '127.0.0.1', function () {
    const url = 'http://127.0.0.1:' + port + '/';
    console.log('JobPilot ' + VERSION + ' is running locally at ' + url);
    console.log('Local resume import and one-page PDFs. Only you submit applications.');
    console.log('Press Ctrl+C to stop.');
    const frontend = resolveFrontend();
    if (!frontend.shellPath) {
      console.warn('Frontend build not found: the API is up, but the UI needs the approved clone dependency install and build (see README.md).');
    }
    if (process.env.JOBPILOT_NO_OPEN !== '1') openBrowser(url);
  });
  const stop = function () { server.close(function () { process.exit(0); }); setTimeout(function () { process.exit(0); }, 1500).unref(); };
  process.on('SIGINT', stop);
  process.on('SIGTERM', stop);
}

if (require.main === module) startFromCli();

module.exports = { createAppServer, requestBoundary, resolveFrontend, EXTENSION_ID, VERSION, DEFAULT_PORT, PUBLIC_DIR, EXTENSION_DIR };
