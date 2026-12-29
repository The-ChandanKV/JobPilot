'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const http = require('http');
const path = require('path');
const Jobs = require('../lib/jobs.js');

const PUBLIC_LOOKUP = async function () { return [{ address: '93.184.216.34', family: 4 }]; };
const DDG_FIXTURE = path.join(__dirname, 'fixtures', 'synthetic-search.html');

function jsonResponse(data, status) {
  return new Response(JSON.stringify(data), { status: status || 200, headers: { 'content-type': 'application/json' } });
}
function htmlResponse(html, status, extraHeaders) {
  return new Response(html, { status: status || 200, headers: Object.assign({ 'content-type': 'text/html; charset=utf-8' }, extraHeaders || {}) });
}
function redirectResponse(location) {
  return new Response('', { status: 302, headers: { location: location } });
}

const LONG_DESC = 'Build and operate reliable Python services and data pipelines with the platform team in a remote-first company.';

function jsonLdHtml(overrides) {
  const posting = Object.assign({
    '@context': 'https://schema.org', '@type': 'JobPosting',
    title: 'Senior Python Engineer',
    description: '<p>' + LONG_DESC + '</p><ul><li>Python, SQL, Docker</li></ul>',
    datePosted: '2026-01-10',
    hiringOrganization: { '@type': 'Organization', name: 'Synthetic Hiring Co' },
    jobLocation: { '@type': 'Place', address: { addressLocality: 'Pune', addressRegion: 'MH', addressCountry: 'IN' } },
    baseSalary: { '@type': 'MonetaryAmount', currency: 'INR', value: { '@type': 'QuantitativeValue', minValue: 1800000, maxValue: 2400000, unitText: 'YEAR' } }
  }, overrides || {});
  return '<!doctype html><html><head><title>Careers</title><script type="application/ld+json">' + JSON.stringify(posting) + '</script></head><body><h1>Careers</h1></body></html>';
}

/* --------------------------------- Utilities ------------------------------ */

test('stripHtml and decodeHtml remove scripts/styles and decode entities', () => {
  const html = '<style>.x{color:red}</style><script>alert("x")</script><p>Hello &amp; welcome &mdash; caf&eacute; &#8377;15</p><!-- hidden --><ul><li>One</li><li>Two</li></ul>';
  const text = Jobs.stripHtml(html);
  assert.ok(!text.includes('alert'));
  assert.ok(!text.includes('color:red'));
  assert.ok(!text.includes('hidden'));
  assert.match(text, /Hello & welcome — café ₹15/);
  assert.match(text, /- One/);
  assert.match(text, /- Two/);
  assert.equal(Jobs.decodeHtml('&lt;b&gt;x&lt;/b&gt;'), '<b>x</b>');
});

test('safeHttpUrl accepts only http(s) URLs without credentials and strips fragments', () => {
  assert.equal(Jobs.safeHttpUrl('https://example.test/a?b=1#frag'), 'https://example.test/a?b=1');
  assert.equal(Jobs.safeHttpUrl('/job/1', 'https://example.test/careers/'), 'https://example.test/job/1');
  assert.equal(Jobs.safeHttpUrl('javascript:alert(1)'), '');
  assert.equal(Jobs.safeHttpUrl('data:text/html,<h1>x</h1>'), '');
  assert.equal(Jobs.safeHttpUrl('https://user:pass@example.test/'), '');
  assert.equal(Jobs.safeHttpUrl(''), '');
});

/* ------------------------------- Normalizers ------------------------------ */

test('parseRemotive normalizes jobs, drops unsafe URLs, and honours the limit', () => {
  const payload = {
    jobs: [
      { id: 1, url: 'https://remotive.test/jobs/1', title: 'Backend Engineer', company_name: 'Synthetic One', candidate_required_location: 'Remote', description: '<p>Python &amp; SQL</p>', tags: ['Python', 'SQL'], publication_date: '2026-01-02T10:00:00Z', job_type: 'full_time', salary: 'INR 18-24 LPA' },
      { id: 2, url: 'javascript:alert(1)', title: 'Bad', company_name: 'Bad Co', description: 'x' },
      { id: 3, url: 'https://remotive.test/jobs/3', title: 'Data Engineer', company_name: 'Synthetic Two', candidate_required_location: 'Worldwide', description: 'dbt', tags: [], publication_date: '2026-01-03' }
    ]
  };
  const jobs = Jobs.parseRemotive(payload, 5);
  assert.equal(jobs.length, 2);
  assert.equal(jobs[0].id, 'remotive:1');
  assert.equal(jobs[0].source, 'remotive');
  assert.equal(jobs[0].sourceLabel, 'Remotive');
  assert.equal(jobs[0].remote, true);
  assert.equal(jobs[0].description, 'Python & SQL');
  assert.deepEqual(Array.from(jobs[0].tags), ['Python', 'SQL']);
  assert.equal(jobs[0].salary, 'INR 18-24 LPA');
  assert.equal(jobs[0].publishedAt, '2026-01-02T10:00:00.000Z');
  assert.equal(jobs[0].applicationUrl, 'https://remotive.test/jobs/1');
  assert.equal(Jobs.parseRemotive(payload, 1).length, 1);
  assert.deepEqual(Jobs.parseRemotive({}, 5), []);
  assert.deepEqual(Jobs.parseRemotive(null, 5), []);
});

