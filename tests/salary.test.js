'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const Salary = require('../public/salary.js');
const Jobs = require('../lib/jobs.js');
const Pay = require('../lib/pay.js');

const job = function (salary, extra) {
  return Object.assign({ title: 'Senior Backend Engineer', location: 'Remote', description: 'Build reliable services.' }, { salary: salary }, extra || {});
};

test('threshold is strictly above INR 15 LPA (INR 1,500,000 per year)', () => {
  assert.equal(Salary.THRESHOLD_LPA, 15);
  assert.equal(Salary.THRESHOLD_INR, 1500000);
});

test('posted pay BELOW threshold is ineligible and excluded', () => {
  for (const text of ['INR 12 LPA', '₹12,00,000 per annum', '₹1,20,000 per month', 'INR 8 - 12 lakh per annum', 'up to INR 14 LPA']) {
    const r = Salary.assessCompensation(job(text));
    assert.equal(r.status, 'ineligible', text);
    assert.equal(r.excludedByRule, true, text);
    assert.equal(r.canProceed, false, text);
    assert.equal(r.decision, 'excluded', text);
  }
});

test('posted pay EXACTLY at threshold is ineligible (not above)', () => {
  for (const text of ['INR 15 LPA', '₹15,00,000 per year', 'INR 15 lakh per annum', 'INR 1.25 lakh per month']) {
    const r = Salary.assessCompensation(job(text));
    assert.equal(r.status, 'ineligible', text);
    assert.equal(r.excludedByRule, true, text);
    assert.equal(r.canProceed, false, text);
    assert.match(r.summary, /at or below ₹15 LPA/i, text);
  }
  // User review can never unlock an explicitly at/below-threshold posting.
  const reviewed = Salary.assessCompensation(job('INR 15 LPA'), { reviewed: true });
  assert.equal(reviewed.status, 'ineligible');
  assert.equal(reviewed.canProceed, false);
  assert.equal(reviewed.decision, 'excluded');
});

test('posted pay ABOVE threshold is eligible and can proceed', () => {
  for (const text of ['INR 15.01 LPA', 'INR 16 LPA', '₹16,00,000 per year', '₹1.4 lakh per month', 'From INR 16 LPA', '₹1.2 crore per annum']) {
    const r = Salary.assessCompensation(job(text));
    assert.equal(r.status, 'eligible', text);
    assert.equal(r.canProceed, true, text);
    assert.equal(r.decision, 'auto', text);
    assert.equal(r.excludedByRule, false, text);
    assert.ok(r.converted.lowLpa > 15, text + ' conservative LPA should exceed 15, got ' + r.converted.lowLpa);
  }
});

test('posted ranges: clearly above, clearly below, and ambiguous ranges are distinguished', () => {
  const above = Salary.assessCompensation(job('INR 18 - 24 LPA'));
  assert.equal(above.status, 'eligible');
  assert.equal(above.parsed.kind, 'range');
  assert.equal(above.canProceed, true);
  assert.equal(above.converted.lowLpa, 18);
  assert.equal(above.converted.highLpa, 24);

  const below = Salary.assessCompensation(job('INR 8 - 12 LPA'));
  assert.equal(below.status, 'ineligible');
  assert.equal(below.canProceed, false);

  const topAtThreshold = Salary.assessCompensation(job('INR 10 - 15 LPA'));
  assert.equal(topAtThreshold.status, 'ineligible');
  assert.equal(topAtThreshold.converted.highLpa, 15);

  const straddle = Salary.assessCompensation(job('INR 10 - 20 LPA'));
  assert.equal(straddle.status, 'uncertain');
  assert.equal(straddle.canProceed, false);
  assert.equal(straddle.decision, 'needs-review');
  assert.match(straddle.summary, /straddles the threshold/i);
  assert.ok(straddle.ambiguities.some((a) => /spans values at\/below and above/i.test(a)));

  // Lower bound equal to threshold and upper above: still NOT guaranteed eligible.
  const startsAtThreshold = Salary.assessCompensation(job('₹15–20 LPA'));
  assert.equal(startsAtThreshold.status, 'uncertain');
  assert.equal(startsAtThreshold.canProceed, false);
  assert.equal(startsAtThreshold.decision, 'needs-review');

  // A range whose conservative lower bound is above threshold is not uncertain just because a range was posted.
  const usdClear = Salary.assessCompensation(job('USD 120,000 - 150,000 per year'));
  assert.equal(usdClear.status, 'eligible');
  assert.equal(usdClear.canProceed, true);
  assert.ok(usdClear.converted.lowLpa > 100);
});

