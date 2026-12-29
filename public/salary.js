/*
 * JobPilot compensation gate: is a role's annual pay strictly above INR 15 LPA?
 *
 * This module never invents a salary. It parses pay that the job posting (or
 * the user) actually provided, normalizes units and currency, and reports:
 *   - eligible   : conservative converted annual pay is clearly > INR 15 LPA
 *   - ineligible : even the optimistic converted annual pay is <= INR 15 LPA
 *   - uncertain  : the posted evidence crosses or sits too near the threshold
 *   - unknown    : no usable pay evidence was posted
 * Uncertain/unknown roles can only proceed after explicit user review.
 *
 * Works in the browser (window.JobPilotSalary) and in Node tests.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.JobPilotSalary = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const THRESHOLD_INR = 1500000; // 15 lakh INR per year = INR 1,500,000
  const THRESHOLD_LPA = 15;
  const FX_BAND = 0.03; // ±3% uncertainty band around the reference rate
  const FX_REFERENCE = {
    date: '2026-12-27',
    source: 'exchangerate-api.com (open.er-api.com/v6/latest/INR), fetched 2026-12-27',
    note: 'Static reference rates bundled for offline, deterministic decisions. They are not live.',
    inrPerUnit: {
      INR: 1, USD: 92.9541, EUR: 99.3739, GBP: 118.7931, CAD: 64.7207, AUD: 60.5987,
      SGD: 71.4950, AED: 25.3100, CHF: 107.5731, JPY: 0.5738, CNY: 13.9063,
      HKD: 11.8502, NZD: 50.1379, SEK: 8.8533, PLN: 22.4714
    }
  };

  const PERIOD_MULTIPLIER = { hour: 2080, day: 260, week: 52, biweekly: 26, month: 12, year: 1 };
  const PERIOD_LABEL = {
    hour: 'per hour (annualized at 2,080 full-time hours)',
    day: 'per day (annualized at 260 working days)',
    week: 'per week (annualized at 52 weeks)',
    biweekly: 'every two weeks (annualized at 26 payments)',
    month: 'per month (annualized ×12)',
    year: 'per year'
  };

  const CURRENCY_ALIASES = [
    ['INR', /\b(?:INR|Rs\.?|rupees?)\b|₹/i], ['USD', /\b(?:USD|US\$)\b/i], ['EUR', /\bEUR\b|€/i],
    ['GBP', /\bGBP\b|£/i], ['CAD', /\b(?:CAD|C\$|CA\$)\b/i], ['AUD', /\b(?:AUD|A\$|AU\$)\b/i],
    ['SGD', /\b(?:SGD|S\$|SG\$)\b/i], ['AED', /\b(?:AED|Dhs?)\b/i], ['CHF', /\bCHF\b/i],
    ['JPY', /\bJPY\b|¥/i], ['CNY', /\b(?:CNY|RMB)\b/i], ['HKD', /\bHKD\b/i], ['NZD', /\bNZD\b/i],
    ['SEK', /\bSEK\b/i], ['PLN', /\bPLN\b/i]
  ];

  function clean(value, max) {
    return String(value == null ? '' : value).replace(/\s+/g, ' ').trim().slice(0, max || 500);
  }

  function round2(n) { return Math.round(n * 100) / 100; }
  function lpa(inr) { return round2(inr / 100000); }
  function inrText(inr) { return '₹' + Math.round(inr).toLocaleString('en-IN'); }

  function normalizeText(raw, location) {
    let s = String(raw == null ? '' : raw)
      .replace(/\u00a0|\u2007|\u202f/g, ' ')
      .replace(/[\u2012\u2013\u2014\u2015\u2212]/g, '-')
      .replace(/[₹]/g, ' INR ')
      .replace(/[€]/g, ' EUR ')
      .replace(/[£]/g, ' GBP ')
      .replace(/\s+/g, ' ')
      .trim();
    // "$" is ambiguous; resolve using the job location when it gives a clear signal.
    const loc = String(location || '');
    let dollar = 'USD';
    let dollarAmbiguous = false;
    if (/\$/.test(s)) {
      const locCan = loc.toLowerCase();
      if (/\b(canada|canadian|ontario|quebec|british columbia|alberta|toronto|vancouver|montreal|ottawa)\b/.test(locCan)) dollar = 'CAD';
      else if (/\b(australia|australian|sydney|melbourne|brisbane|perth)\b/.test(locCan)) dollar = 'AUD';
      else if (/\b(singapore)\b/.test(locCan)) dollar = 'SGD';
      else if (/\b(new zealand|auckland|wellington)\b/.test(locCan)) dollar = 'NZD';
      else if (/\b(hong kong)\b/.test(locCan)) dollar = 'HKD';
      else dollarAmbiguous = !/\b(us|usa|united states|u\.s\.)\b/.test(locCan);
    }
    s = s.replace(/US\$/gi, ' USD ').replace(/CA?\$/gi, ' CAD ').replace(/AU?\$/gi, ' AUD ')
      .replace(/SG\$/gi, ' SGD ').replace(/\$/g, ' ' + dollar + ' ');
    return { text: s.replace(/\s+/g, ' ').trim(), dollar: dollar, dollarAmbiguous: dollarAmbiguous };
  }

  function findCurrency(text) {
    for (const [code, re] of CURRENCY_ALIASES) if (re.test(text)) return code;
    return '';
  }

  function findPeriod(text) {
    const s = text.toLowerCase();
    if (/\b(?:per\s+hour|hourly|an\s+hour|\/\s*hr|\/\s*hour|p\.?h\.?|hour|hr)\b/.test(s)) return { period: 'hour', explicit: true };
    if (/\b(?:bi-?weekly|every\s+two\s+weeks|fortnightly)\b/.test(s)) return { period: 'biweekly', explicit: true };
    if (/\b(?:per\s+day|daily|day\s+rate|a\s+day|\/\s*day|day)\b/.test(s)) return { period: 'day', explicit: true };
    if (/\b(?:per\s+week|weekly|a\s+week|\/\s*wk|\/\s*week|week|wk)\b/.test(s)) return { period: 'week', explicit: true };
    if (/\b(?:per\s+month|monthly|a\s+month|p\.?m\.?|\/\s*mo(?:nth)?|month|mo)\b/.test(s)) return { period: 'month', explicit: true };
    if (/\b(?:per\s+(?:year|annum)|annual(?:ly|ized)?|yearly|p\.?a\.?|annum|\/\s*yr|\/\s*year|ctc|year|yr)\b/.test(s)) return { period: 'year', explicit: true };
    return { period: 'year', explicit: false };
  }

  function parseNumber(raw, unit) {
    let s = String(raw || '').replace(/[,\s]/g, '');
    const n = parseFloat(s);
    if (!Number.isFinite(n) || n < 0) return null;
    const u = String(unit || '').toLowerCase();
    let mult = 1;
    let unitKind = '';
    if (u === 'lpa' || u === 'lakh' || u === 'lakhs' || u === 'lac' || u === 'lacs') { mult = 100000; unitKind = 'lakh'; }
    else if (u === 'cr' || u === 'crore' || u === 'crores') { mult = 10000000; unitKind = 'crore'; }
    else if (u === 'k' || u === 'thousand') { mult = 1000; unitKind = 'thousand'; }
    else if (u === 'm' || u === 'mn' || u === 'million') { mult = 1000000; unitKind = 'million'; }
    return { value: n * mult, mult: mult, unitKind: unitKind };
  }

  /**
   * Parse a single compensation phrase. Returns null only when there is no
   * numeric pay-like content at all. Ambiguities are reported, never hidden.
   */
  function parsePayText(raw, context) {
    const ctx = context || {};
    const strict = ctx.strict !== false; // strict => require currency/Indian unit
    const norm = normalizeText(raw, ctx.location);
    const text = norm.text;
    if (!text) return null;
    const ambiguities = [];
    const assumptions = [];

    // Number token: digits (with optional comma groups) + optional attached unit word.
    const numRe = /(\d[\d,]*(?:\.\d+)?)(?:\s*(lpa|lakhs?|lacs?|crores?|cr|million|thousand|mn|k|m))?(?![a-z0-9])/gi;
    const tokens = [];
    let m;
    while ((m = numRe.exec(text)) !== null) {
      // Ignore tokens immediately followed by words that indicate dates/durations/percent.
      const after = text.slice(numRe.lastIndex, numRe.lastIndex + 24).toLowerCase();
      const before = text.slice(Math.max(0, m.index - 12), m.index).toLowerCase();
      const unit = (m[2] || '').toLowerCase();
      // A bare "m" used as a word ("m") is rare; require attached or followed by space.
      let valueRaw = m[1];
      // Skip calendar years (e.g. 2024) unless they carry a currency symbol directly.
      const isYear = !unit && /^(19|20)\d\d$/.test(valueRaw.replace(/,/g, '')) && !/₹|\$|€|£|inr|usd|eur|gbp|cad|aud|sgd/i.test(text.slice(Math.max(0, m.index - 8), m.index));
      if (isYear) continue;
      const plainValue = parseFloat(valueRaw.replace(/,/g, ''));
      // "5 years", "4 weeks", "30 days" are durations unless a pay unit is attached;
      // large amounts such as "2400000 YEAR" are pay and must not be discarded.
      if (plainValue <= 60 && /^\s*(?:%|percent|years?|yrs?|months?|weeks?|days?|hours?|hrs?)\b/.test(after) && !unit) continue;
      if (/\b(?:page|level|grade|band)\s*$/i.test(before) && !unit) continue;
      tokens.push({ index: m.index, end: numRe.lastIndex, raw: valueRaw, unit: unit });
    }
    if (!tokens.length) return null;

    // Pick the first numeric token that is not obviously tiny unless hourly/daily is explicit.
    let firstIdx = 0;
    // If the phrase starts with something like "401(k)" or "4 weeks", skip very small noise when a later plausible number exists.
    const units = tokens.map(function (t) { return t.unit; });
    const hasIndianUnit = units.some(function (u) { return u === 'lpa' || u === 'lakh' || u === 'lakhs' || u === 'lac' || u === 'lacs' || u === 'cr' || u === 'crore' || u === 'crores'; });
    const currency = findCurrency(text);
    if (strict && !currency && !hasIndianUnit) return null;
    if (!currency && hasIndianUnit && !/\b(?:inr|rs\.?|₹|rupees?)\b/i.test(text)) {
      // LPA / lakh / crore without a currency word is conventionally INR.
      if (/lpa/i.test(text)) assumptions.push('“LPA” is read as Indian rupees per year (1 LPA = ₹1,00,000 per year).');
      else assumptions.push('Lakh/crore is read as Indian rupees (the usual meaning in Indian job ads).');
    }
    if (!currency && hasIndianUnit) {
      // assume INR for Indian units; genuine ambiguity is flagged below.
    }

    const a = tokens[firstIdx];
    const next = tokens[firstIdx + 1];
    let sep = '';
    let isRangePair = false;
    if (next) {
      sep = text.slice(a.end, next.index);
      // Allow an optional currency marker and range separator between the pair.
      if (/^(?:\s*(?:-|to)\s*|\s*)(?:(?:INR|USD|EUR|GBP|CAD|AUD|SGD|AED|CHF|JPY|CNY|HKD|NZD|SEK|PLN|rs\.?)\s*)?$/i.test(sep) && next.index - a.end <= 18) {
        // Require either an explicit range dash/"to", or two bare numbers after one currency marker ("USD 80000 100000").
        const hasDash = /-|\bto\b/i.test(sep);
        const prefixCur = currency && text.slice(0, a.index);
        if (hasDash || (prefixCur && !/\b(?:plus|and|bonus|equity)\b/i.test(sep))) isRangePair = true;
      }
    }

    const SHARED_UNITS = ['lpa', 'k', 'm', 'mn', 'lakh', 'lakhs', 'lac', 'lacs', 'cr', 'crore', 'crores', 'million'];
    const unitFor = function (tok, other) {
      if (tok.unit) return tok.unit;
      if (isRangePair && other && other.unit && SHARED_UNITS.indexOf(other.unit) !== -1) {
        // "120-150k" / "15-20 LPA" / "1.5-2 lakh": a unit written at either end applies to both ends.
        return other.unit;
      }
      return '';
    };

    const unitA = unitFor(a, isRangePair ? next : null);
    const unitB = isRangePair ? unitFor(next, a) : '';
    const pA = parseNumber(a.raw, unitA);
    const pB = isRangePair && next ? parseNumber(next.raw, unitB) : null;
    if (!pA) return null;

    let lowRaw = pA.value;
    let highRaw = pA.value;
    let kind = 'exact';
    if (isRangePair && pB) {
      lowRaw = Math.min(pA.value, pB.value);
      highRaw = Math.max(pA.value, pB.value);
      if (pA.value > pB.value) ambiguities.push('The posted range is written high-to-low; it was read as low–high, but check the original posting.');
      kind = 'range';
    }
    // "up to / max / maximum" describes a ceiling; "from / starting at / at least" a floor.
    const head = text.slice(0, Math.min(a.index + 16, text.length)).toLowerCase();
    const tail = text.slice(Math.min(next ? next.end : a.end, text.length)).toLowerCase();
    if (/\b(?:up\s*to|max(?:imum)?|no\s+more\s+than)\b/.test(head + ' ' + tail)) { kind = 'at-most'; lowRaw = null; highRaw = highRaw == null ? pA.value : highRaw; }
    else if (/\b(?:from|starting\s+at|at\s+least|min(?:imum)?|base(?:\s+pay)?\s+of|offers?\s+at\s+least)\b/.test(head + ' ' + tail) && kind === 'exact') { kind = 'at-least'; highRaw = pA.value; lowRaw = pA.value; }

    // Currency resolution.
    let cur = currency;
    if (!cur && hasIndianUnit) cur = 'INR';
    const periodInfo = findPeriod(text);
    let period = periodInfo.period;
    const explicitPeriod = periodInfo.explicit || /\blpa\b/i.test(text) || /\dLPA\b/i.test(text);
    if (hasIndianUnit && units.some(function (u) { return u === 'lpa'; }) && !explicitPeriod) period = 'year';
    // Explicit "per month" always wins over an assumed annual default.
    if (!explicitPeriod) {
      if (cur === 'INR' && (lowRaw != null ? lowRaw : highRaw) < 1000) {
        ambiguities.push('The amount is very small for an annual salary and no pay period was stated.');
      }
      if (kind !== 'hour') assumptions.push('No pay period was stated, so the figure is read as a yearly salary (typical for full-time job ads).');
    }
    if (!cur) ambiguities.push('No currency was stated, so the amount cannot be converted reliably.');
    else if (cur !== 'INR' && !CURRENCY_ALIASES.some(function (pair) { return pair[0] === cur && typeof pair[1].test === 'function' && pair[1].test(text) && !/^\$/.test(String(pair[1])); })) {
      // resolved from $; note handled below
    }
    if (norm.dollarAmbiguous && cur === norm.dollar) assumptions.push('“$” could mean several currencies; it was read as ' + cur + ' because the location did not clearly indicate another dollar country.');
    else if (/\$/.test(String(raw || '')) && cur === 'CAD') assumptions.push('“$” was read as CAD based on the job location.');
    else if (/\$/.test(String(raw || '')) && cur === 'AUD') assumptions.push('“$” was read as AUD based on the job location.');
    else if (/\$/.test(String(raw || '')) && cur === 'SGD') assumptions.push('“$” was read as SGD based on the job location.');

    if (cur && !hasIndianUnit && !findPeriod(text).explicit && !/\b(?:salary|compensation|pay|ctc|package|annum|annual|year|month|hour|week|day)\b/i.test(text)) {
      // Bare "USD 120,000" in a pay field is fine; assumption already recorded.
    }
    if (kind === 'at-least' && lowRaw == null) lowRaw = pA.value;
    if (kind === 'at-most' && highRaw == null) highRaw = pA.value;

    if (norm.dollarAmbiguous || !explicitPeriod) ambiguities.push('Confirm the currency and pay period in the original posting.');
    if (/\b(?:estimat(?:e|ed)|about|around|roughly|approx(?:imately)?|indicative|potential|ote|bonus only|variable|commission only)\b|[~≈]/i.test(text) ||
        tokens.length > (isRangePair ? 2 : 1) ||
        CURRENCY_ALIASES.filter(([,re]) => re.test(text)).length > 1 ||
        (hasIndianUnit && cur !== 'INR')) {
      ambiguities.push('The amount is qualified, mixed or includes additional numbers. Check the fixed pay separately.');
    }
    const conf = (explicitPeriod || (hasIndianUnit && /lpa/i.test(text))) && cur && !norm.dollarAmbiguous ? 'high'
      : (cur ? 'medium' : 'low');
    if (conf === 'medium') assumptions.push('Pay period, dollar currency, or unit conventions were inferred from context.');

    const matchedText = text.slice(a.index, next && (isRangePair || kind === 'exact') ? next.end : Math.max(a.end, next ? a.end : a.end)).trim();
    return {
      ok: true,
      currency: cur || null,
      period: period,
      periodExplicit: explicitPeriod,
      kind: kind,
      low: lowRaw,
      high: highRaw,
      rawNumbers: { low: lowRaw, high: highRaw },
      unit: unitA || unitB || '',
      confidence: conf,
      ambiguities: ambiguities,
      assumptions: assumptions,
      text: clean(text, 400),
      matchedText: matchedText,
      usesIndianUnit: hasIndianUnit
    };
  }

  function scanDescription(description) {
    const src = String(description || '').replace(/\r/g, '');
    if (!src.trim()) return { found: false };
    // Work on sentence/line-ish chunks so attention words don't leak across unrelated text.
    const chunks = src.split(/\n+|(?<=[.!?;])\s+/).map(function (s) { return clean(s, 600); }).filter(Boolean);
    const payCue = /\b(?:salary|compensation|comp\b|ctc|pay\s+(?:range|scale|band|rate|package)|base\s+pay|total\s+pay|package|remuneration|wage|stipend|per\s+annum|per\s+year|per\s+month|per\s+hour|hourly|monthly|annual(?:ly)?|yearly|lpa|lakhs?|crores?)\b/i;
    const moneyCue = /(?:₹|€|£|\$|\b(?:INR|USD|EUR|GBP|CAD|AUD|SGD|AED|CHF|JPY)\b)/i;
    for (const chunk of chunks) {
      if (!payCue.test(chunk) || (!moneyCue.test(chunk) && !/\d\s*lpa\b/i.test(chunk))) continue;
      // Skip chunks that are clearly not about this role's pay.
      if (/\b(?:our|client|customer)s?\s+(?:budget|salary)\b/i.test(chunk)) continue;
      const parsed = parsePayText(chunk, { strict: true });
      if (parsed && parsed.ok && (parsed.low != null || parsed.high != null)) {
        return { found: true, text: chunk, parsed: parsed };
      }
    }
    return { found: false };
  }

  function convertToInr(parsed, fx) {
    if (!parsed || !parsed.ok || !parsed.currency) return null;
    const table = (fx && fx.inrPerUnit) || FX_REFERENCE.inrPerUnit;
    const rate = table[parsed.currency];
    if (!Number.isFinite(rate) || rate <= 0) return null;
    const band = parsed.currency === 'INR' ? 0 : FX_BAND;
    const periodMult = PERIOD_MULTIPLIER[parsed.period] || 1;
    const lowBase = parsed.low != null ? parsed.low * periodMult : null;
    const highBase = parsed.high != null ? parsed.high * periodMult : null;
    return {
      rate: rate, band: band,
      lowInr: lowBase != null ? lowBase * rate * (1 - band) : null,
      highInr: highBase != null ? highBase * rate * (1 + band) : null,
      centralLowInr: lowBase != null ? lowBase * rate : null,
      centralHighInr: highBase != null ? highBase * rate : null,
      periodMultiplier: periodMult
    };
  }

  function statusMeta(status, classification) {
    if (status === 'eligible') return { label: 'Pay: above ₹15 LPA', tone: 'ok' };
    if (status === 'ineligible') return { label: 'Excluded: pay ≤ ₹15 LPA', tone: 'bad' };
    if (status === 'uncertain') return { label: 'Pay: needs review', tone: 'warn' };
    return { label: 'Pay: not specified', tone: 'unknown' };
  }

  /**
   * Assess a job's annual compensation against the strict > ₹15 LPA rule.
   * options: { payText, paySource, payNote, reviewed, location, description, fx }
   * - payText overrides the job's salary field (user-verified evidence).
   * - reviewed may only unlock uncertain/unknown roles; never ineligible ones.
   */
  function assessCompensation(job, options) {
    const j = job || {};
    const o = options || {};
    const threshold = THRESHOLD_INR;
    const evidence = [];
    const sourceLabel = function (s) {
      if (s === 'user' || (s === 'salary' && j.source === 'Manual entry')) return 'Pay text entered/confirmed by you';
      if (s === 'description') return 'Pay found in the job description';
      return 'Pay posted in the job-board field';
    };
    let rawPay = '';
    let paySource = 'none';
    let chosen = null;
    let sourceSnippet = '';
    const override = clean(o.payText, 300);
    const jobSalary = clean(j.salary, 300);
    const description = String(o.description ?? j.description ?? "");
    const explicitlyUnpaid = /^(?:unpaid|no (?:pay|salary|compensation)|volunteer only)[.!]?$/i.test(jobSalary) ||
      /\b(?:this (?:role|position|internship) is unpaid|unpaid (?:role|position|internship))\b/i.test(description);
    const location = o.location != null ? o.location : j.location;

    if (explicitlyUnpaid) {
      paySource = jobSalary && /unpaid|no |volunteer/i.test(jobSalary) ? 'salary' : 'description';
      rawPay = paySource === 'salary' ? jobSalary : 'Explicitly unpaid role';
      chosen = parsePayText('0 LPA', {strict: true});
    } else if (override) {
      rawPay = override; paySource = 'user';
      chosen = parsePayText(override, { location: location, strict: false });
    } else if (jobSalary) {
      rawPay = jobSalary; paySource = 'salary';
      chosen = parsePayText(jobSalary, { location: location, strict: false });
      // A non-empty salary field that says only "competitive" or "DOE" is no evidence.
      if (!chosen) evidence.push({ source: 'salary', label: sourceLabel('salary'), detail: 'The job board listed “' + clean(jobSalary, 120) + '”, which contains no numeric pay.' });
    }
    if (!override && (!chosen || !chosen.currency)) {
      const scan = scanDescription(o.description != null ? o.description : j.description);
      if (scan.found) {
        rawPay = scan.text; paySource = 'description'; chosen = scan.parsed; sourceSnippet = scan.text;
      }
    }

    if (chosen && !explicitlyUnpaid && paySource !== 'description') {
      // Conflicting numeric disclosures must never earn an automatic highlight.
      const scan = scanDescription(description);
      if (scan.found && scan.parsed.currency && chosen.currency &&
          (scan.parsed.currency !== chosen.currency || scan.parsed.period !== chosen.period ||
           scan.parsed.low !== chosen.low || scan.parsed.high !== chosen.high)) {
        evidence.push({source:'description', label:sourceLabel('description'), detail:scan.text});
        chosen.ambiguities.push('The pay field and description differ. Check the employer’s original terms.');
      }
    }
    const result = {
      thresholdInr: threshold, thresholdLpa: THRESHOLD_LPA, fx: FX_REFERENCE,
      status: 'unknown', canProceed: false, reviewed: Boolean(o.reviewed), decision: 'blocked',
      confidence: 'none', posted: { text: rawPay, source: paySource, sourceLabel: sourceLabel(paySource), field: paySource },
      parsed: null, converted: null, evidence: evidence, assumptions: [], ambiguities: [],
      reviewRequired: true, excludedByRule: false, userNote: clean(o.payNote, 300)
    };

    if (!chosen || (!chosen.currency && !chosen.usesIndianUnit && !chosen.low && !chosen.high)) {
      result.evidence.push({ source: paySource === 'none' ? 'none' : paySource, label: sourceLabel(paySource === 'none' ? 'none' : paySource), detail: 'No usable numeric pay evidence was found.' });
      result.evidence.push({ source: 'limits', label: 'What was checked', detail: 'Job-board pay field, job description text, and any pay you entered. No external salary database was queried and no number was guessed.' });
      const lookupBits = [];
      if (clean(location, 140)) lookupBits.push('location “' + clean(location, 140) + '”');
      if (j.remote) lookupBits.push('remote flag');
      if (clean(j.title, 180)) lookupBits.push('title “' + clean(j.title, 180) + '”');
      if (lookupBits.length) result.evidence.push({ source: 'context', label: 'Context available (not converted into a number)', detail: 'Only ' + lookupBits.join(', ') + ' and employment type are known. These suggest no reliable pay figure, so none is invented.' });
      result.assumptions.push('No numeric annual compensation was posted. To proceed, paste the advertiser’s pay range (and its source) or explicitly confirm after checking the employer’s posting.');
      result.ambiguities.push('Pay is missing, so eligibility for the > ₹15 LPA rule cannot be determined automatically.');
      result.status = 'unknown';
      result.reviewRequired = true;
      result.decision = o.reviewed ? 'user-reviewed' : 'needs-review';
      result.canProceed = Boolean(o.reviewed);
      result.label = statusMeta('unknown').label; result.tone = 'unknown';
      result.summary = o.reviewed
        ? 'You chose to continue after reviewing missing evidence. Pay remains unverified.'
        : 'No posted pay evidence. Review the employer’s posting yourself; JobPilot will not guess.';
      return result;
    }

    const parsed = chosen;
    result.parsed = {
      currency: parsed.currency, period: parsed.period, periodExplicit: parsed.periodExplicit, kind: parsed.kind,
      low: parsed.low, high: parsed.high, unit: parsed.unit, confidence: parsed.confidence,
      text: parsed.text, matchedText: parsed.matchedText
    };
    result.assumptions = parsed.assumptions.slice();
    result.ambiguities = parsed.ambiguities.slice();
    if (sourceSnippet) result.evidence.push({ source: paySource, label: sourceLabel(paySource), detail: '“' + clean(sourceSnippet, 240) + '”' });
    else if (rawPay) result.evidence.push({ source: paySource, label: sourceLabel(paySource), detail: '“' + clean(rawPay, 160) + '”' });
    if (override && jobSalary && override !== jobSalary) result.evidence.push({ source: 'salary', label: sourceLabel('salary'), detail: 'Job-board field said “' + clean(jobSalary, 120) + '”; your entered pay text was used instead.' });

    const conv = convertToInr(parsed, o.fx);
    result.converted = conv ? {
      currency: parsed.currency, rate: conv.rate, fxBand: conv.band,
      lowInr: conv.lowInr != null ? Math.round(conv.lowInr) : null,
      highInr: conv.highInr != null ? Math.round(conv.highInr) : null,
      lowLpa: conv.lowInr != null ? lpa(conv.lowInr) : null,
      highLpa: conv.highInr != null ? lpa(conv.highInr) : null,
      centralLowLpa: conv.centralLowInr != null ? lpa(conv.centralLowInr) : null,
      centralHighLpa: conv.centralHighInr != null ? lpa(conv.centralHighInr) : null
    } : null;
    if (!parsed.currency || !conv) {
      result.status = 'uncertain';
      result.confidence = 'low';
      result.reviewRequired = true;
      result.ambiguities.push('The posted pay has no recognizable currency, so it cannot be converted to INR.');
      result.decision = o.reviewed ? 'user-reviewed' : 'needs-review';
      result.canProceed = Boolean(o.reviewed);
      result.label = statusMeta('uncertain').label; result.tone = 'warn';
      result.summary = 'Pay text needs review: currency could not be identified. Verify the pay in the original posting before proceeding.';
      result.assumptions.push('Only fixed/cash pay in the posted text is assessed; bonuses, equity, and benefits are not counted.');
      return result;
    }

    const lowInr = conv.lowInr;   // conservative (for eligibility)
    const highInr = conv.highInr; // optimistic (for exclusion)
    const hasLow = lowInr != null;
    const hasHigh = highInr != null;
    const indianPeriodNote = '';
    let status;
    let summary = '';
    const lowLpaTxt = hasLow ? lpa(lowInr) + ' LPA' : '';
    const highLpaTxt = hasHigh ? lpa(highInr) + ' LPA' : '';
    const centralRangeTxt = function () {
      if (!conv) return '';
      const a = conv.centralLowInr != null ? lpa(conv.centralLowInr) : null;
      const b = conv.centralHighInr != null ? lpa(conv.centralHighInr) : null;
      if (a != null && b != null && a !== b) return '₹' + a + '–₹' + b + ' LPA';
      if (a != null) return '₹' + a + ' LPA';
      if (b != null) return '₹' + b + ' LPA';
      return '';
    };

    if (parsed.kind === 'range' && parsed.low != null && parsed.high != null && parsed.low === parsed.high) {
      parsed.kind = 'exact'; result.parsed.kind = 'exact';
    }

    // Too-small/no-period ambiguity: do not claim eligible or excluded.
    const tiny = parsed.currency === 'INR' && !parsed.periodExplicit && parsed.low != null && parsed.low < 1000 && parsed.high != null && parsed.high < 1000;
    if (parsed.ambiguities.length) {
      status = 'uncertain';
      summary = 'Unverified pay. ' + parsed.ambiguities.join(' ');
      result.converted = null;
    } else if (tiny) {
      status = 'uncertain';
      summary = 'The pay text “' + clean(rawPay, 100) + '” has no clear pay period and is too small to treat as an annual salary. Check the original posting.';
    } else if (parsed.currency === 'INR' && parsed.usesIndianUnit && /lpa/i.test(parsed.text) && parsed.period !== 'year') {
      status = 'uncertain';
      summary = 'The pay mixes LPA (per year) with another period. Verify the original posting.';
    } else if (parsed.kind === 'at-most' && hasHigh) {
      if (highInr <= threshold) status = 'ineligible';
      else status = 'uncertain';
    } else if (parsed.kind === 'at-least' && hasLow) {
      if (lowInr > threshold) status = 'eligible'; else status = 'uncertain';
    } else if (parsed.kind === 'exact' || parsed.kind === 'range') {
      if (hasHigh && highInr <= threshold) status = 'ineligible';
      else if (hasLow && lowInr > threshold) status = 'eligible';
      else status = 'uncertain';
    } else {
      status = 'uncertain';
    }

    // Low-confidence parse can still be excluded only when even the optimistic reading
    // is at/below the threshold; otherwise it must be reviewed rather than sold as eligible.
    if (status === 'eligible' && parsed.confidence === 'low') status = 'uncertain';

    const fxNote = parsed.currency === 'INR' ? '' : ' FX reference: 1 ' + parsed.currency + ' = ₹' + conv.rate + ' (as of ' + FX_REFERENCE.date + '), with a ±' + Math.round(FX_BAND * 100) + '% uncertainty band.';
    const basePayNote = 'Only fixed/cash pay stated in the posting is counted; bonuses, equity, and benefits are excluded.';
    const periodNote = 'Annualized ' + PERIOD_LABEL[parsed.period] + '.';

    result.assumptions.push(basePayNote);
    if (parsed.currency === 'INR') result.assumptions.push('INR amounts use the decimal lakh convention (1 LPA = ₹1,00,000 per year); no FX conversion applies.');
    else result.assumptions.push(fxNote.trim());
    if (parsed.currency !== 'INR') result.assumptions.push('Conversion uses static reference rates dated ' + FX_REFERENCE.date + '; ' + FX_REFERENCE.source + '.');

    if (status === 'eligible') {
      const rangeTxt = parsed.kind === 'range' ? 'The posted range “' + clean(rawPay, 120) + '” annualizes to about ' + centralRangeTxt() + '.' : 'Posted pay “' + clean(rawPay, 120) + '” annualizes to about ' + centralRangeTxt() + '.';
      summary = rangeTxt + ' Even the conservative lower bound (' + (hasLow ? lowLpaTxt : 'n/a') + ') is above the ₹15 LPA threshold.';
      if (parsed.kind === 'range') summary += ' This is above the threshold, so it is not treated as ambiguous.';
      result.confidence = parsed.confidence;
      result.decision = 'auto';
    } else if (status === 'ineligible') {
      if (parsed.kind === 'range') summary = 'The posted range “' + clean(rawPay, 120) + '” tops out at ' + highLpaTxt + ' (optimistic bound, including the FX band), at or below ₹15 LPA. It is excluded.';
      else if (parsed.kind === 'at-most') summary = 'The posted ceiling “' + clean(rawPay, 120) + '” is at most ' + highLpaTxt + ' (optimistic bound), at or below ₹15 LPA. It is excluded.';
      else summary = 'Posted pay “' + clean(rawPay, 120) + '” annualizes to ' + highLpaTxt + ' at most (optimistic bound), at or below ₹15 LPA. It is excluded.';
      result.confidence = parsed.confidence === 'low' ? 'low' : parsed.confidence;
      result.decision = 'excluded';
    } else {
      if (summary) {
        // Retain the specific reason instead of treating an inference as an FX result.
      } else if (parsed.kind === 'range') {
        if (hasLow && lowInr <= threshold && hasHigh && highInr > threshold) {
          summary = 'The posted range “' + clean(rawPay, 120) + '” straddles the threshold: conservative annualized ' + lowLpaTxt + ' to ' + highLpaTxt + '. Some of the range is at or below ₹15 LPA, so this job is not guaranteed eligible and is not automatically excluded.';
          result.ambiguities.push('The posted range spans values at/below and above ₹15 LPA. A final offer could land on either side.');
        } else {
          summary = 'The posted range “' + clean(rawPay, 120) + '” annualizes to ' + lowLpaTxt + '–' + highLpaTxt + ' after the FX band, which is too close to ₹15 LPA to call clearly eligible.';
        }
      } else if (parsed.kind === 'at-most') {
        summary = 'The posted ceiling “' + clean(rawPay, 120) + '” is above ₹15 LPA, but it is only an upper limit, so actual pay could be at or below the threshold. Review the posting.';
        result.ambiguities.push('“Up to” pay is only a ceiling; it does not establish that the actual offer is above ₹15 LPA.');
      } else if (parsed.kind === 'at-least') {
        summary = 'The posted minimum “' + clean(rawPay, 120) + '” annualizes to ' + lowLpaTxt + ', which is at or below ₹15 LPA. Actual pay could be higher, but eligibility is not established.';
        result.ambiguities.push('The posted floor is at or below ₹15 LPA; the actual offer may or may not exceed it.');
      } else {
        summary = 'Posted pay “' + clean(rawPay, 120) + '” annualizes to about ' + centralRangeTxt() + ', within the ±' + Math.round(FX_BAND * 100) + '% FX uncertainty band of ₹15 LPA. It is too close to call automatically; review it.';
        result.ambiguities.push('Converted pay is within the FX/rounding uncertainty band of the ₹15 LPA threshold, or the pay period/currency was ambiguous.');
      }
      if (parsed.confidence !== 'high') result.ambiguities.push('Conversion confidence is ' + parsed.confidence + ' because the pay period, currency, or unit convention was inferred.');
      result.confidence = parsed.confidence;
      result.decision = o.reviewed ? 'user-reviewed' : 'needs-review';
      result.canProceed = Boolean(o.reviewed);
    }

    result.status = status;
    result.reviewRequired = status === 'uncertain' || status === 'unknown';
    result.excludedByRule = status === 'ineligible';
    result.canProceed = status === 'eligible' || (status === 'uncertain' && Boolean(o.reviewed));
    const meta = statusMeta(status);
    result.label = meta.label;
    result.tone = meta.tone;
    result.summary = summary + indianPeriodNote;
    result.periodNote = periodNote;
    if (status === 'eligible' && o.reviewed) result.decision = 'auto';
    return result;
  }

  return {
    THRESHOLD_INR: THRESHOLD_INR,
    THRESHOLD_LPA: THRESHOLD_LPA,
    FX_BAND: FX_BAND,
    FX_REFERENCE: FX_REFERENCE,
    PERIOD_MULTIPLIER: PERIOD_MULTIPLIER,
    parsePayText: parsePayText,
    scanDescription: scanDescription,
    convertToInr: convertToInr,
    assessCompensation: assessCompensation,
    inrText: inrText,
    lpa: lpa
  };
});