test('parseArbeitnow filters locally by every query term across fields', () => {
  const payload = {
    data: [
      { slug: 'py-remote', url: 'https://arbeitnow.test/jobs/py-remote', title: 'Python Platform Engineer', company_name: 'Synthetic GmbH', location: 'Berlin', remote: true, description: '<p>FastAPI and PostgreSQL</p>', tags: ['Python', 'FastAPI'], job_types: ['full_time'], created_at: 1767225600 },
      { slug: 'frontend', url: 'https://arbeitnow.test/jobs/frontend', title: 'Frontend Developer', company_name: 'Other Co', location: 'Munich', remote: false, description: '<p>React</p>', tags: ['React'], job_types: ['full_time'], created_at: 1767225600 },
      { slug: 'bad-url', url: 'ftp://arbeitnow.test/x', title: 'Python Engineer', company_name: 'Bad URL Co', description: 'Python' }
    ]
  };
  const matched = Jobs.parseArbeitnow(payload, 'python fastapi', 10);
  assert.equal(matched.length, 1);
  assert.equal(matched[0].id, 'arbeitnow:py-remote');
  assert.equal(matched[0].remote, true);
  assert.equal(matched[0].employmentType, 'full_time');
  assert.equal(matched[0].description, 'FastAPI and PostgreSQL');
  assert.equal(Jobs.parseArbeitnow(payload, '', 10).length, 2);
  assert.equal(Jobs.parseArbeitnow(payload, 'python', 1).length, 1);
});

test('parseJobicy builds salary strings from min/max/currency and drops incomplete entries', () => {
  const payload = {
    jobs: [
      { id: 10, url: 'https://jobicy.test/jobs/10', jobTitle: 'Data Engineer', companyName: 'Synthetic Labs', jobGeo: 'Remote', jobDescription: '<p>Airflow and dbt</p>', jobTags: ['Python'], jobType: 'full-time', pubDate: '2026-01-05 08:00:00', salaryCurrency: 'USD', salaryMin: 80000, salaryMax: 100000 },
      { id: 11, url: 'https://jobicy.test/jobs/11', jobTitle: 'No Salary Role', companyName: 'Synthetic Labs', jobGeo: 'Anywhere', jobExcerpt: 'Short text', jobType: 'full-time', pubDate: '2026-01-06' },
      { id: 12, url: '/relative-not-allowed-without-base', jobTitle: 'Bad' }
    ]
  };
  const jobs = Jobs.parseJobicy(payload, 5);
  assert.equal(jobs.length, 2);
  assert.equal(jobs[0].salary, 'USD 80000 100000');
  assert.equal(jobs[0].source, 'jobicy');
  assert.equal(jobs[0].remote, true);
  assert.equal(jobs[0].employmentType, 'full-time');
  assert.equal(jobs[1].salary, '');
  assert.equal(jobs[1].description, 'Short text');
});