test('ambiguous/uncertain pay requires explicit user review and is never labelled guaranteed eligible', () => {
  const r = Salary.assessCompensation(job('INR 10 - 20 LPA'));
  assert.equal(r.status, 'uncertain');
  assert.equal(r.canProceed, false);
  const reviewed = Salary.assessCompensation(job('INR 10 - 20 LPA'), { reviewed: true, payNote: 'Recruiter confirmed offers start at 18 LPA' });
  assert.equal(reviewed.status, 'uncertain', 'status stays uncertain after review');
  assert.equal(reviewed.decision, 'user-reviewed');
  assert.equal(reviewed.canProceed, true);
  assert.notEqual(reviewed.status, 'eligible');
  assert.match(reviewed.summary, /straddles the threshold/i);
});

test('uplift-only ranges ("up to", "from") do not establish guaranteed eligibility', () => {
  const upToHigh = Salary.assessCompensation(job('up to INR 24 LPA'));
  assert.equal(upToHigh.status, 'uncertain');
  assert.equal(upToHigh.canProceed, false);
  assert.match(upToHigh.summary, /only an upper limit/i);

  const upToLow = Salary.assessCompensation(job('up to INR 14 LPA'));
  assert.equal(upToLow.status, 'ineligible');
  assert.equal(upToLow.canProceed, false);

  const fromHigh = Salary.assessCompensation(job('from INR 16 LPA'));
  assert.equal(fromHigh.status, 'eligible');
  const fromLow = Salary.assessCompensation(job('from INR 14 LPA'));
  assert.equal(fromLow.status, 'uncertain');
  assert.equal(fromLow.canProceed, false);
});

test('UNSPECIFIED pay: no salary evidence stays unknown, no number is invented, user review is required', () => {
  const j = job('', { location: 'Remote (US)', title: 'Senior Python Platform Engineer', description: 'Competitive salary and equity. Great benefits.' });
  const r = Salary.assessCompensation(j);
  assert.equal(r.status, 'unknown');
  assert.equal(r.canProceed, false);
  assert.equal(r.reviewRequired, true);
  assert.equal(r.reviewed, false);
  assert.equal(r.decision, 'needs-review');
  assert.equal(r.parsed, null);
  assert.equal(r.converted, null);
  assert.match(r.summary, /will not guess/i);
  assert.ok(r.evidence.some((e) => /No external salary database was queried and no number was guessed/i.test(e.detail)));

  const reviewed = Salary.assessCompensation(j, { reviewed: true });
  assert.equal(reviewed.status, 'unknown', 'user review does not fabricate posted pay');
  assert.equal(reviewed.canProceed, true);
  assert.equal(reviewed.decision, 'user-reviewed');

  const competitive = Salary.assessCompensation(job('Competitive salary'));
  assert.equal(competitive.status, 'unknown');
  assert.equal(competitive.canProceed, false);

  const noCurrency = Salary.assessCompensation(job('120000'));
  assert.equal(noCurrency.status, 'uncertain');
  assert.equal(noCurrency.canProceed, false);
  assert.ok(noCurrency.ambiguities.some((a) => /no recognizable currency|cannot be converted/i.test(a)));
});

