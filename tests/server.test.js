'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const fsp = require('fs/promises');
const http = require('http');
const os = require('os');
const path = require('path');
const { createAppServer, EXTENSION_ID } = require('../server.js');

const REQUEST_TIMEOUT_MS = 4000;

function rawRequest(port, opts) {
  const o = opts || {};
  return new Promise(function (resolve, reject) {
    const headers = Object.assign({}, o.headers || {});
    let body = o.body;
    if (body != null && !Buffer.isBuffer(body) && typeof body !== 'string') body = JSON.stringify(body);
    if (body != null && headers['Content-Length'] == null && headers['content-length'] == null) {
      headers['Content-Length'] = Buffer.byteLength(body);
    }
    const req = http.request({
      host: '127.0.0.1', port: port, method: o.method || 'GET', path: o.path || '/', headers: headers
    }, function (res) {
      const chunks = [];
      res.on('data', function (c) { chunks.push(c); });
      res.on('end', function () {
        resolve({ status: res.statusCode, headers: res.headers, body: Buffer.concat(chunks).toString('utf8') });
      });
    });
    req.setTimeout(REQUEST_TIMEOUT_MS, function () { req.destroy(new Error('request timed out after ' + REQUEST_TIMEOUT_MS + 'ms')); });
    req.on('error', reject);
    if (body != null) req.write(body);
    req.end();
  });
}

async function startServer(options) {
  const server = createAppServer(options);
  await new Promise(function (resolve, reject) {
    server.once('error', reject);
    server.listen(0, '127.0.0.1', resolve);
  });
  const port = server.address().port;
  return {
    port: port,
    close: function () {
      return new Promise(function (resolve) {
        if (typeof server.closeAllConnections === 'function') server.closeAllConnections();
        server.close(function () { resolve(); });
      });
    }
  };
}

function jsonHeaders(extra) {
  return Object.assign({ 'Content-Type': 'application/json' }, extra || {});
}

async function makeWebDir() {
  const dir = await fsp.mkdtemp(path.join(os.tmpdir(), 'jobpilot-web-'));
  await fsp.mkdir(path.join(dir, 'assets'), { recursive: true });
  await fsp.writeFile(path.join(dir, 'index.html'), '<!doctype html><html><body><div id="root"></div><script type="module" src="/assets/app-abc123.js"></script></body></html>', 'utf8');
  await fsp.writeFile(path.join(dir, 'assets', 'app-abc123.js'), 'console.log("synthetic clone bundle");', 'utf8');
  await fsp.writeFile(path.join(dir, 'favicon.ico'), Buffer.from([0, 1, 2, 3]));
  return dir;
}

function makeJobsStub(overrides) {
  const o = overrides || {};
  const calls = { search: [], extract: [] };
  return {
    calls: calls,
    async search(params) {
      calls.search.push(params);
      if (o.searchResult) return o.searchResult;
      return {
        ok: true, query: params.q, location: params.location || '', limit: 10,
        results: [
          { id: 'a', title: 'Backend Engineer', company: 'Synthetic Above', location: 'Bangalore', description: 'Build APIs', salary: 'INR 18-24 LPA' },
          { id: 'b', title: 'Backend Engineer', company: 'Synthetic At Floor', location: 'Bangalore', description: 'Build APIs', salary: 'INR 15 LPA' },
          { id: 'c', title: 'Backend Engineer', company: 'Synthetic Below', location: 'Bangalore', description: 'Build APIs', salary: 'INR 11 LPA' },
          { id: 'd', title: 'Backend Engineer', company: 'Synthetic Straddle', location: 'Bengaluru', description: 'Build APIs', salary: 'INR 10-20 LPA' },
          { id: 'e', title: 'Backend Engineer', company: 'Synthetic Unknown', location: 'Bangalore', description: 'Build APIs', salary: '' },
          { id: 'f', title: 'Data Engineer', company: 'Outside Bangalore', location: 'Pune', description: 'Big data', salary: '22 LPA' }
        ],
        sources: [{ id: 'remotive', label: 'Remotive', ok: true, count: 5 }],
        networkReceipt: { sent: { q: params.q, location: params.location || null, sources: ['remotive'] }, note: 'Search terms only.' }
      };
    },
    async extractJobFromUrl(url) {
      calls.extract.push(url);
      if (o.extractResult) return o.extractResult;
      return {
        ok: true,
        job: { id: 'manual:1', title: 'Platform Engineer', company: 'Synthetic', location: 'Bangalore', description: 'Python APIs', salary: 'INR 20 LPA', url: url, applicationUrl: url, source: 'manual' },
        extraction: { method: 'jsonld', warnings: [] }
      };
    }
  };
}

