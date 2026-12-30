'use strict';

const crypto = require('crypto');
const dns = require('dns').promises;
const http = require('http');
const https = require('https');
const net = require('net');
const { createPortals } = require('./portals.js');
const { dailyFeeds } = require('./daily-jobs.js');
const { isBangaloreJob, postedLocations } = require('../jobpilot-career-desk/src/lib/jobpilot-policy.ts');

const USER_AGENT = 'JobPilotLocalMVP/1.0 (privacy-first local job search; no profile data sent)';
const DEFAULT_TIMEOUT_MS = 18000;
const MAX_HTML_BYTES = 2.5 * 1024 * 1024;

const DEFAULT_BASE_URLS = {
  remotive: 'https://remotive.com/api/remote-jobs',
  arbeitnow: 'https://www.arbeitnow.com/api/job-board-api',
  jobicy: 'https://jobicy.com/api/v2/remote-jobs',
  web: 'https://lite.duckduckgo.com/lite/'
};

const SOURCE_LABELS = {
  remotive: 'Remotive',
  arbeitnow: 'Arbeitnow',
  jobicy: 'Jobicy',
  web: 'Web search (DuckDuckGo Lite)',
  manual: 'Manual job URL',
  sample: 'Synthetic sample'
};

/* ------------------------------ HTML utilities ---------------------------- */

const NAMED_ENTITIES = {
  amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ', ndash: '–', mdash: '—', hellip: '…',
  rsquo: '’', lsquo: '‘', ldquo: '“', rdquo: '”', bull: '•', middot: '·', copy: '©', reg: '®', trade: '™',
  eacute: 'é', egrave: 'è', uuml: 'ü', ouml: 'ö', auml: 'ä', szlig: 'ß', ccedil: 'ç', euro: '€', pound: '£'
};

function decodeHtml(value) {
  return String(value == null ? '' : value).replace(/&(#x[0-9a-f]+|#\d+|[a-z][a-z0-9]+);/gi, function (m, ent) {
    if (ent[0] === '#') {
      const code = ent[1].toLowerCase() === 'x' ? parseInt(ent.slice(2), 16) : parseInt(ent.slice(1), 10);
      if (Number.isFinite(code) && code > 0 && code <= 0x10ffff) {
        try { return String.fromCodePoint(code); } catch (_) { return m; }
      }
      return m;
    }
    const v = NAMED_ENTITIES[ent.toLowerCase()];
    return v == null ? m : v;
  });
}

function stripHtml(html) {
  const text = decodeHtml(String(html == null ? '' : html)
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<(script|style|noscript|svg|template)\b[^>]*>[\s\S]*?<\/\1\s*>/gi, ' ')
    .replace(/<br\s*\/?>/gi, '\n')
    .replace(/<li\b[^>]*>/gi, '\n- ')
    .replace(/<\/(p|div|li|h[1-6]|tr|section|article|ul|ol|blockquote)\s*>/gi, '\n')
    .replace(/<[^>]*>/g, ' '));
  return text.replace(/\r/g, '').replace(/[ \t\f\v]+/g, ' ').replace(/\n[ \t]+/g, '\n').replace(/\n{3,}/g, '\n\n').trim();
}

function cleanText(value, max) {
  const s = String(value == null ? '' : value).replace(/\s+/g, ' ').trim();
  return max && s.length > max ? s.slice(0, max - 1).trimEnd() + '…' : s;
}

function safeHttpUrl(raw, base) {
  try {
    const u = new URL(String(raw || '').trim(), base || undefined);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return '';
    if (u.username || u.password) return '';
    u.hash = '';
    return u.href;
  } catch (_) {
    return '';
  }
}

function hashId(prefix, value) {
  return prefix + ':' + crypto.createHash('sha1').update(String(value || '')).digest('hex').slice(0, 14);
}

function toIso(value) {
  if (value == null || value === '') return '';
  if (typeof value === 'number') {
    const ms = value > 1e12 ? value : value * 1000;
    const d = new Date(ms);
    return Number.isNaN(d.getTime()) ? '' : d.toISOString();
  }
  const d = new Date(value);
  return Number.isNaN(d.getTime()) ? String(value) : d.toISOString();
}

function arrayOfStrings(value) {
  if (Array.isArray(value)) return value.map(function (v) { return cleanText(typeof v === 'object' && v ? (v.name || '') : v, 60); }).filter(Boolean).slice(0, 20);
  if (typeof value === 'string' && value.trim()) return value.split(/[,;|]/).map(function (s) { return cleanText(s, 60); }).filter(Boolean).slice(0, 20);
  return [];
}

/* ------------------------------- Normalizers ------------------------------ */

function baseJob(source, fields) {
  return {
    id: fields.id || hashId(source, fields.url || (fields.title + '|' + fields.company)),
    title: cleanText(fields.title, 180) || 'Untitled role',
    company: cleanText(fields.company, 140) || 'Unknown company',
    location: cleanText(fields.location, 140) || 'Not specified',
    remote: Boolean(fields.remote),
    url: fields.url,
    applicationUrl: fields.applicationUrl || fields.url,
    description: String(fields.description || '').slice(0, 30000),
    tags: Array.from(new Set((fields.tags || []).map(function (t) { return cleanText(t, 40); }).filter(Boolean))).slice(0, 20),
    source: source,
    sourceLabel: SOURCE_LABELS[source] || source,
    publishedAt: fields.publishedAt || '',
    employmentType: cleanText(fields.employmentType, 60),
    salary: cleanText(fields.salary, 120)
  };
}

function parseRemotive(payload, limit) {
  const jobs = payload && Array.isArray(payload.jobs) ? payload.jobs : [];
  return jobs.slice(0, limit).map(function (j) {
    const url = safeHttpUrl(j.url);
    if (!url) return null;
    return baseJob('remotive', {
      id: 'remotive:' + String(j.id || hashId('', url)),
      title: j.title, company: j.company_name, location: j.candidate_required_location || 'Remote',
      remote: true, url: url, description: stripHtml(j.description), tags: arrayOfStrings(j.tags),
      publishedAt: toIso(j.publication_date), employmentType: j.job_type, salary: j.salary
    });
  }).filter(Boolean);
}