test('missing salary field but pay stated in the job description is found and used as evidence', () => {
  const desc = 'About the team. We build data tools.\nThe base salary range for this position is USD 140,000 - USD 170,000 per year, plus equity and benefits.';
  const r = Salary.assessCompensation(job('', { description: desc }));
  assert.equal(r.posted.source, 'description');
  assert.equal(r.status, 'eligible');
  assert.equal(r.canProceed, true);
  assert.ok(r.evidence.some((e) => e.source === 'description' && /base salary range/i.test(e.detail)));
  assert.ok(r.assumptions.some((a) => /bonuses, equity, and benefits are excluded/i.test(a)));
});

test('user-entered pay overrides missing/ambiguous posted pay and is labelled as user evidence', () => {
  const r = Salary.assessCompensation(job(''), { payText: 'INR 18 LPA', paySource: 'user' });
  assert.equal(r.status, 'eligible');
  assert.equal(r.posted.source, 'user');
  assert.equal(r.posted.sourceLabel, 'Pay text entered/confirmed by you');
  assert.equal(r.canProceed, true);
  // A user-entered figure at/below threshold is still excluded.
  const low = Salary.assessCompensation(job(''), { payText: 'INR 14 LPA' });
  assert.equal(low.status, 'ineligible');
  assert.equal(low.canProceed, false);
});

test('normalizes currencies, units, and periods carefully', () => {
  const hourlyAbove = Salary.assessCompensation(job('USD 50 per hour'));
  assert.equal(hourlyAbove.parsed.period, 'hour');
  assert.equal(hourlyAbove.status, 'eligible');
  assert.ok(hourlyAbove.converted.lowLpa > 90);

  const hourlyBelow = Salary.assessCompensation(job('USD 7 per hour'));
  assert.equal(hourlyBelow.status, 'ineligible');

  const monthly = Salary.assessCompensation(job('₹1,20,000 per month'));
  assert.equal(monthly.parsed.period, 'month');
  assert.equal(monthly.status, 'ineligible');
  assert.equal(monthly.converted.highLpa, 14.4);

  const annualUsd = Salary.assessCompensation(job('USD 90,000 - 110,000 per year'));
  assert.equal(annualUsd.status, 'eligible');
  assert.equal(annualUsd.parsed.currency, 'USD');
  assert.ok(annualUsd.converted.lowLpa > 80 && annualUsd.converted.highLpa > annualUsd.converted.lowLpa);

  const euro = Salary.assessCompensation(job('€70,000–€90,000 annually'));
  assert.equal(euro.parsed.currency, 'EUR');
  assert.equal(euro.status, 'eligible');

  const cad = Salary.assessCompensation(job('$120,000 per year', { location: 'Toronto, Canada' }));
  assert.equal(cad.parsed.currency, 'CAD');
  assert.ok(cad.assumptions.some((a) => /read as CAD/i.test(a)));
  assert.equal(cad.status, 'eligible');

  const defaultDollar = Salary.assessCompensation(job('$120,000 per year', { location: 'Remote' }));
  assert.equal(defaultDollar.parsed.currency, 'USD');
  assert.ok(defaultDollar.assumptions.some((a) => /could mean several currencies/i.test(a)));

  const bigUnit = Salary.assessCompensation(job('USD 1.2 million per year'));
  assert.equal(bigUnit.converted.lowLpa > 100, true);
  assert.equal(bigUnit.status, 'eligible');

  const attachedK = Salary.assessCompensation(job('120-150k USD'));
  assert.equal(attachedK.parsed.kind, 'range');
  assert.equal(attachedK.converted, null);
  assert.equal(attachedK.status, 'uncertain'); // no pay period

  const bareRange = Salary.assessCompensation(job('INR 10-20 LPA'));
  assert.equal(bareRange.converted.lowLpa, 10, 'trailing LPA applies to both ends of the range');
  assert.equal(bareRange.converted.highLpa, 20);
});