const silentCompile = async function (input) {
  return {
    ok: true, engine: 'html', engineLabel: 'Synthetic engine', pages: 1, pageCountKnown: true, onePage: true,
    downloadAllowed: true, warnings: [], meta: { paper: input.paper }, pdfBase64: Buffer.from('%PDF-1.4 synthetic').toString('base64'),
    bytes: 21, compileMs: 1
  };
};

test('serves the clone SPA shell, hashed assets, SPA fallback, and strict security headers', { timeout: 15000 }, async () => {
  const dir = await makeWebDir();
  const srv = await startServer({ webDir: dir, jobsService: makeJobsStub(), compileResume: silentCompile, getEngineStatus: () => ({ browser: { name: 'Synthetic', available: true }, latex: { name: null, available: false }, autoEngine: 'html' }) });
  try {
    const index = await rawRequest(srv.port, { path: '/' });
    assert.equal(index.status, 200);
    assert.match(index.body, /<div id="root">/);
    assert.match(index.headers['content-type'], /text\/html/);
    assert.equal(index.headers['x-content-type-options'], 'nosniff');
    assert.equal(index.headers['referrer-policy'], 'no-referrer');
    assert.equal(index.headers['x-frame-options'], 'DENY');
    assert.equal(index.headers['cross-origin-resource-policy'], 'same-origin');
    assert.equal(index.headers['cross-origin-opener-policy'], 'same-origin');
    assert.match(index.headers['permissions-policy'], /camera=\(\)/);
    assert.equal(index.headers['cache-control'], 'no-store');
    assert.match(index.headers['content-security-policy'], /default-src 'self'/);
    assert.match(index.headers['content-security-policy'], /script-src 'self'/);
    assert.match(index.headers['content-security-policy'], /connect-src 'self'/);
    assert.match(index.headers['content-security-policy'], /frame-ancestors 'none'/);
    assert.equal(index.headers['access-control-allow-origin'], undefined);

    const asset = await rawRequest(srv.port, { path: '/assets/app-abc123.js' });
    assert.equal(asset.status, 200);
    assert.match(asset.headers['content-type'], /text\/javascript/);
    assert.match(asset.headers['cache-control'], /immutable/);
    assert.equal(asset.headers['content-security-policy'], undefined, 'CSP is only needed on HTML documents');

    const head = await rawRequest(srv.port, { method: 'HEAD', path: '/assets/app-abc123.js' });
    assert.equal(head.status, 200);
    assert.equal(head.body, '');

    const deepLink = await rawRequest(srv.port, { path: '/applications/sample-role-1' });
    assert.equal(deepLink.status, 200);
    assert.match(deepLink.body, /<div id="root">/);

    const missingAsset = await rawRequest(srv.port, { path: '/assets/missing-xyz.js' });
    assert.equal(missingAsset.status, 404);
    assert.equal((await rawRequest(srv.port, { path: '/app.js' })).status, 404, 'legacy prototype app.js is not served');

    const post = await rawRequest(srv.port, { method: 'POST', path: '/' });
    assert.equal(post.status, 405);
    assert.equal(post.headers['access-control-allow-origin'], undefined);

    const status = await rawRequest(srv.port, { path: '/api/status' });
    const info = JSON.parse(status.body);
    assert.equal(info.ok, true);
    assert.equal(info.frontend.built, true);
    assert.equal(info.frontend.mode, 'clone-static-same-origin');
    assert.equal(info.extension.id, EXTENSION_ID);
    assert.equal(info.payRule.thresholdInr, 1500000);
    assert.equal(info.payRule.comparison, 'strictly above');
    assert.equal(info.limits.maxBodyBytes, 300 * 1024);
    assert.equal(info.pdf.autoEngine, 'html');
    assert.match(info.privacy.searchPayload, /never profile fields/i);
  } finally {
    await srv.close();
    await fsp.rm(dir, { recursive: true, force: true });
  }
});

