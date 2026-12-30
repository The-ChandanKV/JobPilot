'use strict';

const { isBangaloreJob, isTechnicalTitle } = require('../jobpilot-career-desk/src/lib/jobpilot-policy.ts');
const { STRICT_SALARY_FLOOR_LPA } = require('../jobpilot-career-desk/src/lib/jobpilot-types.ts');

const HOUR = 3600000;
const CUTSHORT_CATEGORIES = ['startup', 'java', 'nodejs', 'python', 'aws', 'devops', 'data-engineering', 'sql'];
const SEARCH_TERMS = ['software engineer', 'data engineer', 'devops engineer', 'machine learning engineer',
  'backend developer', 'frontend developer', 'security engineer', 'QA engineer'];
const PORTALS = ['LinkedIn', 'Naukri', 'Indeed'];

function listingLink(value, domain) {
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' || url.username || url.password || url.port ||
        !(url.hostname === domain || url.hostname.endsWith('.' + domain))) return '';
    url.hash = '';
    return url.href;
  } catch { return ''; }
}

// Keep the board's visible annual range as evidence. Hidden values alone cannot
// prove a minimum for "up to", estimated or undisclosed offers.
function cutshortPay(job) {
  const text = job.salaryRangeText;
  const range = job.salaryRange;
  if (range?.currency !== 'INR' || typeof text !== 'string') return '';
  const match = text.match(/^₹\s*(\d+(?:\.\d+)?)L\s*[-–]\s*₹\s*(\d+(?:\.\d+)?)L\s*\/\s*yr(?:\s*\(ESOP available\))?$/i);
  // The board distinguishes display bounds from its internal search bounds.
  // Verify the visible text. A wider search range crossing the cutoff needs
  // separate confirmation from the posting's published salary below.
  const low = range.minVanity ?? range.min;
  const high = range.maxVanity ?? range.max;
  if (!match || Math.round(Number(match[1]) * 100000) !== low ||
      Math.round(Number(match[2]) * 100000) !== high || high < low ||
      !Number.isFinite(range.min) || low <= STRICT_SALARY_FLOOR_LPA * 100000 ||
      range.min > low || range.max !== high) return '';
  return match[1] + ' - ' + match[2] + ' LPA';
}

