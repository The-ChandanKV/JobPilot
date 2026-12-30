'use strict';

const { isBangaloreJob, isTechnicalTitle } = require('../jobpilot-career-desk/src/lib/jobpilot-policy.ts');
const { jobMinimumYears } = require('../jobpilot-career-desk/src/lib/experience.ts');

// Public, source-attributed data behind jobs.kelvanic.com. Read the complete
// edition once, so salary evidence and requirements come from the same record.
const SNAPSHOT = 'https://raw.githubusercontent.com/YellowFoxH4XOR/job-board/main/day.json';
const DAY = 86400000;
const boards = [
  ['linkedin', 'LinkedIn', /^(?:(?:in|www)\.)?linkedin\.com$/, /^\/jobs\/view\/(?:[\w-]+-)?\d+\/?$/],
  ['naukri', 'Naukri', /^(?:www\.)?naukri\.com$/, /^\/job-listings-[\w-]+\/?$/i],
  ['indeed', 'Indeed', /^(?:(?:in|www)\.)?indeed\.com$/, /^\/viewjob\/?$/],
  ['weekday', 'Weekday', /^jobs\.weekday\.works$/, /^\/[\w.-]+\/?$/],
  ['wellfound', 'Wellfound', /^(?:www\.)?wellfound\.com$/, /^\/jobs\/\d+[\w-]*\/?$/],
];

function originalPosting(value, board) {
  try {
    const url = new URL(value);
    if (url.protocol !== 'https:' || url.username || url.password || url.port ||
        !board[2].test(url.hostname) || !board[3].test(url.pathname)) return '';
    const key = url.searchParams.get('jk');
    url.search = '';
    url.hash = '';
    if (board[0] === 'indeed') {
      if (!key || !/^[a-z0-9]{6,40}$/i.test(key)) return '';
      url.searchParams.set('jk', key);
    }
    return url.href;
  } catch { return ''; }
}

// The feed contains both annual structured pay and empty salary objects.
// Do not infer a unit, an annual minimum, or a currency from a title.
function annualPay(pay) {
  if (!pay || pay.currency !== 'INR' || pay.estimated || pay.is_estimated ||
      /estimate|approx|up to/i.test([pay.source, pay.text, pay.type].join(' '))) return '';
  const annual = pay.value?.unitText === 'YEAR';
  if (!annual && pay.period !== 'yearly') return '';
  const low = annual ? pay.value.minValue : pay.min;
  const high = annual ? pay.value.maxValue : pay.max;
  if (!Number.isFinite(low) || !Number.isFinite(high) || low <= 0 || high < low) return '';
  return 'INR ' + low + ' - ' + high + ' per year';
}