test('missing frontend build returns an honest 503 page while the API keeps working', { timeout: 15000 }, async () => {
  const missingDir = path.join(os.tmpdir(), 'jobpilot-no-build-' + process.pid + '-' + Date.now());
  const srv = await startServer({ webDir: missingDir, jobsService: makeJobsStub(), compileResume: silentCompile, getEngineStatus: () => ({ browser: { available: true }, latex: { available: false }, autoEngine: 'html' }) });
  try {
    const page = await rawRequest(srv.port, { path: '/' });
    assert.equal(page.status, 503);
    assert.match(page.headers['content-type'], /text\/html/);
    assert.match(page.body, /frontend has not been built/i);
    assert.match(page.body, /README\.md/);
    assert.ok(!page.body.includes('/app.js'), 'must not point at the abandoned prototype script');
    const status = await rawRequest(srv.port, { path: '/api/status' });
    assert.equal(status.status, 200);
    assert.equal(JSON.parse(status.body).frontend.built, false);
  } finally {
    await srv.close();
  }
});

test('origins, host headers, and cross-site fetch metadata are rejected without CORS headers', { timeout: 15000 }, async () => {
  const dir = await makeWebDir();
  const srv = await startServer({ webDir: dir, jobsService: makeJobsStub(), compileResume: silentCompile });
  const host = '127.0.0.1:' + srv.port;
  try {
    const badHost = await rawRequest(srv.port, { path: '/api/status', headers: { Host: 'evil.example.test' } });
    assert.equal(badHost.status, 403);
    assert.equal(JSON.parse(badHost.body).error.code, 'FORBIDDEN_ORIGIN');
    assert.equal(badHost.headers['access-control-allow-origin'], undefined);

    const rebinding = await rawRequest(srv.port, { path: '/', headers: { Host: 'evil.example.test:' + srv.port } });
    assert.equal(rebinding.status, 403);
    assert.ok(!rebinding.body.includes('<div id="root">'));

    for (const origin of ['http://evil.example.test', 'http://127.0.0.1:' + (srv.port + 1), 'null', 'https://127.0.0.1:' + srv.port]) {
      const res = await rawRequest(srv.port, { method: 'POST', path: '/api/jobs/search', headers: jsonHeaders({ Origin: origin }), body: { q: 'python', sources: ['remotive'] } });
      assert.equal(res.status, 403, 'origin ' + origin);
      assert.equal(res.headers['access-control-allow-origin'], undefined);
    }

    const crossSite = await rawRequest(srv.port, { method: 'POST', path: '/api/jobs/search', headers: jsonHeaders({ 'Sec-Fetch-Site': 'cross-site' }), body: { q: 'python', sources: ['remotive'] } });
    assert.equal(crossSite.status, 403);

    const sameSiteGet = await rawRequest(srv.port, { path: '/api/status', headers: { 'Sec-Fetch-Site': 'same-site' } });
    assert.equal(sameSiteGet.status, 403);

    const allowed = await rawRequest(srv.port, { method: 'POST', path: '/api/jobs/search', headers: jsonHeaders({ Origin: 'http://' + host, 'Sec-Fetch-Site': 'same-origin' }), body: { q: 'python', sources: ['remotive'] } });
    assert.equal(allowed.status, 200, allowed.body);
    assert.equal(allowed.headers['access-control-allow-origin'], undefined);

    const noOrigin = await rawRequest(srv.port, { path: '/api/status' });
    assert.equal(noOrigin.status, 200);

    const localhostHost = await rawRequest(srv.port, { path: '/api/status', headers: { Host: 'localhost:' + srv.port, Origin: 'http://localhost:' + srv.port } });
    assert.equal(localhostHost.status, 200);

    const preflight = await rawRequest(srv.port, { method: 'OPTIONS', path: '/api/jobs/search', headers: { Origin: 'http://' + host, 'Access-Control-Request-Method': 'POST' } });
    assert.equal(preflight.status, 405);
    assert.equal(preflight.headers['access-control-allow-origin'], undefined);
    assert.equal(preflight.headers['access-control-allow-methods'], undefined);
  } finally {
    await srv.close();
    await fsp.rm(dir, { recursive: true, force: true });
  }
});