function arbeitnowMatches(job, terms) {
  if (!terms.length) return true;
  const hay = (String(job.title || '') + ' ' + String(job.company_name || '') + ' ' +
    (Array.isArray(job.tags) ? job.tags.join(' ') : '') + ' ' + stripHtml(job.description)).toLowerCase();
  return terms.every(function (t) { return hay.indexOf(t) !== -1; });
}

function parseArbeitnow(payload, query, limit) {
  const data = payload && Array.isArray(payload.data) ? payload.data : [];
  const terms = String(query || '').toLowerCase().split(/\s+/).filter(function (t) { return t.length > 1; });
  const matched = data.filter(function (j) { return arbeitnowMatches(j, terms); });
  return matched.slice(0, limit).map(function (j) {
    const url = safeHttpUrl(j.url);
    if (!url) return null;
    const types = arrayOfStrings(j.job_types);
    return baseJob('arbeitnow', {
      id: 'arbeitnow:' + (j.slug || hashId('', url)), title: j.title, company: j.company_name,
      location: j.location || (j.remote ? 'Remote' : ''), remote: j.remote === true, url: url,
      description: stripHtml(j.description), tags: arrayOfStrings(j.tags), publishedAt: toIso(j.created_at),
      employmentType: types.join(', ')
    });
  }).filter(Boolean);
}

function parseJobicy(payload, limit) {
  const jobs = payload && Array.isArray(payload.jobs) ? payload.jobs : [];
  return jobs.slice(0, limit).map(function (j) {
    const url = safeHttpUrl(j.url);
    if (!url) return null;
    const period = /^(?:yearly|annually|monthly|hourly)$/i.test(j.salaryPeriod) ? j.salaryPeriod : '';
    const range = j.salaryMin && j.salaryMax ? j.salaryMin + (period ? ' - ' : ' ') + j.salaryMax
      : j.salaryMin ? 'from ' + j.salaryMin : j.salaryMax ? 'up to ' + j.salaryMax : '';
    const salary = range ? [j.salaryCurrency, range, period].filter(Boolean).join(' ') : '';
    return baseJob('jobicy', {
      id: 'jobicy:' + String(j.id || hashId('', url)), title: j.jobTitle, company: j.companyName,
      location: j.jobGeo || 'Remote', remote: true, url: url,
      description: stripHtml(j.jobDescription || j.jobExcerpt), tags: arrayOfStrings(j.jobTags || []),
      publishedAt: toIso(j.pubDate), employmentType: arrayOfStrings(j.jobType).join(', '), salary: salary
    });
  }).filter(Boolean);
}

function decodeDuckDuckGoHref(href) {
  let h = decodeHtml(String(href || '').trim());
  if (h.indexOf('//') === 0) h = 'https:' + h;
  try {
    const u = new URL(h);
    if (/(^|\.)duckduckgo\.com$/i.test(u.hostname) && u.pathname.indexOf('/l/') === 0) {
      const target = u.searchParams.get('uddg');
      if (target) return safeHttpUrl(target);
    }
    return safeHttpUrl(h);
  } catch (_) {
    return '';
  }
}