function cutshortPage(html, { baseJob, stripHtml }) {
  const data = /<script\b[^>]*\bid=["']__NEXT_DATA__["'][^>]*>([\s\S]*?)<\/script>/i.exec(html);
  const queries = data && JSON.parse(data[1]).props?.pageProps?.dehydratedState?.queries;
  const entries = queries?.find(query => Array.isArray(query.state?.data?.data?.pageData?.jobs))?.state.data.data.pageData.jobs;
  if (!entries) throw new Error('Listing data missing');
  const jobs = [];
  for (const j of entries) {
    if (!j?._id || !j.headline || j.remoteType !== 'remote_not_okay' ||
        !Array.isArray(j.locations) || j.locations.length !== 1 || !isBangaloreJob({location: j.locations[0]})) continue;
    const url = listingLink(j.publicUrl, 'cutshort.io');
    const published = Date.parse(j.jobFactSummary?.postedDate);
    const expiresAt = published + 90 * 24 * HOUR;
    if (!url.startsWith('https://cutshort.io/job/') || !Number.isFinite(published) ||
        expiresAt <= Date.now() || published > Date.now()) continue;
    const salary = cutshortPay(j);
    if (!salary) continue;
    const job = baseJob('Cutshort', {
      id: 'cutshort:' + j._id, title: j.headline, company: j.jobFactSummary?.companyName || j.companyDetails?.name,
      location: j.locationsText || j.locations[0], url, salary,
      description: stripHtml(j.sanitizedComment), publishedAt: new Date(published).toISOString(),
      tags: Array.isArray(j.allSkills) ? j.allSkills : [], employmentType: j.roleTypes?.[0]
    });
    if (isBangaloreJob(job) && isTechnicalTitle(job.title)) {
      const minimumYears = j.expRange?.minVanity ?? j.expRange?.min;
      if (Number.isFinite(minimumYears)) job.minimumYears = minimumYears;
      jobs.push({ job: { ...job, expiresAt }, range: j.salaryRange });
    }
  }
  return jobs;
}

async function cutshort(tools) {
  const categories = [...CUTSHORT_CATEGORIES];
  const jobs = new Map();
  let successes = 0;
  const deadline = Date.now() + 16000;
  async function load() {
    while (categories.length && Date.now() < deadline) {
      const url = 'https://cutshort.io/jobs/' + categories.shift() + '-jobs-in-bangalore-bengaluru';
      try {
        const html = await tools.read(url, Math.min(6000, deadline - Date.now()));
        for (const entry of cutshortPage(html, tools)) jobs.set(entry.job.id, entry);
        successes++;
      } catch { /* One missing category must not hide other listings. */ }
    }
  }
  await Promise.all([load(), load()]);
  if (!successes) throw new Error('Cutshort unavailable');
  const verified = [];
  const pending = [];
  for (const entry of jobs.values()) {
    if (entry.range.min > STRICT_SALARY_FLOOR_LPA * 100000) verified.push(entry.job);
    else pending.push(entry);
  }
  async function confirm() {
    while (pending.length && Date.now() < deadline) {
      const { job, range } = pending.shift();
      try {
        const posting = tools.structuredPosting(await tools.read(job.url, Math.min(4000, deadline - Date.now())));
        const salary = posting?.baseSalary;
        const ends = Date.parse(posting?.validThrough);
        if (salary?.currency !== 'INR' || salary.value?.unitText !== 'YEAR' ||
            salary.value.minValue !== range.minVanity || salary.value.maxValue !== range.max ||
            'cutshort:' + posting.identifier?.value !== job.id || !Number.isFinite(ends) || ends <= Date.now() ||
            !isBangaloreJob({ location: tools.jsonLdLocation(posting.jobLocation), title: posting.title,
              remote: /TELECOMMUTE|REMOTE/i.test(posting.jobLocationType), description: tools.stripHtml(posting.description) })) continue;
        verified.push({ ...job, expiresAt: Math.min(job.expiresAt, ends) });
      } catch { /* Omit roles with unconfirmed salary or location. */ }
    }
  }
  await Promise.all([confirm(), confirm()]);
  return verified;
}

function postedPay(text) {
  if (typeof text !== 'string') return '';
  // LinkedIn repeats the annual unit after both ends of a rupee range.
  const annual = text.trim().match(/^₹\s*([\d,.]+)(L?)\s*\/\s*yr\s*[-–]\s*₹\s*([\d,.]+)\2\s*\/\s*yr$/i);
  if (!annual) return text;
  return 'INR ' + annual[1] + ' - ' + annual[3] + (annual[2] ? ' lakh per year' : ' per year');
}

function portalJob(name, j, { baseJob, stripHtml }) {
  if (!j?.job_id || !j.title || !j.company_name || !j.location || (j.country && !/^(?:IN|India)$/i.test(j.country))) return null;
  const url = listingLink(j.link, name.toLowerCase() + '.com');
  const remote = j.is_remote || j.remote || /remote|work from home/i.test(j.work_arrangement || j.workplace_type || '');
  const salary = j.salary;
  if (!url || remote || j.is_salary_estimated || salary?.is_estimated || salary?.estimated ||
      (j.city && !isBangaloreJob({location:j.city}))) return null;
  const pay = postedPay(typeof salary === 'string' ? salary : salary?.text || j.salary_range?.text || '');
  if (/estimat|approx|up\s*to|indicative/i.test(pay)) return null;
  const job = baseJob(name, {
    id: name.toLowerCase() + ':' + j.job_id, title: j.title, company: j.company_name,
    location: j.location, url, salary: pay, publishedAt: j.date,
    tags: Array.isArray(j.skills) ? j.skills : [],
    employmentType: j.employment_type || j.job_types?.[0],
    description: stripHtml(j.description || (Array.isArray(j.skills) ? j.skills.join(', ') : ''))
  });
  if (Number.isFinite(j.experience?.min)) job.minimumYears = j.experience.min;
  return isBangaloreJob(job) && isTechnicalTitle(job.title) ? job : null;
}

async function searchPortal(name, q, key, tools) {
  const request = async params => {
    const url = 'https://www.searchapi.io/api/v1/search?' + new URLSearchParams(params);
    const json = JSON.parse(await tools.read(url, 9000, { Authorization: 'Bearer ' + key }));
    if (json.error || (json.search_metadata?.status && json.search_metadata.status !== 'Success')) throw new Error('Search failed');
    return json;
  };
  const params = { engine: name.toLowerCase() + '_jobs', q, location: 'Bengaluru, Karnataka, India' };
  if (name === 'Naukri') Object.assign(params, {
    location: 'bangalore', sort_by: 'date', salary_range: '15to25,25to50,50to75,75to100,100to500,501'
  });
  if (name === 'Indeed') Object.assign(params, { gl: 'in', location: 'Bengaluru, Karnataka' });
  const { jobs } = await request(params);
  if (!Array.isArray(jobs)) throw new Error('Listings missing');
  const local = jobs.map(j => portalJob(name, j, tools)).filter(Boolean);
  if (name !== 'LinkedIn') return local;

  // LinkedIn search cards often omit compensation. Limit detail lookups even
  // for long results pages and never send a profile, credential or form to a board.
  const complete = local.filter(job => job.salary);
  const ids = local.filter(job => !job.salary).slice(0, 2).map(job => job.id.slice('linkedin:'.length));
  const details = await Promise.allSettled(ids.map(async id => {
    const { job } = await request({ engine: 'linkedin_job_details', job_id: id });
    if (String(job?.job_id) !== id) throw new Error('Job ID mismatch');
    return portalJob(name, job, tools);
  }));
  if (!complete.length && details.length && details.every(r => r.status === 'rejected')) throw new Error('Details unavailable');
  return complete.concat(details.flatMap(r => r.value || []));
}

function createPortals(tools, initialKey) {
  let key = initialKey?.trim() || '';
  let round = 0;
  const cache = new Map();
  function cached(name, interval, load) {
    const existing = cache.get(name);
    if (existing && existing.until > Date.now()) return existing.pending;
    const pending = load();
    cache.set(name, { until: Date.now() + interval, pending });
    return pending;
  }
  function configure(value) {
    if (value === key) return;
    key = value;
    for (const name of PORTALS) cache.delete(name);
    round = 0;
  }
  function feeds() {
    const result = new Map([['Cutshort', () => cached('Cutshort', 6 * HOUR, () => cutshort(tools))]]);
    if (!key) return result;
    const previous = cache.get('LinkedIn');
    if (previous && previous.until <= Date.now()) round++;
    const q = SEARCH_TERMS[round % SEARCH_TERMS.length];
    for (const name of PORTALS) {
      result.set(name, () => cached(name, 6 * HOUR, () => searchPortal(name, q, key, tools)));
    }
    return result;
  }
  return { feeds, configure, configured: () => Boolean(key) };
}

module.exports = { createPortals, cutshortPage, portalJob };