test('static path traversal and encoded traversal never escape the web root', { timeout: 15000 }, async () => {
  const dir = await makeWebDir();
  const srv = await startServer({ webDir: dir, jobsService: makeJobsStub(), compileResume: silentCompile });
  try {
    const probes = [
      '/%2e%2e/%2e%2e/package.json', '/%2e%2e%2f%2e%2e%2fserver.js', '/..%5c..%5cserver.js',
      '/%5c..%5cserver.js', '/assets/%2e%2e/%2e%2e/server.js', '/%00index.html', '/assets/..%2f..%2fjobpilot-mock.ts'
    ];
    for (const probe of probes) {
      const res = await rawRequest(srv.port, { path: probe });
      assert.ok([400, 404].indexOf(res.status) !== -1, probe + ' returned ' + res.status);
      assert.ok(!res.body.includes('createAppServer'), probe + ' leaked server source');
      assert.ok(!res.body.includes('"dependencies"'), probe + ' leaked package.json');
    }
  } finally {
    await srv.close();
    await fsp.rm(dir, { recursive: true, force: true });
  }
});

test('JSON API validates method, content type, body shape, size, and compile inputs', { timeout: 15000 }, async () => {
  const dir = await makeWebDir();
  const srv = await startServer({ webDir: dir, jobsService: makeJobsStub(), compileResume: silentCompile });
  try {
    const getSearch = await rawRequest(srv.port, { path: '/api/jobs/search' });
    assert.equal(getSearch.status, 405);

    const plain = await rawRequest(srv.port, { method: 'POST', path: '/api/jobs/search', headers: { 'Content-Type': 'text/plain' }, body: '{"q":"python"}' });
    assert.equal(plain.status, 415);
    assert.equal(JSON.parse(plain.body).error.code, 'UNSUPPORTED_MEDIA_TYPE');

    const badJson = await rawRequest(srv.port, { method: 'POST', path: '/api/jobs/search', headers: jsonHeaders(), body: '{"q":' });
    assert.equal(badJson.status, 400);
    assert.equal(JSON.parse(badJson.body).error.code, 'INVALID_JSON');

    const arrayBody = await rawRequest(srv.port, { method: 'POST', path: '/api/jobs/search', headers: jsonHeaders(), body: '[1,2]' });
    assert.equal(arrayBody.status, 400);

    const oversized = await rawRequest(srv.port, { method: 'POST', path: '/api/jobs/search', headers: jsonHeaders(), body: JSON.stringify({ q: 'x'.repeat(300 * 1024 + 10) }) });
    assert.equal(oversized.status, 413);

    const unknown = await rawRequest(srv.port, { method: 'POST', path: '/api/nope', headers: jsonHeaders(), body: {} });
    assert.equal(unknown.status, 404);
    assert.equal(JSON.parse(unknown.body).error.code, 'NOT_FOUND');

    const statusPost = await rawRequest(srv.port, { method: 'POST', path: '/api/status', headers: jsonHeaders(), body: {} });
    assert.equal(statusPost.status, 405);

    const noSource = await rawRequest(srv.port, { method: 'POST', path: '/api/resume/compile', headers: jsonHeaders(), body: {} });
    assert.equal(noSource.status, 400);
    assert.equal(JSON.parse(noSource.body).error.code, 'INVALID_SOURCE');
    const badPaper = await rawRequest(srv.port, { method: 'POST', path: '/api/resume/compile', headers: jsonHeaders(), body: { source: 'x', paper: 'a3' } });
    assert.equal(badPaper.status, 400);
    assert.equal(JSON.parse(badPaper.body).error.code, 'INVALID_PAPER');
    const badEngine = await rawRequest(srv.port, { method: 'POST', path: '/api/resume/compile', headers: jsonHeaders(), body: { source: 'x', engine: 'shell' } });
    assert.equal(badEngine.status, 400);

    const captured = [];
    const srv2 = await startServer({
      webDir: dir, jobsService: makeJobsStub(),
      compileResume: async function (input) { captured.push(input); return { ok: false, engine: 'html', error: { code: 'NO_BROWSER', message: 'Synthetic failure' } }; }
    });
    try {
      const fail = await rawRequest(srv2.port, { method: 'POST', path: '/api/resume/compile', headers: jsonHeaders(), body: { source: '\\section*{X}', paper: 'a4', engine: 'html', title: 't'.repeat(500) } });
      assert.equal(fail.status, 422);
      assert.equal(JSON.parse(fail.body).error.code, 'NO_BROWSER');
      assert.equal(captured.length, 1);
      assert.equal(captured[0].paper, 'a4');
      assert.equal(captured[0].engine, 'html');
      assert.equal(captured[0].title.length, 180);
      assert.ok(!('extra' in captured[0]), 'unknown request fields are not forwarded to the compiler');
    } finally {
      await srv2.close();
    }
  } finally {
    await srv.close();
    await fsp.rm(dir, { recursive: true, force: true });
  }
});