test('parseDuckDuckGoLite parses the saved fixture, decodes redirects, and skips unsafe links', () => {
  const html = fs.readFileSync(DDG_FIXTURE, 'utf8');
  const results = Jobs.parseDuckDuckGoLite(html, 'python backend engineer jobs', 5);
  assert.equal(results.length, 5);
  for (const r of results) {
    assert.equal(r.source, 'web');
    assert.equal(r.resultKind, 'web');
    assert.match(r.url, /^https?:\/\//);
    assert.ok(r.title.length > 3);
    assert.ok(!/duckduckgo\.com\/l\//.test(r.url), 'redirect wrapper must be unwrapped: ' + r.url);
    assert.equal(r.query, 'python backend engineer jobs');
  }
  assert.ok(results.some((r) => /synthetic-board\.test$/.test(r.company.replace(/^From /, '')) || /synthetic-board\.test/.test(r.url)));
  const snippet = results.find((r) => r.url.includes('synthetic-board.test'));
  assert.ok(snippet.description.length > 20);

  const custom = '<a class="result-link" href="javascript:alert(1)">Bad</a>' +
    '<a class="result-link" href="//duckduckgo.com/l/?uddg=http%3A%2F%2Fexample.test%2Fjob">Encoded</a>' +
    '<a class="result-link" href="https://duckduckgo.com/l/?uddg=https%3A%2F%2Fexample.test%2Fjobs%2F1">DDG</a>' +
    '<a class="result-link" href="https://example.test/jobs/1">Duplicate</a>' +
    '<a class="result-link" href="mailto:jobs@example.test">Mail</a>';
  const parsed = Jobs.parseDuckDuckGoLite(custom, 'q', 10);
  assert.deepEqual(parsed.map((j) => j.url), ['http://example.test/job', 'https://example.test/jobs/1']);
});

/* ------------------------- Manual URL extraction safety -------------------- */

test('isPrivateIp blocks loopback/private/link-local/reserved IPv4 and IPv6 targets', () => {
  const privateIps = [
    '127.0.0.1', '10.0.0.1', '172.16.0.1', '172.31.255.255', '192.168.1.1', '169.254.169.254', '100.64.0.1', '100.127.255.255',
    '0.0.0.0', '255.255.255.255', '224.0.0.1', '198.18.0.1', '192.0.2.1', '203.0.113.5',
    '::1', '::', '::ffff:127.0.0.1', '::ffff:7f00:1', '::127.0.0.1', 'fc00::1', 'fd12::1', 'fe80::1', 'fec0::1', 'ff02::1',
    '2001:db8::1', '64:ff9b::7f00:1', '64:ff9b:1::1', '2002:7f00:1::', '2001:0::1', '2001:2::1', '100::1'
  ];
  for (const ip of privateIps) assert.equal(Jobs.isPrivateIp(ip), true, ip + ' should be private/blocked');
  const publicIps = ['8.8.8.8', '1.1.1.1', '172.32.0.1', '100.128.0.1', '93.184.216.34', '2606:4700:4700::1111', '2001:4860:4860::8888', '64:ff9b::808:808', '2002:0808:0808::', '::ffff:8.8.8.8'];
  for (const ip of publicIps) assert.equal(Jobs.isPrivateIp(ip), false, ip + ' should be public');
  assert.equal(Jobs.isPrivateIp('not-an-ip'), true);
});

test('assertPublicHttpUrl rejects internal targets, credentials, and non-http schemes', async () => {
  const blocked = [
    ['http://127.0.0.1/admin', 'PRIVATE_ADDRESS'],
    ['http://localhost:8765/', 'PRIVATE_ADDRESS'],
    ['http://localhost./', 'PRIVATE_ADDRESS'],
    ['http://sub.localhost/', 'PRIVATE_ADDRESS'],
    ['http://2130706433/', 'PRIVATE_ADDRESS'],
    ['http://0x7f000001/', 'PRIVATE_ADDRESS'],
    ['http://127.1/', 'PRIVATE_ADDRESS'],
    ['http://[::ffff:127.0.0.1]/', 'PRIVATE_ADDRESS'],
    ['http://[::1]/', 'PRIVATE_ADDRESS'],
    ['http://169.254.169.254/latest/meta-data/', 'PRIVATE_ADDRESS'],
    ['http://10.1.2.3/', 'PRIVATE_ADDRESS'],
    ['http://192.168.0.1/', 'PRIVATE_ADDRESS'],
    ['http://metadata.google.internal/computeMetadata/v1/', 'PRIVATE_ADDRESS'],
    ['http://printer.local/', 'PRIVATE_ADDRESS'],
    ['http://service.internal/', 'PRIVATE_ADDRESS'],
    ['https://user:secret@example.test/', 'INVALID_URL'],
    ['ftp://example.test/job', 'INVALID_URL'],
    ['javascript:alert(1)', 'INVALID_URL'],
    ['', 'INVALID_URL']
  ];
  for (const [url, code] of blocked) {
    await assert.rejects(Jobs.assertPublicHttpUrl(url, PUBLIC_LOOKUP), (err) => err.code === code, url);
  }
  const ok = await Jobs.assertPublicHttpUrl('https://jobs.example.test/apply?x=1', PUBLIC_LOOKUP);
  assert.equal(ok.href, 'https://jobs.example.test/apply?x=1');
});

test('assertPublicHttpUrl blocks hostnames that resolve to any private address', async () => {
  await assert.rejects(
    Jobs.assertPublicHttpUrl('https://rebind.example.test/', async () => [{ address: '93.184.216.34', family: 4 }, { address: '10.0.0.7', family: 4 }]),
    (err) => err.code === 'PRIVATE_ADDRESS'
  );
  await assert.rejects(
    Jobs.assertPublicHttpUrl('https://v6.example.test/', async () => [{ address: '::1', family: 6 }]),
    (err) => err.code === 'PRIVATE_ADDRESS'
  );
  await assert.rejects(
    Jobs.assertPublicHttpUrl('https://missing.example.test/', async () => { throw new Error('ENOTFOUND'); }),
    (err) => err.code === 'DNS_FAILED'
  );
  await assert.rejects(
    Jobs.assertPublicHttpUrl('https://empty.example.test/', async () => []),
    (err) => err.code === 'DNS_FAILED'
  );
});

/* --------------------------- Pinned network lookup ------------------------- */

test('createPinnedLookup re-checks DNS at connect time and refuses rebinding to private IPs', async () => {
  let calls = 0;
  const lookup = Jobs.createPinnedLookup(async () => {
    calls++;
    return calls === 1 ? [{ address: '93.184.216.34', family: 4 }] : [{ address: '127.0.0.1', family: 4 }];
  });
  const first = await new Promise((resolve, reject) => lookup('rebind.example.test', {}, (err, address, family) => err ? reject(err) : resolve({ address: address, family: family })));
  assert.deepEqual(first, { address: '93.184.216.34', family: 4 });
  await assert.rejects(new Promise((resolve, reject) => lookup('rebind.example.test', {}, (err, address) => err ? reject(err) : resolve(address))), (err) => err.code === 'PRIVATE_ADDRESS');
});

test('createPinnedLookup supports all:true, family selection, mixed answers, and empty answers', async () => {
  const lookup = Jobs.createPinnedLookup(async () => [
    { address: '2606:4700:4700::1111', family: 6 },
    { address: '93.184.216.34', family: 4 }
  ]);
  const all = await new Promise((resolve, reject) => lookup('example.test', { all: true }, (err, addresses) => err ? reject(err) : resolve(addresses)));
  assert.equal(all.length, 2);
  const v4 = await new Promise((resolve, reject) => lookup('example.test', { family: 4 }, (err, address, family) => err ? reject(err) : resolve({ address: address, family: family })));
  assert.deepEqual(v4, { address: '93.184.216.34', family: 4 });
  const v6 = await new Promise((resolve, reject) => lookup('example.test', { family: 6 }, (err, address, family) => err ? reject(err) : resolve({ address: address, family: family })));
  assert.deepEqual(v6, { address: '2606:4700:4700::1111', family: 6 });
  const v6Only = Jobs.createPinnedLookup(async () => [{ address: '93.184.216.34', family: 4 }]);
  await assert.rejects(new Promise((resolve, reject) => v6Only('v4only.test', { family: 6 }, (err) => err ? reject(err) : resolve())), (err) => err.code === 'DNS_FAILED');
  const mixed = Jobs.createPinnedLookup(async () => [{ address: '93.184.216.34', family: 4 }, { address: '127.0.0.1', family: 4 }]);
  await assert.rejects(new Promise((resolve, reject) => mixed('mixed.test', {}, (err) => err ? reject(err) : resolve())), (err) => err.code === 'PRIVATE_ADDRESS');
  const empty = Jobs.createPinnedLookup(async () => []);
  await assert.rejects(new Promise((resolve, reject) => empty('empty.test', {}, (err) => err ? reject(err) : resolve())), (err) => err.code === 'DNS_FAILED');
});

test('createPinnedFetch transport pins the host, preserves Host header, does not follow redirects, enforces limits, and honours abort', { timeout: 8000 }, async () => {
  const sockets = new Set();
  const server = http.createServer(function (req, res) {
    if (req.url === '/redirect') { res.writeHead(302, { location: '/elsewhere' }); return res.end(); }
    if (req.url === '/huge') {
      res.writeHead(200, { 'content-type': 'text/plain' });
      res.end('x'.repeat(5000));
      return;
    }
    if (req.url === '/slow') { res.writeHead(200); res.write('wait'); return; }
    res.writeHead(200, { 'Content-Type': 'text/html; charset=utf-8', 'X-Synthetic': 'yes' });
    res.end('<html><body>host=' + req.headers.host + ' path=' + req.url + '</body></html>');
  });
  server.on('connection', function (socket) { sockets.add(socket); socket.on('close', function () { sockets.delete(socket); }); });
  await new Promise(function (resolve, reject) { server.once('error', reject); server.listen(0, '127.0.0.1', resolve); });
  const port = server.address().port;
  const allowLocal = () => true;
  const localLookup = async () => [{ address: '127.0.0.1', family: 4 }];
  try {
    // Test seam: allow the loopback address so the local mock server can stand in for a public host.
    // The URL hostname is still resolved through the pinned lookup and the Host header is preserved.
    const transport = Jobs.createPinnedFetch({ lookupImpl: localLookup, isAllowedAddress: allowLocal, maxBytes: 1000 });
    const res = await transport('http://jobs.example.invalid:' + port + '/posting?x=1', { method: 'GET', headers: { 'User-Agent': 'JobPilotTest/1' } });
    assert.equal(res.status, 200);
    assert.equal(res.ok, true);
    assert.equal(res.headers.get('x-synthetic'), 'yes');
    assert.match(await res.text(), new RegExp('host=jobs\\.example\\.invalid:' + port + ' path=/posting\\?x=1'));

    const redirect = await transport('http://jobs.example.invalid:' + port + '/redirect');
    assert.equal(redirect.status, 302);
    assert.equal(redirect.headers.get('location'), '/elsewhere');

    await assert.rejects(transport('http://jobs.example.invalid:' + port + '/huge'), (err) => err.code === 'TOO_LARGE');

    const controller = new AbortController();
    const slow = transport('http://jobs.example.invalid:' + port + '/slow', { signal: controller.signal });
    const abortTimer = setTimeout(() => controller.abort(), 40);
    try {
      await assert.rejects(slow, (err) => err.name === 'AbortError' || err.code === 'ABORT_ERR');
    } finally {
      clearTimeout(abortTimer);
    }
    // The /slow handler never ends its response; dropping the aborted socket must not leave anything open.
    for (const socket of sockets) socket.destroy();

    // With the production policy, a private literal is refused before any socket is opened.
    const guarded = Jobs.createPinnedFetch();
    await assert.rejects(guarded('http://127.0.0.1:' + port + '/'), (err) => err.code === 'PRIVATE_ADDRESS');

    // Count only connections opened from here on, so the earlier allowed local requests do not interfere.
    let refusedConnections = 0;
    const onConnection = function () { refusedConnections++; };
    server.on('connection', onConnection);
    try {
      // The connect-time lookup (the one installed on the request) is what decides which address is dialled.
      // A hostname that resolves to loopback at connect time is refused before any socket is opened.
      const refused = Jobs.createPinnedFetch({ lookupImpl: async () => [{ address: '127.0.0.1', family: 4 }] });
      await assert.rejects(refused('http://private-answer.invalid:' + port + '/'), (err) => err.code === 'PRIVATE_ADDRESS');
      assert.equal(refusedConnections, 0, 'no connection may be opened to a refused address');

      // DNS rebinding: the pre-flight URL validation sees a public answer, then the connect-time
      // lookup (inside extractJobFromUrl's real pinned transport) answers loopback. The fetch must be
      // refused on that second lookup; it must never dial the public address (which would hang here,
      // because 93.184.216.34 is not routable from this test) nor the loopback one.
      const answers = [
        [{ address: '93.184.216.34', family: 4 }],
        [{ address: '127.0.0.1', family: 4 }]
      ];
      let lookups = 0;
      const rebindResult = await Jobs.extractJobFromUrl('http://rebind.invalid:' + port + '/', {
        lookupImpl: async () => {
          const answer = answers[lookups];
          lookups++;
          if (!answer) throw new Error('unexpected extra lookup');
          return answer;
        },
        timeoutMs: 1000
      });
      assert.equal(rebindResult.ok, false);
      assert.equal(rebindResult.error.code, 'FETCH_FAILED');
      assert.match(rebindResult.error.message, /private or local network address/i);
      assert.equal(lookups, 2, 'one pre-flight lookup plus the connect-time re-check');
      assert.equal(refusedConnections, 0, 'rebinding must be refused before any connection is opened');
    } finally {
      server.removeListener('connection', onConnection);
    }
  } finally {
    for (const socket of sockets) socket.destroy();
    if (typeof server.closeAllConnections === 'function') server.closeAllConnections();
    await new Promise((resolve) => server.close(resolve));
  }
});

/* -------------------------- Manual job extraction -------------------------- */

test('extractJobFromUrl imports a JSON-LD posting, follows a public redirect, and reports pay metadata', { timeout: 5000 }, async () => {
  const calls = [];
  const fetchImpl = async function (url, init) {
    calls.push({ url: url, redirect: init.redirect, method: init.method });
    if (url === 'https://jobs.example.test/apply') return redirectResponse('/posting/42');
    return htmlResponse(jsonLdHtml({ url: 'https://jobs.example.test/apply/42' }));
  };
  const result = await Jobs.extractJobFromUrl('https://jobs.example.test/apply', { fetchImpl: fetchImpl, lookupImpl: PUBLIC_LOOKUP });
  assert.equal(result.ok, true);
  assert.equal(calls.length, 2);
  assert.equal(calls[0].redirect, 'manual');
  assert.equal(result.extraction.method, 'jsonld');
  assert.deepEqual(Array.from(result.extraction.warnings), []);
  assert.equal(result.job.title, 'Senior Python Engineer');
  assert.equal(result.job.company, 'Synthetic Hiring Co');
  assert.equal(result.job.salary, 'INR 1800000 - 2400000 YEAR');
  assert.equal(result.job.location, 'Pune, MH, IN');
  assert.equal(result.job.pageUrl, 'https://jobs.example.test/posting/42');
  assert.equal(result.job.applicationUrl, 'https://jobs.example.test/apply/42');
  assert.equal(result.job.url, 'https://jobs.example.test/apply/42');
  assert.match(result.job.description, /Build and operate reliable Python services/);
  assert.ok(!result.job.description.includes('<li>'));
});

test('extractJobFromUrl blocks redirects to loopback, private IPs, and private DNS answers', { timeout: 5000 }, async () => {
  const targets = [
    ['http://127.0.0.1:8765/api/status', PUBLIC_LOOKUP],
    ['http://169.254.169.254/latest/meta-data/', PUBLIC_LOOKUP],
    // Only the redirect target resolves privately; the start URL still resolves publicly so the
    // redirect itself is what must be refused.
    ['https://internal.example.test/secret', async (host) => host === 'internal.example.test' ? [{ address: '10.0.0.9', family: 4 }] : [{ address: '93.184.216.34', family: 4 }]],
    ['file:///C:/Windows/win.ini', PUBLIC_LOOKUP],
    ['https://user:pass@jobs.example.test/x', PUBLIC_LOOKUP]
  ];
  for (const [target, lookup] of targets) {
    const calls = [];
    const fetchImpl = async function (url) {
      calls.push(url);
      return redirectResponse(target);
    };
    const result = await Jobs.extractJobFromUrl('https://jobs.example.test/start', { fetchImpl: fetchImpl, lookupImpl: lookup });
    assert.equal(result.ok, false, target);
    assert.equal(calls.length, 1, 'must refuse before fetching the redirect target: ' + target);
    assert.ok(['PRIVATE_ADDRESS', 'INVALID_URL'].includes(result.error.code), target + ' -> ' + result.error.code);
  }
});

test('extractJobFromUrl caps redirects and reports upstream failures without throwing', { timeout: 5000 }, async () => {
  const looping = await Jobs.extractJobFromUrl('https://jobs.example.test/loop', {
    fetchImpl: async () => redirectResponse('/loop'), lookupImpl: PUBLIC_LOOKUP
  });
  assert.equal(looping.ok, false);
  assert.equal(looping.error.code, 'TOO_MANY_REDIRECTS');

  const noLocation = await Jobs.extractJobFromUrl('https://jobs.example.test/no-location', {
    fetchImpl: async () => new Response('', { status: 302 }), lookupImpl: PUBLIC_LOOKUP
  });
  assert.equal(noLocation.ok, false);
  assert.equal(noLocation.error.code, 'FETCH_FAILED');

  const denied = await Jobs.extractJobFromUrl('https://jobs.example.test/denied', {
    fetchImpl: async () => new Response('Forbidden', { status: 403 }), lookupImpl: PUBLIC_LOOKUP
  });
  assert.equal(denied.ok, false);
  assert.equal(denied.error.code, 'FETCH_BLOCKED');
  assert.match(denied.error.message, /Open the job page in your browser/);

  const network = await Jobs.extractJobFromUrl('https://jobs.example.test/reset', {
    fetchImpl: async () => { throw new Error('ECONNRESET'); }, lookupImpl: PUBLIC_LOOKUP
  });
  assert.equal(network.ok, false);
  assert.equal(network.error.code, 'FETCH_FAILED');
});

test('extractJobFromUrl refuses non-HTML content, CAPTCHA pages, oversized pages, and too little text', { timeout: 5000 }, async () => {
  const pdf = await Jobs.extractJobFromUrl('https://jobs.example.test/file.pdf', {
    fetchImpl: async () => new Response('%PDF-1.4', { headers: { 'content-type': 'application/pdf' } }), lookupImpl: PUBLIC_LOOKUP
  });
  assert.equal(pdf.ok, false);
  assert.equal(pdf.error.code, 'UNSUPPORTED_CONTENT');

  const captcha = await Jobs.extractJobFromUrl('https://jobs.example.test/captcha', {
    fetchImpl: async () => htmlResponse('<html><head><title>Just a moment...</title></head><body><div id="cf-browser-verification">Checking your browser</div></body></html>'),
    lookupImpl: PUBLIC_LOOKUP
  });
  assert.equal(captcha.ok, false);
  assert.equal(captcha.error.code, 'FETCH_BLOCKED');
  assert.match(captcha.error.message, /does not bypass/i);

  const thin = await Jobs.extractJobFromUrl('https://jobs.example.test/thin', {
    fetchImpl: async () => htmlResponse('<html><head><title>Tiny</title></head><body><main>Hi there</main></body></html>'),
    lookupImpl: PUBLIC_LOOKUP
  });
  assert.equal(thin.ok, false);
  assert.equal(thin.error.code, 'NOT_ENOUGH_TEXT');

  const tooLarge = await Jobs.extractJobFromUrl('https://jobs.example.test/huge', {
    fetchImpl: async () => htmlResponse('<html><body>' + 'x'.repeat(100) + '</body></html>', 200, { 'content-length': String(50 * 1024 * 1024) }),
    lookupImpl: PUBLIC_LOOKUP
  });
  assert.equal(tooLarge.ok, false);
  assert.equal(tooLarge.error.code, 'TOO_LARGE');

  // Streaming body that exceeds the cap without a content-length header.
  const streamed = await Jobs.extractJobFromUrl('https://jobs.example.test/stream', {
    fetchImpl: async () => {
      let sent = 0;
      return {
        ok: true, status: 200, headers: new Headers({ 'content-type': 'text/html' }),
        body: { getReader: () => ({ read: async () => { if (sent++ > 2) return { done: true }; return { done: false, value: Buffer.alloc(1100 * 1024, 120) }; }, cancel: async () => {} }) }
      };
    },
    lookupImpl: PUBLIC_LOOKUP
  });
  assert.equal(streamed.ok, false);
  assert.equal(streamed.error.code, 'TOO_LARGE');
});

test('extractJobFromUrl times out when the upstream stalls', { timeout: 5000 }, async () => {
  const fetchImpl = (url, init) => new Promise((resolve, reject) => {
    init.signal.addEventListener('abort', () => { const e = new Error('aborted'); e.name = 'AbortError'; reject(e); });
  });
  const result = await Jobs.extractJobFromUrl('https://jobs.example.test/slow', { fetchImpl: fetchImpl, lookupImpl: PUBLIC_LOOKUP, timeoutMs: 25 });
  assert.equal(result.ok, false);
  assert.equal(result.error.code, 'TIMEOUT');
});

/* ----------------------------- Posting parsers ----------------------------- */

test('parseJobPostingHtml handles @graph wrappers, array baseSalary, values, and TELECOMMUTE', () => {
  const posting = {
    '@type': 'JobPosting', title: 'Remote Data Engineer',
    description: '<p>' + LONG_DESC + '</p>',
    hiringOrganization: { '@type': 'Organization', name: 'Graph Co' },
    jobLocationType: 'TELECOMMUTE',
    jobLocation: [{ '@type': 'Place', address: { addressLocality: 'Austin', addressRegion: 'TX', addressCountry: 'US' } }],
    baseSalary: [{ '@type': 'MonetaryAmount', currency: 'USD', value: { '@type': 'QuantitativeValue', value: 135000, unitText: 'YEAR' } }]
  };
  const html = '<html><head><script type="application/ld+json">' + JSON.stringify({ '@context': 'https://schema.org', '@graph': [{ '@type': 'WebPage' }, posting] }) + '</script></head><body></body></html>';
  const parsed = Jobs.parseJobPostingHtml(html, 'https://example.test/jobs/remote-data');
  assert.equal(parsed.extraction.method, 'jsonld');
  assert.equal(parsed.job.title, 'Remote Data Engineer');
  assert.equal(parsed.job.company, 'Graph Co');
  assert.equal(parsed.job.remote, true);
  assert.equal(parsed.job.salary, 'USD 135000 YEAR');
  assert.equal(parsed.job.location, 'Austin, TX, US');
  assert.equal(parsed.job.applicationUrl, 'https://example.test/jobs/remote-data');

  const minOnly = Jobs.parseJobPostingHtml(jsonLdHtml({ baseSalary: { currency: 'EUR', value: { minValue: 70000, unitText: 'YEAR' } } }), 'https://example.test/jobs/min');
  assert.equal(minOnly.job.salary, 'EUR from 70000 YEAR');
  const maxOnly = Jobs.parseJobPostingHtml(jsonLdHtml({ baseSalary: { currency: 'GBP', value: { maxValue: 90000, unitText: 'YEAR' } } }), 'https://example.test/jobs/max');
  assert.equal(maxOnly.job.salary, 'GBP up to 90000 YEAR');
  const stringSalary = Jobs.parseJobPostingHtml(jsonLdHtml({ baseSalary: 'INR 18-24 LPA' }), 'https://example.test/jobs/str');
  assert.equal(stringSalary.job.salary, 'INR 18-24 LPA');
  const noUnit = Jobs.parseJobPostingHtml(jsonLdHtml({ baseSalary: { currency: 'USD', value: 120000 } }), 'https://example.test/jobs/nounit');
  assert.equal(noUnit.job.salary, 'USD 120000');
});

test('parseJobPostingHtml refuses unsafe posting URLs and falls back to the page URL', () => {
  const parsed = Jobs.parseJobPostingHtml(jsonLdHtml({ url: 'javascript:alert(1)' }), 'https://example.test/jobs/page');
  assert.equal(parsed.job.applicationUrl, 'https://example.test/jobs/page');
  assert.equal(parsed.job.url, 'https://example.test/jobs/page');
});

test('parseJobPostingHtml metadata fallback is clearly labelled as guessed and carries no salary', () => {
  const html = '<html><head><title>Platform Engineer - Synthetic</title>' +
    '<meta property="og:title" content="Platform Engineer (Synthetic)">' +
    '<meta property="og:site_name" content="Synthetic Careers">' +
    '<meta name="description" content="' + LONG_DESC + '"></head>' +
    '<body><nav>Home About</nav><main><h1>Platform Engineer</h1><p>' + LONG_DESC + ' This is a remote role.</p></main></body></html>';
  const parsed = Jobs.parseJobPostingHtml(html, 'https://careers.example.test/jobs/platform');
  assert.equal(parsed.extraction.method, 'metadata');
  assert.equal(parsed.job.title, 'Platform Engineer (Synthetic)');
  assert.equal(parsed.job.company, 'Synthetic Careers');
  assert.equal(parsed.job.salary, '');
  assert.equal(parsed.job.remote, true);
  assert.equal(parsed.job.location, 'Remote (check posting)');
  assert.ok(parsed.extraction.warnings.some((w) => /guessed from page metadata/i.test(w)));
  assert.equal(parsed.job.applicationUrl, 'https://careers.example.test/jobs/platform');
});

test('posting locations preserve second offices, remote flags and explicit labels without guessing from prose', () => {
  const url = 'https://jobs.example.test/example';
  const structured = (jobLocation, jobLocationType) => Jobs.parseJobPostingHtml(
    '<script type="application/ld+json">' + JSON.stringify({
      '@type':'JobPosting', title:'Engineer', description:'Build APIs.', jobLocation, jobLocationType
    }) + '</script>', url).job;
  const office = {address:{addressLocality:'Bengaluru',addressRegion:'Karnataka',addressCountry:'IN'}};
  assert.equal(structured([office,{address:'Pune'}]).location, 'Bengaluru, Karnataka, IN / Pune');
  assert.equal(structured([office,{}]).location, 'Bengaluru, Karnataka, IN / Unknown');
  assert.equal(structured(office,'REMOTE').remote,true);
  const unstructured = text => Jobs.parseJobPostingHtml('<main><h1>Engineer</h1><p>'+text+'</p></main>',url).job;
  assert.equal(unstructured('Job location: Bangalore, India').location,'Bangalore, India');
  assert.equal(unstructured('We have clients in Bangalore.').location,'Not specified');
});

/* -------------------------- Jobs service / search -------------------------- */

test('search fans out only q/location/source parameters and aggregates results', { timeout: 5000 }, async () => {
  const urls = [];
  const fetchImpl = async function (url, init) {
    urls.push(String(url));
    assert.match(String(init.headers['User-Agent']), /JobPilotLocalMVP/);
    if (url.includes('remotive.test')) {
      return jsonResponse({ jobs: [{ id: 1, url: 'https://remotive.test/1', title: 'Python Engineer', company_name: 'R Co', description: 'Python', tags: ['Python'], salary: 'INR 18 LPA' }] });
    }
    if (url.includes('arbeitnow.test')) {
      return jsonResponse({ data: [{ slug: 's1', url: 'https://arbeitnow.test/1', title: 'Python Engineer', company_name: 'A Co', description: 'Python SQL', tags: ['Python'], remote: true }] });
    }
    if (url.includes('jobicy.test')) {
      return jsonResponse({ jobs: [{ id: 3, url: 'https://jobicy.test/3', jobTitle: 'Python Data Engineer', companyName: 'J Co', jobGeo: 'Remote', jobDescription: 'Python', salaryCurrency: 'USD', salaryMin: 100000, salaryMax: 120000 }] });
    }
    if (url.includes('web.test')) {
      return htmlResponse('<a class="result-link" href="https://example.test/job">Python Engineer</a><td class="result-snippet">Great role</td>');
    }
    throw new Error('unexpected URL ' + url);
  };
  const service = Jobs.createJobsService({
    fetchImpl: fetchImpl,
    baseUrls: { remotive: 'https://remotive.test/api', arbeitnow: 'https://arbeitnow.test/api', jobicy: 'https://jobicy.test/api', web: 'https://web.test/' }
  });
  const secret = 'SECRET_PROFILE_MARKER';
  const result = await service.search({ q: ' python engineer ', location: 'Remote', sources: ['remotive', 'arbeitnow', 'jobicy', 'web', 'not-a-source'], limit: 5, profile: { email: secret } });
  assert.equal(result.ok, true);
  assert.equal(result.query, 'python engineer');
  assert.equal(result.location, 'Remote');
  assert.equal(result.results.length, 4);
  assert.deepEqual(result.sources.map((s) => s.id), ['remotive', 'arbeitnow', 'jobicy', 'web']);
  assert.ok(result.sources.every((s) => s.ok === true && s.count === 1));
  assert.deepEqual(Object.keys(result.networkReceipt.sent).sort(), ['location', 'q', 'sources']);
  assert.equal(result.networkReceipt.sent.q, 'python engineer');
  assert.equal(result.networkReceipt.sent.location, 'Remote');
  assert.ok(!JSON.stringify(result.networkReceipt).includes(secret));
  assert.ok(urls.every((u) => !u.includes(secret)), 'profile data must never appear in outgoing URLs');
  assert.ok(urls.some((u) => u.startsWith('https://remotive.test/api?search=python%20engineer')));
  assert.ok(urls.includes('https://web.test/?q=python%20engineer%20Remote%20jobs'), 'web search receives q, location, then jobs: ' + JSON.stringify(urls));
  assert.equal(service.extractJobFromUrl.length, 1);
});

test('search isolates failing sources, clamps limits, validates the query, and refuses unspecified sources', { timeout: 5000 }, async () => {
  const fetchImpl = async function (url) {
    if (url.includes('remotive.test')) return jsonResponse({ error: 'down' }, 500);
    if (url.includes('arbeitnow.test')) return jsonResponse({ data: [] });
    if (url.includes('jobicy.test')) {
      const count = new URL(url).searchParams.get('count');
      assert.equal(count, '10', 'limit 3 is doubled and floored at 10');
      return jsonResponse({ jobs: [] });
    }
    if (url.includes('web.test')) throw new Error('network down');
    throw new Error('unexpected ' + url);
  };
  const service = Jobs.createJobsService({
    fetchImpl: fetchImpl,
    baseUrls: { remotive: 'https://remotive.test/api', arbeitnow: 'https://arbeitnow.test/api', jobicy: 'https://jobicy.test/api', web: 'https://web.test/' }
  });
  const bad = await service.search({ q: 'x', sources: ['remotive'] });
  assert.equal(bad.ok, false);
  assert.equal(bad.error.code, 'INVALID_QUERY');

  // Only invalid source names were given, so all four allowed sources are used.
  for (const sources of [undefined, [], ['bogus']]) {
    assert.equal((await service.search({q:'python', sources})).error.code, 'INVALID_SOURCES');
  }
  const mixed = await service.search({ q: 'python', sources: ['remotive','arbeitnow','jobicy','web'], limit: 1 });
  assert.equal(mixed.ok, true);
  assert.equal(mixed.limit, 3);
  assert.deepEqual(mixed.sources.map((s) => s.id), ['remotive', 'arbeitnow', 'jobicy', 'web']);
  const byId = Object.fromEntries(mixed.sources.map((s) => [s.id, s]));
  assert.equal(byId.remotive.ok, false);
  assert.match(byId.remotive.error, /HTTP 500/);
  assert.equal(byId.arbeitnow.ok, true);
  assert.equal(byId.jobicy.ok, true);
  assert.equal(byId.web.ok, false);
  assert.match(byId.web.error, /network down/);
});

test('search caps an explicit limit at 25 and passes location only to web search', { timeout: 5000 }, async () => {
  const urls = [];
  const fetchImpl = async function (url) {
    urls.push(String(url));
    if (url.includes('remotive.test')) return jsonResponse({ jobs: [] });
    if (url.includes('arbeitnow.test')) return jsonResponse({ data: [] });
    if (url.includes('jobicy.test')) return jsonResponse({ jobs: [] });
    return htmlResponse('<html><body>no results</body></html>');
  };
  const service = Jobs.createJobsService({
    fetchImpl: fetchImpl,
    baseUrls: { remotive: 'https://remotive.test/api', arbeitnow: 'https://arbeitnow.test/api', jobicy: 'https://jobicy.test/api', web: 'https://web.test/' }
  });
  const result = await service.search({ q: 'data engineer', location: 'Berlin', sources: ['remotive','arbeitnow','jobicy','web'], limit: 999 });
  assert.equal(result.ok, true);
  assert.equal(result.limit, 25);
  assert.ok(urls.every((u) => !u.includes('Berlin') || u.startsWith('https://web.test/')));
  const webUrl = urls.find((u) => u.startsWith('https://web.test/'));
  assert.match(webUrl, /q=data%20engineer%20Berlin%20jobs/);
});