// Indeed sometimes provides only a state in the location field. Accept a city
// from the actual workplace statement, never from a company address or tag.
function workplace(row, description) {
  const location = row.location.replaceAll(';', ',');
  const otherCity = /\b(?:Chennai|Pune|Delhi|Mumbai|Hyderabad|Gurugram|Gurgaon|Noida|Mysore|Mysuru|Kolkata|Ahmedabad|Kochi|Chandigarh|London|Dubai)\b/i;
  if (otherCity.test(row.title) || /\b(?:pan[- ]india|anywhere|remote|WFH|work from home)\b/i.test(description) ||
      /\b(?:Bengaluru|Bangalore)\s*(?:\/|&|\bor\b|\band\b)\s*(?!on[- ]?site\b)[A-Za-z]/i.test(description)) return '';
  const statements = Array.from(description.matchAll(/\b(?:work |job |office )?locations?\s*[:|–-]\s*([^.\n|]{1,110})/gi), m => m[1]);
  if (statements.some(line => otherCity.test(line) || /^(?:multiple|flexible|India\b)/i.test(line))) return '';
  if (isBangaloreJob({location})) return location;
  if (row.sources[0]?.source_id !== 'indeed' || !/^(?:KA|Karnataka), India$/i.test(location)) return '';
  const city = /^(?:Bengaluru|Bangalore)(?:,\s*(?:Karnataka|India))?(?:,\s*India)?(?:$|\s*(?:\(|[-–·]|Work Mode\b|Experience\b|Employment Type\b|Full[- ]time\b))/i;
  const office = /\b(?:on[- ]site|in[- ]office)\s+(?:role|position|job)\s+(?:based )?(?:on|in|at)\s+[^.;|/\n]{0,70}\b(?:Bengaluru|Bangalore)\b\s*(?:[.;|]|$)/i;
  const stated = statements.filter(s => !/^in person\b/i.test(s));
  if (stated.some(s => !city.test(s.trim())) || otherCity.test(description)) return '';
  return stated.length || office.test(description) ? 'Bengaluru, Karnataka, India' : '';
}

function convert(row, board, baseJob, now, expiry) {
  if (row.status !== 'listed' || typeof row.title !== 'string' || typeof row.company !== 'string' ||
      !row.company.trim() || !isTechnicalTitle(row.title) || typeof row.location !== 'string' ||
      row.workplace_type === 'remote' || row.remote_scope || row.remote || row.is_remote) return;
  const description = typeof row.description === 'string' ? row.description.normalize('NFKC').replace(/\*{2}/g, '') : '';
  const location = workplace(row, description);
  if (!isBangaloreJob({ location, title: row.title, description, workMode: row.workplace_type })) return;
  const link = originalPosting(row.url, board);
  if (!link || !row.sources.some(s => s?.source_id === board[0] && originalPosting(s.url, board) === link)) return;
  const posted = Date.parse(row.posted_at || row.first_seen_at);
  const until = row.valid_through ? Date.parse(row.valid_through) : Infinity;
  const expiresAt = Math.min(expiry, posted + 90 * DAY, until);
  if (!Number.isFinite(expiresAt) || posted > now || expiresAt <= now) return;
  const experience = typeof row.experience === 'string' ? row.experience.trim() : '';
  const years = jobMinimumYears({title: '', description: 'Experience: ' + experience});
  const required = jobMinimumYears({title: row.title, description});
  const minimumYears = years === undefined ? required : Math.max(years, required ?? 0);
  const tags = Array.isArray(row.skills) ? row.skills.filter(t => typeof t === 'string').slice(0,20) : [];
  const salary = annualPay(row.salary);
  const job = baseJob(board[1], {
    title: row.title, company: row.company, location, url: link, tags,
    salary, publishedAt: new Date(posted).toISOString(),
    description: [experience && 'Experience: ' + experience, description, !description && tags.join(', ')].filter(Boolean).join('\n'),
    employmentType: row.employment_type,
  });
  return { ...job, dailyListing: true, sourceLabel: board[1] + ' · Broadsheet', minimumYears, expiresAt };
}

function readEdition(raw, baseJob, now = Date.now()) {
  const data = JSON.parse(raw);
  const time = Date.parse(data?.collected_at);
  const expiry = time + 3 * DAY;
  if (data?.schema_version !== 1 || !Array.isArray(data.jobs) || !Array.isArray(data.sources) ||
      !Number.isFinite(time) || time > now || expiry <= now) throw Error('Daily job data unavailable or stale');
  const result = new Map();
  for (const board of boards) {
    const report = data.sources.find(s => s?.source?.id === board[0]);
    if (!report || !['partial', 'success', 'ok', 'complete'].includes(report.status)) continue;
    result.set(board[0], { board, jobs: [], checked: 0, report, date: data.date });
  }
  const seen = new Set();
  for (const row of data.jobs) {
    if (!Array.isArray(row?.sources)) continue;
    const feed = result.get(row.sources[0]?.source_id);
    if (!feed) continue;
    const job = convert(row, feed.board, baseJob, now, expiry);
    if (!job || seen.has(job.url)) continue;
    seen.add(job.url);
    feed.checked++;
    // Some snapshots include similar-job cards in the description. A pay
    // figure in those cards is not evidence for the original posting.
    if (job.salary) feed.jobs.push(job);
  }
  return result;
}

function dailyFeeds(tools) {
  let nextCheck = 0;
  let pending;
  function load() {
    if (pending && Date.now() < nextCheck) return pending;
    nextCheck = Date.now() + 12 * 3600000;
    pending = tools.readSnapshot(SNAPSHOT).then(text => readEdition(text, tools.baseJob))
      .catch(error => { nextCheck = 0; throw error; });
    return pending;
  }
  return new Map(boards.map(([id, name]) => ['daily-' + id, async () => {
    const feed = (await load()).get(id);
    if (!feed) throw Error('No coverage for ' + name);
    const partial = feed.report.status === 'partial' || feed.report.complete === false;
    return { results: feed.jobs, count: feed.checked, label: name + ' · Broadsheet', partial, asOf: feed.date };
  }]));
}

module.exports = { dailyFeeds, readEdition, annualPay };