test('job search forwards only search fields, applies the strict pay rule, and returns excluded roles separately', { timeout: 15000 }, async () => {
  const dir = await makeWebDir();
  const stub = makeJobsStub();
  const srv = await startServer({ webDir: dir, jobsService: stub, compileResume: silentCompile });
  try {
    const res = await rawRequest(srv.port, {
      method: 'POST', path: '/api/jobs/search', headers: jsonHeaders(),
      body: { q: 'python backend', location: 'Bangalore', sources: ['remotive'], limit: 8, profile: { email: 'should-not-forward@example.test' }, resume: 'SECRET' }
    });
    assert.equal(res.status, 200, res.body);
    const data = JSON.parse(res.body);
    assert.equal(data.ok, true);
    assert.equal(stub.calls.search.length, 1);
    assert.deepEqual(Object.keys(stub.calls.search[0]).toSorted(), ['limit', 'location', 'q', 'sources']);
    assert.equal(JSON.stringify(stub.calls.search[0]).includes('should-not-forward'), false);

    assert.deepEqual(data.results.map((j) => j.id), ['a', 'd', 'e']);
    assert.deepEqual(data.excludedByPay.map((j) => j.id), ['b', 'c']);
    const byId = new Map(data.results.concat(data.excludedByPay).map((j) => [j.id, j]));
    assert.equal(byId.get('a').pay.status, 'eligible');
    assert.equal(byId.get('a').pay.canProceed, true);
    assert.equal(byId.get('d').pay.status, 'uncertain');
    assert.equal(byId.get('d').pay.canProceed, false);
    assert.match(byId.get('d').pay.summary, /straddles the threshold/i);
    assert.equal(byId.get('e').pay.status, 'unknown');
    assert.equal(byId.get('e').pay.canProceed, false);
    assert.equal(byId.get('b').pay.status, 'ineligible');
    assert.equal(byId.get('b').pay.excludedByRule, true);
    assert.equal(byId.get('c').pay.status, 'ineligible');
    assert.equal(data.payRule.thresholdLpa, 15);
    assert.equal(data.payRule.fxReferenceDate, '2026-12-27');
  } finally {
    await srv.close();
    await fsp.rm(dir, { recursive: true, force: true });
  }
});