function parseDuckDuckGoLite(html, query, limit) {
  const src = String(html || '');
  const anchors = [];
  const linkRe = /<a\b([^>]*\bclass=['"]result-link['"][^>]*)>([\s\S]*?)<\/a\s*>/gi;
  let m;
  while ((m = linkRe.exec(src)) !== null) {
    const attrs = m[1];
    const hrefMatch = attrs.match(/\bhref=['"]([^'"]+)['"]/i);
    if (!hrefMatch) continue;
    anchors.push({ index: m.index, end: linkRe.lastIndex, href: decodeDuckDuckGoHref(hrefMatch[1]), title: cleanText(stripHtml(m[2]), 200) });
  }
  const snippets = [];
  const snipRe = /<td\b[^>]*\bclass=['"]result-snippet['"][^>]*>([\s\S]*?)<\/td\s*>/gi;
  while ((m = snipRe.exec(src)) !== null) snippets.push({ index: m.index, text: cleanText(stripHtml(m[1]), 500) });
  const out = [];
  const seen = new Set();
  for (let i = 0; i < anchors.length && out.length < limit; i++) {
    const a = anchors[i];
    if (!a.href || !a.title || seen.has(a.href)) continue;
    seen.add(a.href);
    let snippet = '';
    for (let k = 0; k < snippets.length; k++) {
      if (snippets[k].index > a.end && (i + 1 >= anchors.length || snippets[k].index < anchors[i + 1].index)) { snippet = snippets[k].text; break; }
    }
    let host = '';
    try { host = new URL(a.href).hostname.replace(/^www\./, ''); } catch (_) { /* ignore */ }
    out.push(baseJob('web', {
      id: hashId('web', a.href), title: a.title, company: host ? 'From ' + host : 'Web result', location: 'See result',
      remote: false, url: a.href, description: snippet + (snippet ? '\n\n' : '') + 'Web search result. Import the job page to read the full description before matching or tailoring.',
      tags: [], employmentType: '', sourceLabel: SOURCE_LABELS.web
    }));
    out[out.length - 1].resultKind = 'web';
    out[out.length - 1].query = query;
  }
  return out;
}

/* ------------------------------ Shared helpers ----------------------------- */

function makeAbort(timeoutMs) {
  const controller = new AbortController();
  const timer = setTimeout(function () { controller.abort(); }, timeoutMs);
  return { signal: controller.signal, clear: function () { clearTimeout(timer); } };
}

async function fetchText(url, opts) {
  const o = opts || {};
  const fetchImpl = o.fetchImpl || fetch;
  const timeoutMs = o.timeoutMs || DEFAULT_TIMEOUT_MS;
  const { signal, clear } = makeAbort(timeoutMs);
  try {
    const res = await fetchImpl(url, {
      method: 'GET', redirect: 'error', signal: signal,
      headers: Object.assign({ 'User-Agent': USER_AGENT, 'Accept': 'application/json,text/html;q=0.9,*/*;q=0.5' }, o.headers || {})
    });
    if (!res.ok) {
      const err = new Error('Upstream returned HTTP ' + res.status);
      err.status = res.status;
      throw err;
    }
    const maxBytes = o.maxBytes ?? 6 * 1024 * 1024;
    if (!res.body) return '';
    const chunks = [];
    let total = 0;
    for await (const chunk of res.body) {
      total += chunk.byteLength;
      if (total > maxBytes) throw new Error('Upstream response was too large.');
      chunks.push(chunk);
    }
    return Buffer.concat(chunks).toString('utf8');
  } catch (err) {
    if (err && err.name === 'AbortError') { const e = new Error('Request timed out.'); e.code = 'TIMEOUT'; throw e; }
    throw err;
  } finally {
    clear();
  }
}

/* ------------------------------- Providers -------------------------------- */

function createJobsService(options) {
  const o = options || {};
  const fetchImpl = o.fetchImpl || fetch;
  const baseUrls = Object.assign({}, DEFAULT_BASE_URLS, o.baseUrls || {});
  const timeoutMs = o.timeoutMs || DEFAULT_TIMEOUT_MS;
  // Manual-URL extraction reuses the same injected fetch/DNS hooks as search.
  // In production neither is set, so extraction uses the SSRF-safe pinned transport.
  const extractOptions = { timeoutMs: timeoutMs, publicHttpsOnly: true };
  if (o.fetchImpl) extractOptions.fetchImpl = o.fetchImpl;
  if (o.lookupImpl) extractOptions.lookupImpl = o.lookupImpl;
  const extractor = typeof o.extractJobFromUrl === 'function'
    ? o.extractJobFromUrl
    : function (url) { return extractJobFromUrl(url, extractOptions); };

  async function searchRemotive(q, limit) {
    const url = baseUrls.remotive + (q ? '?search=' + encodeURIComponent(q) + '&limit=' + Math.min(50, Math.max(1, limit)) : '?limit=100');
    const text = await fetchText(url, { fetchImpl, timeoutMs });
    let data;
    try { data = JSON.parse(text); } catch (_) { throw new Error('Remotive returned an unexpected response.'); }
    return parseRemotive(data, limit);
  }

  async function searchArbeitnow(q, limit) {
    const text = await fetchText(baseUrls.arbeitnow, { fetchImpl, timeoutMs, headers: { 'Accept': 'application/json' } });
    let data;
    try { data = JSON.parse(text); } catch (_) { throw new Error('Arbeitnow returned an unexpected response.'); }
    return parseArbeitnow(data, q, limit);
  }

  async function searchJobicy(q, limit) {
    const count = Math.min(50, Math.max(10, limit * 2));
    const url = baseUrls.jobicy + '?count=' + count + (q ? '&tag=' + encodeURIComponent(q) : '');
    const text = await fetchText(url, { fetchImpl, timeoutMs });
    let data;
    try { data = JSON.parse(text); } catch (_) { throw new Error('Jobicy returned an unexpected response.'); }
    return parseJobicy(data, limit);
  }

  async function searchWeb(q, location, limit) {
    const parts = [q, location, /job/i.test(q) ? '' : 'jobs'].filter(Boolean).join(' ').replace(/\s+/g, ' ').trim();
    const url = baseUrls.web + '?q=' + encodeURIComponent(parts);
    const html = await fetchText(url, { fetchImpl, timeoutMs, headers: { 'Accept': 'text/html' } });
    if (/anomaly|captcha|unusual traffic|challenge/i.test(html) && !/result-link/i.test(html)) {
      throw new Error('Web search asked for verification. Open the search in your browser, or use the job-board APIs and manual URLs.');
    }
    return parseDuckDuckGoLite(html, parts, limit);
  }

  /**
   * Search all selected sources. Only q/location/limit/sources leave this
   * machine through this function; the caller's profile is never passed in.
   */
  async function search(params) {
    const p = params || {};
    const q = cleanText(p.q, 160);
    const location = cleanText(p.location, 100);
    if (q.length < 2) return { ok: false, error: { code: 'INVALID_QUERY', message: 'Enter at least two characters of a role, skill, or title.' } };
    const limit = Math.max(3, Math.min(25, parseInt(p.limit, 10) || 10));
    const allowed = ['remotive', 'arbeitnow', 'jobicy', 'web'];
    const sources = Array.isArray(p.sources) ? [...new Set(p.sources.filter(id => allowed.includes(id)))] : [];
    if (!sources.length) return { ok: false, error: { code: 'INVALID_SOURCES', message: 'Select at least one supported source.' } };

    const runners = {
      remotive: function () { return searchRemotive(q, limit); },
      arbeitnow: function () { return searchArbeitnow(q, limit); },
      jobicy: function () { return searchJobicy(q, limit); },
      web: function () { return searchWeb(q, location, limit); }
    };

    const settled = await Promise.allSettled(sources.map(function (s) { return runners[s](); }));
    const jobs = [];
    const diagnostics = [];
    settled.forEach(function (r, i) {
      const id = sources[i];
      if (r.status === 'fulfilled') {
        const filtered = location && id !== 'web'
          ? r.value.filter(job => job.location.toLowerCase().includes(location.toLowerCase()) ||
              (location.toLowerCase() === 'remote' && job.remote))
          : r.value;
        jobs.push(...filtered);
        diagnostics.push({ id: id, label: SOURCE_LABELS[id], ok: true, count: filtered.length });
      } else {
        let message = String(r.reason && r.reason.message || r.reason || 'Source failed.');
        if (r.reason && r.reason.code === 'TIMEOUT') message = 'Timed out waiting for this source.';
        diagnostics.push({ id: id, label: SOURCE_LABELS[id], ok: false, count: 0, error: message });
      }
    });
    return {
      ok: true,
      query: q, location: location, limit: limit,
      results: jobs,
      sources: diagnostics,
      networkReceipt: {
        sent: { q: q, location: location || null, sources: sources },
        note: 'Only selected sources were queried. Board location filtering runs locally. No profile or resume was sent.'
      }
    };
  }

  async function employerBoard(company) {
    const endpoint = 'https://api.ashbyhq.com/posting-api/job-board/' + encodeURIComponent(company) + '?includeCompensation=true';
    const {jobs} = JSON.parse(await fetchText(endpoint, {fetchImpl, timeoutMs}));
    return jobs.filter(j => j.isListed === true && j.id && j.title &&
      (j.secondaryLocations || []).every(location => isBangaloreJob(location))).map(j => {
      const salaries = (j.compensation?.summaryComponents || []).filter(s => s.compensationType === 'Salary');
      const rate = salaries[0];
      const clear = salaries.length === 1 && rate.interval === '1 YEAR' &&
        /^[A-Z]{3}$/.test(rate.currencyCode) && Number.isFinite(rate.minValue) &&
        rate.minValue > 0 && Number.isFinite(rate.maxValue) && rate.maxValue >= rate.minValue &&
        !/\b(?:estimated?|approximate(?:ly)?)\b/i.test(j.compensation?.compensationTierSummary || '');
      return baseJob('Ashby', {
        id: 'ashby:' + j.id, title: j.title, company, location: j.location, remote: j.isRemote || j.workplaceType === 'Remote',
        url: safeHttpUrl(j.jobUrl), applicationUrl: safeHttpUrl(j.applyUrl),
        description: j.descriptionPlain, employmentType: j.employmentType, publishedAt: j.publishedAt,
        tags: [j.department, j.team], salary: clear ? rate.currencyCode + ' ' + rate.minValue + ' - ' + rate.maxValue + ' per year' : ''
      });
    });
  }

  async function greenhouseBoard(token, company) {
    const url = 'https://boards-api.greenhouse.io/v1/boards/' + token + '/jobs?content=true';
    const { jobs } = JSON.parse(await fetchText(url, { fetchImpl, timeoutMs }));
    return jobs.filter(j => j.id && j.title && isBangaloreJob({ location: j.location?.name }))
      .map(j => baseJob('Greenhouse', {
        id: 'greenhouse:' + token + ':' + j.id, title: j.title, company,
        location: j.location.name, url: safeHttpUrl(j.absolute_url),
        description: stripHtml(decodeHtml(j.content)), tags: arrayOfStrings(j.departments),
        publishedAt: toIso(j.first_published || j.updated_at)
      }));
  }

  // Query public employer boards without sending the candidate's location or resume.
  const employers = new Map([
    ['Sarvam', () => employerBoard('sarvam')],
    ...['HackerRank', 'Okta', 'Rubrik', 'Stripe', 'Twilio'].map(company =>
      [company, () => greenhouseBoard(company.toLowerCase(), company)])
  ]);
  const portals = createPortals({
    baseJob, stripHtml, structuredPosting, jsonLdLocation,
    read: (url, timeout, headers) => fetchText(url, { fetchImpl, timeoutMs: Math.max(1, Math.min(timeout, timeoutMs)), headers })
  }, o.searchApiKey);
  const daily = dailyFeeds({
    baseJob,
    readSnapshot: url => fetchText(url, { fetchImpl, timeoutMs, maxBytes: 96 * 1024 * 1024 })
  });
  let cached, expiry = 0;
  function configurePortals(key) {
    portals.configure(key);
    cached = null;
  }
  async function discover() {
    if (cached && Date.now() < expiry) return cached;
    const feeds = new Map([...daily, ...portals.feeds(), ...employers]);
    expiry = Date.now() + 60 * 60000;
    cached = Promise.allSettled([...feeds.values()].map(async load => {
      const data = await load();
      const feed = Array.isArray(data) ? { results: data } : data;
      return { ...feed, results: feed.results.filter(isBangaloreJob) };
    })).then(responses => {
      const labels = [...feeds.keys()];
      const sources = responses.map((r,i) => ({
        id: labels[i], label: r.value?.label || labels[i], ok: r.status === 'fulfilled',
        count: r.value?.count ?? r.value?.results.length ?? 0,
        partial: r.value?.partial === true, asOf: r.value?.asOf,
        error: !r.reason ? null : [401,403].includes(r.reason.status) && ['Indeed','LinkedIn','Naukri'].includes(labels[i])
          ? 'Check API key' : r.reason.status === 429 ? 'Request limit reached' : 'Feed unavailable' }));
      const results = responses.flatMap(r => r.value?.results || []);
      if (!sources.some(source => source.ok)) expiry = 0;
      return { results, sources };
    });
    return cached;
  }
  return { search, discover, configurePortals, portalsConfigured: portals.configured,
    extractJobFromUrl: extractor, parseJobPostingHtml: parseJobPostingHtml, baseUrls: baseUrls };
}

/* -------------------------- Manual job URL extraction ---------------------- */

function isPrivateIpv4(ip) {
  const p = ip.split('.').map(Number);
  if (p.length !== 4 || p.some(function (n) { return !Number.isInteger(n) || n < 0 || n > 255; })) return true;
  const [a, b, c] = p;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 168) return true;
  if (a === 192 && b === 0 && (c === 0 || c === 2)) return true;
  if (a === 198 && (b === 18 || b === 19 || b === 51)) return true;
  if (a === 203 && b === 0 && c === 113) return true;
  if (a >= 224) return true;
  return false;
}

/** Expand any valid IPv6 literal to eight 16-bit groups. */
function expandIpv6(ip) {
  let s = String(ip || '').toLowerCase().replace(/%.*$/, '');
  if (net.isIP(s) !== 6) return null;
  // Convert an embedded dotted-quad tail (e.g. ::ffff:127.0.0.1) to two hex groups.
  const v4Tail = s.match(/^(.*:)(\d+\.\d+\.\d+\.\d+)$/);
  if (v4Tail) {
    const p = v4Tail[2].split('.').map(Number);
    s = v4Tail[1] + ((p[0] << 8) | p[1]).toString(16) + ':' + ((p[2] << 8) | p[3]).toString(16);
  }
  const halves = s.split('::');
  if (halves.length > 2) return null;
  const left = halves[0] ? halves[0].split(':') : [];
  const right = halves.length === 2 && halves[1] ? halves[1].split(':') : [];
  const missing = 8 - left.length - right.length;
  if (halves.length === 1 ? left.length !== 8 : missing < 1) return null;
  const groups = left.concat(new Array(halves.length === 2 ? missing : 0).fill('0'), right);
  if (groups.length !== 8) return null;
  const nums = groups.map(function (g) { return parseInt(g, 16); });
  if (nums.some(function (n) { return !Number.isInteger(n) || n < 0 || n > 0xffff; })) return null;
  return nums;
}

function isPrivateIp(ip) {
  const kind = net.isIP(ip);
  if (kind === 4) return isPrivateIpv4(ip);
  if (kind === 6) {
    const g = expandIpv6(ip);
    if (!g) return true;
    // :: (unspecified), ::1 (loopback), IPv4-compatible ::a.b.c.d, and IPv4-mapped ::ffff:a.b.c.d.
    if (g[0] === 0 && g[1] === 0 && g[2] === 0 && g[3] === 0 && g[4] === 0) {
      if (g[5] === 0) {
        if (g[6] === 0 && (g[7] === 0 || g[7] === 1)) return true;
        return true; // deprecated IPv4-compatible addresses
      }
      if (g[5] === 0xffff) return isPrivateIpv4([g[6] >> 8, g[6] & 255, g[7] >> 8, g[7] & 255].join('.'));
    }
    // NAT64 (64:ff9b::/96) and local-use NAT64 (64:ff9b:1::/48): inspect embedded IPv4 or block.
    if (g[0] === 0x0064 && g[1] === 0xff9b) {
      if (g[2] === 0 && g[3] === 0 && g[4] === 0 && g[5] === 0) return isPrivateIpv4([g[6] >> 8, g[6] & 255, g[7] >> 8, g[7] & 255].join('.'));
      return true;
    }
    // 6to4 (2002::/16): inspect the embedded IPv4 address.
    if (g[0] === 0x2002) return isPrivateIpv4([g[1] >> 8, g[1] & 255, g[2] >> 8, g[2] & 255].join('.'));
    // Teredo (2001:0::/32) and benchmarking (2001:2::/48) are not needed for job pages.
    if (g[0] === 0x2001 && (g[1] === 0x0000 || g[1] === 0x0002)) return true;
    // Documentation (2001:db8::/32), discard (100::/64), unique local (fc00::/7),
    // link-local/site-local (fe80::/10, fec0::/10), multicast (ff00::/8).
    if (g[0] === 0x2001 && g[1] === 0x0db8) return true;
    if (g[0] === 0x0100 && g[1] === 0 && g[2] === 0 && g[3] === 0) return true;
    if ((g[0] & 0xfe00) === 0xfc00) return true;
    if ((g[0] & 0xffc0) === 0xfe80 || (g[0] & 0xffc0) === 0xfec0) return true;
    if ((g[0] & 0xff00) === 0xff00) return true;
    return false;
  }
  return true;
}

async function assertPublicHttpUrl(raw, lookupImpl) {
  let u;
  try { u = new URL(String(raw || '').trim()); } catch (_) { throw Object.assign(new Error('Enter a valid job URL starting with http:// or https://.'), { code: 'INVALID_URL' }); }
  if (u.protocol !== 'http:' && u.protocol !== 'https:') throw Object.assign(new Error('Only http:// and https:// job URLs are supported.'), { code: 'INVALID_URL' });
  if (u.username || u.password) throw Object.assign(new Error('URLs containing login credentials are not supported.'), { code: 'INVALID_URL' });
  const host = u.hostname.toLowerCase().replace(/^\[|\]$/g, '').replace(/\.$/, '');
  if (!host) throw Object.assign(new Error('The URL is missing a hostname.'), { code: 'INVALID_URL' });
  if (host === 'localhost' || /\.(localhost|local|internal)$/.test(host) || host === 'metadata.google.internal' || host === 'metadata' || host === 'instance-data') {
    throw Object.assign(new Error('Local and internal network addresses are blocked for manual URL fetching.'), { code: 'PRIVATE_ADDRESS' });
  }
  if (net.isIP(host)) {
    if (isPrivateIp(host)) throw Object.assign(new Error('Private, loopback, and link-local network addresses are blocked for manual URL fetching.'), { code: 'PRIVATE_ADDRESS' });
    return u;
  }
  const lookup = lookupImpl || function (h) { return dns.lookup(h, { all: true, verbatim: true }); };
  let addresses;
  try { addresses = await lookup(host); } catch (_) { throw Object.assign(new Error('Could not resolve that hostname. Check the URL or paste the job description manually.'), { code: 'DNS_FAILED' }); }
  if (!Array.isArray(addresses)) addresses = [addresses];
  if (!addresses.length) throw Object.assign(new Error('The hostname did not resolve to an address.'), { code: 'DNS_FAILED' });
  for (const a of addresses) {
    const addr = typeof a === 'string' ? a : a.address;
    if (!addr || isPrivateIp(addr)) throw Object.assign(new Error('That hostname resolves to a private or local network address, which is blocked.'), { code: 'PRIVATE_ADDRESS' });
  }
  return u;
}

function findJobPosting(node, depth) {
  if (!node || depth > 8) return null;
  if (Array.isArray(node)) {
    for (const item of node) { const found = findJobPosting(item, depth + 1); if (found) return found; }
    return null;
  }
  if (typeof node !== 'object') return null;
  const type = node['@type'];
  const types = Array.isArray(type) ? type.map(String) : [String(type || '')];
  if (types.some(function (t) { return /JobPosting$/i.test(t); })) return node;
  if (node['@graph']) { const found = findJobPosting(node['@graph'], depth + 1); if (found) return found; }
  return null;
}

function jsonLdLocation(loc) {
  const arr = Array.isArray(loc) ? loc : (loc ? [loc] : []);
  const parts = [];
  for (const l of arr) {
    if (!l) { parts.push('Unknown'); continue; }
    if (typeof l === 'string') { parts.push(l.trim() || 'Unknown'); continue; }
    const addr = l.address || l;
    const bit = typeof addr === 'string' ? addr : [addr.addressLocality, addr.addressRegion, addr.addressCountry && (addr.addressCountry.name || addr.addressCountry)].filter(Boolean).join(', ');
    parts.push(bit || 'Unknown');
  }
  return Array.from(new Set(parts)).join(' / ');
}

function salaryFromJsonLd(baseSalary) {
  if (!baseSalary) return '';
  if (Array.isArray(baseSalary)) return salaryFromJsonLd(baseSalary[0]);
  if (typeof baseSalary === 'string') return baseSalary.slice(0, 120);
  const v = (baseSalary.value && typeof baseSalary.value === 'object') ? baseSalary.value : baseSalary;
  const cur = baseSalary.currency || v.currency || '';
  let num = '';
  if (v.value != null && typeof v.value !== 'object') num = String(v.value);
  else {
    const min = v.minValue != null ? Number(v.minValue) : null;
    const max = v.maxValue != null ? Number(v.maxValue) : null;
    if (min != null && Number.isFinite(min) && max != null && Number.isFinite(max)) num = min + ' - ' + max;
    else if (min != null && Number.isFinite(min)) num = 'from ' + min;
    else if (max != null && Number.isFinite(max)) num = 'up to ' + max;
  }
  return [cur, num, v.unitText || baseSalary.unitText || ''].filter(Boolean).join(' ').trim().slice(0, 120);
}

function firstMeta(html, names) {
  for (const name of names) {
    const re1 = new RegExp('<meta[^>]+(?:property|name)=["\']' + name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&') + '["\'][^>]*>', 'i');
    const tag = (html.match(re1) || [])[0];
    if (tag) {
      const cm = tag.match(/content=["']([^"']*)["']/i);
      if (cm && cm[1].trim()) return decodeHtml(cm[1]).trim();
    }
  }
  return '';
}

function structuredPosting(src) {
  const scripts = [];
  const scriptRe = /<script\b[^>]*type=["']application\/ld\+json["'][^>]*>([\s\S]*?)<\/script\s*>/gi;
  let m;
  while ((m = scriptRe.exec(src)) !== null) scripts.push(m[1].trim());
  let posting = null;
  for (const raw of scripts) {
    try {
      const parsed = JSON.parse(raw.replace(/^\uFEFF/, ''));
      posting = findJobPosting(parsed, 0);
      if (posting) break;
    } catch (_) { /* try next block */ }
  }
  return posting;
}

function parseJobPostingHtml(html, pageUrl) {
  const src = String(html || '');
  const warnings = [];
  const posting = structuredPosting(src);
  const page = safeHttpUrl(pageUrl) || '';
  if (posting) {
    const title = cleanText(posting.title, 180);
    const org = posting.hiringOrganization;
    const company = cleanText(typeof org === 'string' ? org : (org && (org.name || org.legalName)), 140);
    const loc = jsonLdLocation(posting.jobLocation);
    const remote = /TELECOMMUTE|REMOTE/i.test(String(posting.jobLocationType || '')) || /remote/i.test(loc);
    let desc = stripHtml(posting.description || '');
    if (!desc) desc = stripHtml(posting.responsibilities || '');
    let applyUrl = safeHttpUrl(posting.url || posting.sameAs || page, page) || page;
    // Many postings keep the page URL as canonical; use it unless posting.url is clearly a different direct URL.
    if (!posting.url && !posting.sameAs) applyUrl = page;
    const tags = [].concat(posting.occupationalCategory || [], posting.skills || [], posting.industry || []).map(String).map(function (t) { return cleanText(t, 40); }).filter(Boolean).slice(0, 12);
    if (!title || !desc) warnings.push('Structured job data was incomplete; review the imported title and description.');
    const job = baseJob('manual', {
      id: hashId('manual', applyUrl || page),
      title: title || 'Imported job', company: company || 'Unknown company', location: loc || (remote ? 'Remote' : 'Not specified'),
      remote: remote, url: applyUrl, applicationUrl: applyUrl, description: desc, tags: tags,
      publishedAt: toIso(posting.datePosted), employmentType: arrayOfStrings(posting.employmentType).join(', '),
      salary: salaryFromJsonLd(posting.baseSalary)
    });
    job.pageUrl = page;
    return { job: job, extraction: { method: 'jsonld', warnings: warnings } };
  }

  // Fallback: metadata + visible body text. This is intentionally labelled as guessed.
  const bodyMatch = src.match(/<body\b[^>]*>([\s\S]*?)<\/body\s*>/i);
  const mainMatch = src.match(/<(main|article)\b[^>]*>([\s\S]*?)<\/\1\s*>/i);
  const visible = stripHtml(mainMatch ? mainMatch[2] : (bodyMatch ? bodyMatch[1] : src));
  const h1Raw = (src.match(/<h1\b[^>]*>([\s\S]*?)<\/h1\s*>/i) || [])[1] || '';
  const titleTagRaw = (src.match(/<title\b[^>]*>([\s\S]*?)<\/title\s*>/i) || [])[1] || '';
  const titleGuess = firstMeta(src, ['og:title', 'twitter:title']) || decodeHtml(h1Raw.replace(/<[^>]*>/g, ' ')) || decodeHtml(titleTagRaw.replace(/<[^>]*>/g, ' '));
  const title = cleanText(titleGuess, 180);
  let host = '';
  try { host = new URL(page).hostname.replace(/^www\./, ''); } catch (_) { /* ignore */ }
  const company = cleanText(firstMeta(src, ['og:site_name']) || host, 140);
  const desc = cleanText(firstMeta(src, ['og:description', 'description']), 600) + (visible ? '\n\n' + visible.slice(0, 20000) : '');
  const locations = postedLocations(visible);
  const remote = /remote/i.test(visible.slice(0, 3000));
  warnings.push('No schema.org JobPosting data was found. Title, company, and description were guessed from page metadata; review them before matching.');
  const job = baseJob('manual', {
    id: hashId('manual', page), title: title || 'Imported job', company: company || 'Unknown company',
    location: remote ? 'Remote (check posting)' : locations.join(' / ') || 'Not specified', remote,
    url: page, applicationUrl: page, description: desc.trim(), tags: [], publishedAt: '', employmentType: '', salary: ''
  });
  job.pageUrl = page;
  return { job: job, extraction: { method: 'metadata', warnings: warnings } };
}

async function readResponseTextLimited(res, maxBytes) {
  const cl = res.headers && res.headers.get ? Number(res.headers.get('content-length')) : NaN;
  if (Number.isFinite(cl) && cl > maxBytes) throw Object.assign(new Error('The page is too large to import.'), { code: 'TOO_LARGE' });
  if (res.body && typeof res.body.getReader === 'function') {
    const reader = res.body.getReader();
    const chunks = [];
    let total = 0;
    while (true) {
      const r = await reader.read();
      if (r.done) break;
      total += r.value.byteLength;
      if (total > maxBytes) { try { await reader.cancel(); } catch (_) { /* ignore */ } throw Object.assign(new Error('The page is too large to import.'), { code: 'TOO_LARGE' }); }
      chunks.push(Buffer.from(r.value));
    }
    return Buffer.concat(chunks).toString('utf8');
  }
  return await res.text();
}

/* ------------------------- SSRF-safe pinned HTTP transport ---------------- */

function normalizeLookupResults(result) {
  const arr = Array.isArray(result) ? result : [result];
  return arr.map(function (a) {
    if (typeof a === 'string') return { address: a, family: net.isIP(a) };
    const address = a && a.address ? String(a.address) : '';
    const fam = a && (a.family === 4 || a.family === 6) ? a.family : net.isIP(address);
    return { address: address, family: fam };
  }).filter(function (a) { return a.address && (a.family === 4 || a.family === 6); });
}

/**
 * A dns.lookup-compatible function that re-checks every resolved address at
 * connection time and hands Node exactly one vetted address. Because the
 * check happens in the lookup used by the socket connection (not only in an
 * earlier pre-flight request), a hostname that changes from a public address
 * to 127.0.0.1 between checks (DNS rebinding) is refused before connecting.
 */
function createPinnedLookup(lookupImpl, isAllowedAddress) {
  const lookup = lookupImpl || function (h) { return dns.lookup(h, { all: true, verbatim: true }); };
  const allowed = isAllowedAddress || function (addr) { return !isPrivateIp(addr); };
  return function pinnedLookup(hostname, options, callback) {
    if (typeof options === 'function') { callback = options; options = {}; }
    const opts = options || {};
    Promise.resolve().then(function () {
      return lookup(hostname, { all: true, verbatim: true });
    }).then(function (result) {
      const list = normalizeLookupResults(result);
      if (!list.length) throw Object.assign(new Error('The hostname did not resolve to an address.'), { code: 'DNS_FAILED' });
      if (list.some(function (a) { return !allowed(a.address); })) {
        throw Object.assign(new Error('That hostname resolves to a private or local network address, which is blocked.'), { code: 'PRIVATE_ADDRESS' });
      }
      const family = opts.family === 4 || opts.family === 6 ? opts.family : 0;
      const candidates = family ? list.filter(function (a) { return a.family === family; }) : list;
      if (!candidates.length) throw Object.assign(new Error('The hostname has no address for the requested family.'), { code: 'DNS_FAILED' });
      if (opts.all) return callback(null, candidates);
      return callback(null, candidates[0].address, candidates[0].family);
    }).catch(function (err) { callback(err); });
  };
}

/**
 * Minimal fetch-compatible GET transport backed by Node's http/https modules.
 * It never follows redirects, pins the validated address for the socket, and
 * caps the response body. `options.isAllowedAddress` exists so tests can run
 * the transport against a loopback test server; production callers never set it.
 */
function createPinnedFetch(options) {
  const o = options || {};
  const allowed = o.isAllowedAddress || function (addr) { return !isPrivateIp(addr); };
  const pinnedLookup = createPinnedLookup(o.lookupImpl, allowed);
  const maxBytes = o.maxBytes || MAX_HTML_BYTES;
  return function pinnedFetch(urlString, init) {
    const opts = init || {};
    return new Promise(function (resolve, reject) {
      let u;
      try { u = new URL(urlString); } catch (err) { reject(err); return; }
      if (u.protocol !== 'http:' && u.protocol !== 'https:') { reject(Object.assign(new Error('Only http and https URLs are supported.'), { code: 'INVALID_URL' })); return; }
      const hostname = u.hostname.replace(/^\[|\]$/g, '');
      if (net.isIP(hostname) && !allowed(hostname)) {
        reject(Object.assign(new Error('Private, loopback, and link-local network addresses are blocked.'), { code: 'PRIVATE_ADDRESS' }));
        return;
      }
      const mod = u.protocol === 'https:' ? https : http;
      const headers = Object.assign({}, opts.headers || {}, { Host: u.host });
      const requestOptions = {
        protocol: u.protocol,
        hostname: hostname,
        port: u.port || (u.protocol === 'https:' ? 443 : 80),
        path: (u.pathname || '/') + (u.search || ''),
        method: opts.method || 'GET',
        headers: headers,
        lookup: pinnedLookup,
        autoSelectFamily: false,
        // One fresh connection per request: no pooled keep-alive socket can outlive
        // the vetted lookup or be reused for a different resolution.
        agent: false
      };
      if (u.protocol === 'https:' && !net.isIP(hostname)) requestOptions.servername = hostname;
      if (opts.signal) requestOptions.signal = opts.signal;
      let settled = false;
      let req;
      let abortListener = null;
      const detach = function () {
        if (opts.signal && abortListener) opts.signal.removeEventListener('abort', abortListener);
        abortListener = null;
      };
      // Settle the promise directly instead of waiting for an 'error' event from a
      // destroyed request/response: after response headers have arrived, destroying the
      // request does not reliably emit one, which used to leave the promise pending.
      const fail = function (err) {
        if (settled) return;
        settled = true;
        detach();
        if (req && !req.destroyed) req.destroy();
        reject(err);
      };
      const abortError = function () {
        return Object.assign(new Error('The request was aborted.'), { name: 'AbortError', code: 'ABORT_ERR' });
      };
      try { req = mod.request(requestOptions); }
      catch (err) { fail(err); return; }
      req.on('response', function (res) {
        const chunks = [];
        let total = 0;
        res.on('data', function (chunk) {
          if (settled) return;
          total += chunk.length;
          if (total > maxBytes) {
            fail(Object.assign(new Error('The page is too large to import.'), { code: 'TOO_LARGE' }));
            return;
          }
          chunks.push(chunk);
        });
        res.on('error', fail);
        res.on('aborted', function () { fail(Object.assign(new Error('The response was interrupted.'), { code: 'FETCH_FAILED' })); });
        res.on('end', function () {
          if (settled) return;
          settled = true;
          detach();
          const body = Buffer.concat(chunks).toString('utf8');
          resolve({
            status: res.statusCode,
            ok: res.statusCode >= 200 && res.statusCode < 300,
            headers: {
              get: function (name) {
                const v = res.headers[String(name || '').toLowerCase()];
                return Array.isArray(v) ? v.join(', ') : (v == null ? null : String(v));
              }
            },
            text: async function () { return body; }
          });
        });
      });
      req.on('error', function (err) {
        // A destroy() issued by fail() can surface a secondary error; ignore it once settled.
        if (settled) return;
        fail(err);
      });
      if (opts.signal) {
        if (opts.signal.aborted) { fail(abortError()); return; }
        abortListener = function () { fail(abortError()); };
        opts.signal.addEventListener('abort', abortListener, { once: true });
      }
      req.end();
    });
  };
}

async function extractJobFromUrl(rawUrl, options) {
  const o = options || {};
  const timeoutMs = o.timeoutMs || DEFAULT_TIMEOUT_MS;
  const lookupImpl = o.lookupImpl;
  const fetchImpl = o.fetchImpl || createPinnedFetch({ lookupImpl: lookupImpl });
  let current;
  try { current = await assertPublicHttpUrl(rawUrl, lookupImpl); }
  catch (err) { return { ok: false, error: { code: err.code || 'INVALID_URL', message: String(err.message || err) } }; }

  const { signal, clear } = makeAbort(timeoutMs);
  try {
    let res = null;
    for (let hop = 0; hop < 5; hop++) {
      if (o.publicHttpsOnly && (current.protocol !== 'https:' || current.port)) {
        return {ok:false, error:{code:'INVALID_URL', message:'Public posting imports require HTTPS on the default port at every redirect.'}};
      }
      let r;
      try {
        r = await fetchImpl(current.href, {
          method: 'GET', redirect: 'manual', signal: signal,
          headers: { 'User-Agent': USER_AGENT, 'Accept': 'text/html,application/xhtml+xml;q=0.9,*/*;q=0.3' }
        });
      } catch (err) {
        if (err && err.name === 'AbortError') return { ok: false, error: { code: 'TIMEOUT', message: 'The job page took too long to respond. Paste the description manually if needed.' } };
        return { ok: false, error: { code: 'FETCH_FAILED', message: 'Could not fetch that job page (' + String(err && err.message || err) + '). Paste the description manually if needed.' } };
      }
      if (r.status >= 300 && r.status < 400) {
        const loc = r.headers.get('location');
        if (!loc) return { ok: false, error: { code: 'FETCH_FAILED', message: 'The job page returned a redirect without a destination.' } };
        const nextRaw = new URL(loc, current).href;
        try { current = await assertPublicHttpUrl(nextRaw, lookupImpl); }
        catch (err) { return { ok: false, error: { code: err.code || 'PRIVATE_ADDRESS', message: String(err.message || err) } }; }
        continue;
      }
      res = r;
      break;
    }
    if (!res) return { ok: false, error: { code: 'TOO_MANY_REDIRECTS', message: 'The job page redirected too many times.' } };
    if (!res.ok) {
      const msg = res.status === 401 || res.status === 403 || res.status === 429 || res.status === 451
        ? 'The site refused automated page fetching (HTTP ' + res.status + '). Many job sites block bots. Open the job page in your browser, then paste the title and description into the manual job form.'
        : 'The job page returned HTTP ' + res.status + '. Open it in your browser or paste the description manually.';
      return { ok: false, error: { code: 'FETCH_BLOCKED', message: msg, status: res.status } };
    }
    const ct = String(res.headers.get('content-type') || '').toLowerCase();
    if (ct && !/html|text\/plain/.test(ct)) {
      return { ok: false, error: { code: 'UNSUPPORTED_CONTENT', message: 'That URL did not return an HTML job page' + (ct ? ' (' + ct.split(';')[0] + ')' : '') + '. Paste the job description manually.' } };
    }
    const html = await readResponseTextLimited(res, MAX_HTML_BYTES);
    if (/<title[^>]*>\s*(just a moment|attention required|access denied|verify you are human)|cf-browser-verification|captcha-delivery/i.test(html) && stripHtml(html).length < 1200) {
      return { ok: false, error: { code: 'FETCH_BLOCKED', message: 'The site showed a bot-verification or CAPTCHA page. JobPilot does not bypass it. Open the page in your browser and paste the job description manually.' } };
    }
    const parsed = parseJobPostingHtml(html, current.href);
    if (!parsed.job.description || stripHtml(parsed.job.description).length < 40) {
      return { ok: false, error: { code: 'NOT_ENOUGH_TEXT', message: 'Not enough job text could be read from that page (it may require JavaScript or login). Paste the job description manually.' } };
    }
    return { ok: true, job: parsed.job, extraction: parsed.extraction };
  } catch (err) {
    if (err && (err.code === 'TOO_LARGE' || err.name === 'AbortError')) {
      return { ok: false, error: { code: err.code || 'TIMEOUT', message: err.code === 'TOO_LARGE' ? 'The job page is too large to import. Paste the description manually.' : 'The job page took too long to respond. Paste the description manually.' } };
    }
    return { ok: false, error: { code: 'EXTRACT_FAILED', message: 'Could not extract job details from that page. Paste the description manually.' } };
  } finally {
    clear();
  }
}

module.exports = {
  createJobsService,
  parseRemotive,
  parseArbeitnow,
  parseJobicy,
  parseDuckDuckGoLite,
  parseJobPostingHtml,
  extractJobFromUrl,
  assertPublicHttpUrl,
  createPinnedLookup,
  createPinnedFetch,
  isPrivateIp,
  stripHtml,
  decodeHtml,
  safeHttpUrl,
  baseJob,
  SOURCE_LABELS,
  DEFAULT_BASE_URLS
};