test('FX uncertainty band: near-threshold foreign currency is uncertain, not guaranteed eligible', () => {
  // USD 16,000/yr converts to about 14.87 LPA at the reference rate; optimistic bound reaches just over 15 LPA.
  const near = Salary.assessCompensation(job('USD 16,000 per year'));
  assert.equal(near.status, 'uncertain');
  assert.equal(near.canProceed, false);
  assert.ok(near.converted.lowLpa < 15 && near.converted.highLpa > 15);
  assert.match(near.summary, /FX uncertainty band/i);

  const clear = Salary.assessCompensation(job('USD 17,000 per year'));
  assert.equal(clear.status, 'eligible');
  assert.ok(clear.converted.lowLpa > 15);
});

test('salary field "USD 80000 100000" from Jobicy is parsed as a range', () => {
  const jobs = Jobs.parseJobicy({ jobs: [{
    id: 7, url: 'https://example.test/job/7', jobTitle: 'Platform Engineer', companyName: 'Synthetic Co',
    jobGeo: 'Remote', jobDescription: '<p>Build things.</p>', jobTags: ['Python'], pubDate: '2026-01-01',
    salaryCurrency: 'USD', salaryMin: 80000, salaryMax: 100000
  }] }, 5);
  assert.equal(jobs.length, 1);
  assert.equal(jobs[0].salary, 'USD 80000 100000');
  const pay = Salary.assessCompensation(jobs[0]);
  assert.equal(pay.parsed.kind, 'range');
  assert.equal(pay.status, 'uncertain'); // no pay period
});

test('JSON-LD salary extraction handles min/max + unitText and produces a gated job', () => {
  const html = '<html><head><script type="application/ld+json">' + JSON.stringify({
    '@context': 'https://schema.org', '@type': 'JobPosting', title: 'Data Engineer',
    description: '<p>Build pipelines with Python and SQL for our analytics team.</p>',
    datePosted: '2026-01-02', hiringOrganization: { '@type': 'Organization', name: 'Synthetic Labs' },
    jobLocation: { '@type': 'Place', address: { addressLocality: 'Pune', addressRegion: 'MH', addressCountry: 'IN' } },
    baseSalary: { '@type': 'MonetaryAmount', currency: 'INR', value: { '@type': 'QuantitativeValue', minValue: 1800000, maxValue: 2400000, unitText: 'YEAR' } }
  }) + '</script></head><body></body></html>';
  const parsed = Jobs.parseJobPostingHtml(html, 'https://example.test/jobs/data-engineer');
  assert.equal(parsed.extraction.method, 'jsonld');
  assert.equal(parsed.job.salary, 'INR 1800000 - 2400000 YEAR');
  const pay = Salary.assessCompensation(parsed.job);
  assert.equal(pay.status, 'eligible');
  assert.equal(pay.converted.lowLpa, 18);
  assert.equal(pay.converted.highLpa, 24);
});

test('server-side annotation separates excluded jobs from active results', () => {
  const annotated = Pay.annotateJobs([
    { id: 'low', title: 'Engineer', salary: 'INR 12 LPA', description: '' },
    { id: 'equal', title: 'Engineer', salary: 'INR 15 LPA', description: '' },
    { id: 'above', title: 'Engineer', salary: 'INR 18 LPA', description: '' },
    { id: 'missing', title: 'Engineer', salary: '', description: 'No pay listed.' }
  ]);
  assert.deepEqual(annotated.active.map((j) => j.id), ['above', 'missing']);
  assert.deepEqual(annotated.excludedByPay.map((j) => j.id), ['low', 'equal']);
  assert.equal(annotated.active[0].pay.status, 'eligible');
  assert.equal(annotated.active[1].pay.status, 'unknown');
  assert.equal(annotated.excludedByPay[1].pay.canProceed, false);
});