test('job search and extraction surface upstream errors without inventing results', { timeout: 15000 }, async () => {
  const dir = await makeWebDir();
  const searchFail = makeJobsStub({ searchResult: { ok: false, error: { code: 'INVALID_QUERY', message: 'Enter at least two characters.' } } });
  const srv = await startServer({ webDir: dir, jobsService: searchFail, compileResume: silentCompile });
  try {
    const bad = await rawRequest(srv.port, { method: 'POST', path: '/api/jobs/search', headers: jsonHeaders(), body: { q: 'x', sources: ['remotive'] } });
    assert.equal(bad.status, 400);
    assert.equal(JSON.parse(bad.body).error.code, 'INVALID_QUERY');
    assert.equal(JSON.parse(bad.body).results, undefined);

    const missingUrl = await rawRequest(srv.port, { method: 'POST', path: '/api/job/extract', headers: jsonHeaders(), body: {} });
    assert.equal(missingUrl.status, 400);
    assert.equal(JSON.parse(missingUrl.body).error.code, 'INVALID_URL');
    const hugeUrl = await rawRequest(srv.port, { method: 'POST', path: '/api/job/extract', headers: jsonHeaders(), body: { url: 'https://example.test/' + 'a'.repeat(2100) } });
    assert.equal(hugeUrl.status, 400);
    assert.equal(hugeUrl.status, 400);

    const stub = makeJobsStub();
    const srv2 = await startServer({ webDir: dir, jobsService: stub, compileResume: silentCompile });
    try {
      const ok = await rawRequest(srv2.port, { method: 'POST', path: '/api/job/extract', headers: jsonHeaders(), body: { url: 'https://jobs.example.test/role/1' } });
      assert.equal(ok.status, 200, ok.body);
      const data = JSON.parse(ok.body);
      assert.equal(data.ok, true);
      assert.equal(data.job.pay.status, 'eligible');
      assert.equal(data.job.pay.canProceed, true);
      assert.equal(data.payRule.thresholdInr, 1500000);
      assert.equal(data.extraction.method, 'jsonld');

      for (const patch of [{location:'London'}, {location:'Bangalore / Pune'}, {location:'Not specified'}, {remote:true}]) {
        stub.extractJobFromUrl = async () => ({ok:true, job:{...data.job,...patch}});
        const response = await rawRequest(srv2.port, { method: 'POST', path: '/api/job/extract', headers: jsonHeaders(),
          body: { url: 'https://jobs.example.test/role/2' } });
        assert.equal(response.status,422);
        assert.equal(JSON.parse(response.body).error.code,'BANGALORE_ONLY');
      }

      stub.extractJobFromUrl = async function () { return { ok: false, error: { code: 'PRIVATE_ADDRESS', message: 'Private addresses are blocked.' } }; };
      const blocked = await rawRequest(srv2.port, { method: 'POST', path: '/api/job/extract', headers: jsonHeaders(), body: { url: 'http://127.0.0.1/secret' } });
      assert.equal(blocked.status, 403);
      assert.equal(JSON.parse(blocked.body).error.code, 'PRIVATE_ADDRESS');

      stub.extractJobFromUrl = async function () { return { ok: false, error: { code: 'FETCH_FAILED', message: 'Could not fetch.' } }; };
      const failed = await rawRequest(srv2.port, { method: 'POST', path: '/api/job/extract', headers: jsonHeaders(), body: { url: 'https://jobs.example.test/role/2' } });
      assert.equal(failed.status, 422);

      stub.extractJobFromUrl = async function () { throw new Error('synthetic crash with internal detail'); };
      const crashed = await rawRequest(srv2.port, { method: 'POST', path: '/api/job/extract', headers: jsonHeaders(), body: { url: 'https://jobs.example.test/role/3' } });
      assert.equal(crashed.status, 500);
      assert.equal(JSON.parse(crashed.body).error.code, 'EXTRACT_FAILED');
      assert.ok(!crashed.body.includes('internal detail'), 'internal exception text must not leak');
    } finally {
      await srv2.close();
    }
  } finally {
    await srv.close();
    await fsp.rm(dir, { recursive: true, force: true });
  }
});

test('compile error paths return stable errors and thrown compiler exceptions do not leak details', { timeout: 15000 }, async () => {
  const dir = await makeWebDir();
  const srv = await startServer({
    webDir: dir, jobsService: makeJobsStub(),
    compileResume: async function () { throw new Error('secret stack detail /home/user/.config'); }
  });
  try {
    const res = await rawRequest(srv.port, { method: 'POST', path: '/api/resume/compile', headers: jsonHeaders(), body: { source: '\\section*{X}' } });
    assert.equal(res.status, 500);
    const body = JSON.parse(res.body);
    assert.equal(body.error.code, 'COMPILE_FAILED');
    assert.ok(!res.body.includes('secret stack detail'));
    assert.equal(res.headers['referrer-policy'], 'no-referrer');
    assert.equal(res.headers['cache-control'], 'no-store');
  } finally {
    await srv.close();
    await fsp.rm(dir, { recursive: true, force: true });
  }
});

test('frontend resolver honours JOBPILOT_WEB_DIR and detects missing shell files', { timeout: 15000 }, async () => {
  const dir = await makeWebDir();
  const prev = process.env.JOBPILOT_WEB_DIR;
  try {
    process.env.JOBPILOT_WEB_DIR = dir;
    delete require.cache[require.resolve('../server.js')];
    const fresh = require('../server.js');
    const resolved = fresh.resolveFrontend();
    assert.equal(resolved.webDir, path.resolve(dir));
    assert.equal(resolved.shellPath, path.join(path.resolve(dir), 'index.html'));

    const empty = await fsp.mkdtemp(path.join(os.tmpdir(), 'jobpilot-empty-web-'));
    try {
      const none = fresh.resolveFrontend(empty);
      assert.equal(none.shellPath, null);
      await fsp.writeFile(path.join(empty, '_shell.html'), '<!doctype html><title>shell</title>', 'utf8');
      assert.equal(fresh.resolveFrontend(empty).shellPath, path.join(empty, '_shell.html'));
    } finally {
      await fsp.rm(empty, { recursive: true, force: true });
    }
  } finally {
    if (prev == null) delete process.env.JOBPILOT_WEB_DIR; else process.env.JOBPILOT_WEB_DIR = prev;
    await fsp.rm(dir, { recursive: true, force: true });
  }
});
