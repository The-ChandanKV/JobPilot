/*
 * JobPilot Autofill Helper — injected only after the user clicks the toolbar
 * icon (activeTab). It fills facts from the staged local pack into visible,
 * clearly-labelled application fields, dispatches normal input events so page
 * frameworks notice the values, and shows a review banner.
 *
 * It NEVER clicks a submit/next/apply button, never fills passwords or
 * CAPTCHAs, never handles payment/government-ID/demographic fields, never
 * creates accounts, or submits. Only a confirmed one-page resume may be attached.
 */
(function () {
  'use strict';
  if (globalThis.__jobpilotHelperInstalled) return;
  globalThis.__jobpilotHelperInstalled = true;

  const BANNER_ID = 'jobpilot-banner';
  const RETRY_DELAYS = [1400, 3200];

  // Anything that looks like a password, payment, government ID, demographic,
  // cover letter, custom essay, or referral source is deliberately left alone.
  const HARD_SKIP = /\b(password|passcode|pass word|username|user name|user id|login|sign in|credit card|card number|cvv|cvc|security code|ssn|social security|socialsecurity|national id|passport|drivers license|driver license|date of birth|dob|birth date|gender|race|ethnicity|veteran|disability|disabilities|pronoun|pronouns|sexual orientation|lgbtq|salary history|salaryhistory|current salary|currentsalary|current compensation|currentcompensation|cover letter|coverletter|how did you hear|howdidyouhear|referral|signature|captcha|security question|mothers maiden|maiden name|bank account|routing number|tax id)\b|why (do|are|did|should|would|this|you)|what (excites|interests|attracts|draws) you|tell us (about|why)|message to hiring|additional information|anything else/i;

  const COUNTRY_ALIASES = {
    'united states': ['united states', 'united states of america', 'usa', 'us', 'u s', 'u s a', 'america'],
    'united states of america': ['united states', 'united states of america', 'usa', 'us', 'u s', 'u s a', 'america'],
    'usa': ['united states', 'united states of america', 'usa', 'us', 'u s', 'u s a', 'america'],
    'us': ['united states', 'united states of america', 'usa', 'us', 'u s', 'u s a', 'america'],
    'united kingdom': ['united kingdom', 'uk', 'u k', 'great britain', 'england'],
    'uk': ['united kingdom', 'uk', 'u k', 'great britain'],
    'canada': ['canada', 'ca'],
    'australia': ['australia', 'au'],
    'germany': ['germany', 'deutschland', 'de'],
    'france': ['france', 'fr'],
    'india': ['india', 'in'],
    'ireland': ['ireland', 'republic of ireland', 'ie'],
    'netherlands': ['netherlands', 'the netherlands', 'nl'],
    'spain': ['spain', 'es'],
    'singapore': ['singapore', 'sg'],
    'new zealand': ['new zealand', 'nz']
  };

  const US_STATES = {
    al: 'alabama', ak: 'alaska', az: 'arizona', ar: 'arkansas', ca: 'california', co: 'colorado', ct: 'connecticut',
    de: 'delaware', fl: 'florida', ga: 'georgia', hi: 'hawaii', id: 'idaho', il: 'illinois', in: 'indiana', ia: 'iowa',
    ks: 'kansas', ky: 'kentucky', la: 'louisiana', me: 'maine', md: 'maryland', ma: 'massachusetts', mi: 'michigan',
    mn: 'minnesota', ms: 'mississippi', mo: 'missouri', mt: 'montana', ne: 'nebraska', nv: 'nevada', nh: 'new hampshire',
    nj: 'new jersey', nm: 'new mexico', ny: 'new york', nc: 'north carolina', nd: 'north dakota', oh: 'ohio', ok: 'oklahoma',
    or: 'oregon', pa: 'pennsylvania', ri: 'rhode island', sc: 'south carolina', sd: 'south dakota', tn: 'tennessee',
    tx: 'texas', ut: 'utah', vt: 'vermont', va: 'virginia', wa: 'washington', wv: 'west virginia', wi: 'wisconsin', wy: 'wyoming',
    dc: 'district of columbia'
  };
  const US_STATE_CODES = {};
  for (const code of Object.keys(US_STATES)) US_STATE_CODES[US_STATES[code]] = code;

  function norm(value) {
    return String(value == null ? '' : value).toLowerCase().replace(/[’']/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
  }

  function deCamel(value) {
    return String(value == null ? '' : value).replace(/([a-z0-9])([A-Z])/g, '$1 $2').replace(/[_-]+/g, ' ');
  }

  function truncate(value, max) {
    const s = String(value == null ? '' : value).replace(/\s+/g, ' ').trim();
    return s.length > max ? s.slice(0, max - 1).trimEnd() + '…' : s;
  }

  function sleep(ms) { return new Promise(function (resolve) { setTimeout(resolve, ms); }); }

  /* --------------------------------- Safety -------------------------------- */

  function isVisible(el) {
    if (!el || !el.isConnected) return false;
    try {
      const style = window.getComputedStyle(el);
      if (!style || style.display === 'none' || style.visibility === 'hidden' || style.visibility === 'collapse' || parseFloat(style.opacity) === 0) return false;
      const rect = el.getBoundingClientRect();
      if (rect.width < 2 || rect.height < 2) return false;
      // Never fill honeypots parked off-screen.
      if (rect.right <= 0 || rect.bottom <= 0) return false;
      if (el.closest && el.closest('[hidden], [aria-hidden="true"]')) return false;
      return true;
    } catch (_) {
      return false;
    }
  }

  function isVisiblePassword() {
    return Array.from(document.querySelectorAll('input[type="password"]')).some(isVisible);
  }

  function detectCaptcha() {
    const selectors = [
      'iframe[src*="recaptcha"]', 'iframe[src*="hcaptcha"]', 'iframe[src*="turnstile"]',
      '.g-recaptcha', '.h-captcha', '.cf-turnstile', '[data-sitekey]', '[class*="captcha" i]', '[id*="captcha" i]'
    ];
    for (const sel of selectors) {
      let nodes;
      try { nodes = document.querySelectorAll(sel); } catch (_) { continue; }
      for (const el of nodes) {
        if (el.closest && el.closest('#' + BANNER_ID)) continue;
        if (isVisible(el)) return true;
      }
    }
    return false;
  }

  /* ------------------------------ Field reading ----------------------------- */

  function labelText(el) {
    const bits = [];
    if (el.labels && el.labels.length) {
      for (const l of el.labels) if (l.textContent) bits.push(l.textContent);
    }
    const labelledby = el.getAttribute && el.getAttribute('aria-labelledby');
    if (labelledby) {
      for (const id of labelledby.split(/\s+/)) {
        const ref = document.getElementById(id);
        if (ref && ref.textContent) bits.push(ref.textContent);
      }
    }
    const aria = el.getAttribute && el.getAttribute('aria-label');
    if (aria) bits.push(aria);
    return norm(bits.join(' '));
  }

  function autocompleteTokens(el) {
    return String(el.getAttribute && el.getAttribute('autocomplete') || '').toLowerCase().split(/\s+/).filter(function (t) { return t && t !== 'on' && t !== 'off'; });
  }

  function descriptor(el) {
    const attrs = [
      el.getAttribute('name'), el.getAttribute('id'), el.getAttribute('data-automation-id'), el.getAttribute('data-testid'),
      el.getAttribute('aria-label'), el.getAttribute('placeholder'), el.getAttribute('title'), el.getAttribute('autocomplete')
    ].filter(Boolean).map(deCamel).join(' ');
    return norm([labelText(el), attrs].join(' '));
  }

  const AC_MAP = {
    'given-name': 'firstName', 'family-name': 'lastName', 'name': 'fullName', 'email': 'email',
    'tel': 'phone', 'tel-national': 'phone', 'tel-local': 'phone',
    'address-line1': 'addressLine1', 'address-line2': 'addressLine2', 'street-address': 'addressLine1',
    'address-level2': 'city', 'address-level1': 'region', 'postal-code': 'postalCode',
    'country': 'country', 'country-name': 'country'
  };

  const FIRST_RE = /\b(first name|firstname|given name|givenname|fname|forename)\b/;
  const LAST_RE = /\b(last name|lastname|family name|familyname|surname|lname)\b/;
  const FULL_NAME_RE = /\b(full name|fullname|legal name|legalname|your name|candidate name|applicant name)\b|^(?:name)(?:\s+name)*$/;
  const WORK_AUTH_RE = /\b(legally authorized|legallyauthorized|authorized to work|authorizedtowork|authorisation to work|authorization to work|work authorization|work authorisation|workauthorization|workauthorisation|right to work|righttowork|eligible to work|eligibletowork|work eligibility)\b/;
  const SPONSOR_RE = /\bsponsorship\b|\bsponsor\b.{0,30}\b(visa|employment)\b|(\brequire|\brequires|\bneed|\bneeds|\brequest|\bwill you\b).{0,50}\b(sponsor|visa)\b/;
  const RELOCATE_RE = /\brelocat(e|ion|ing)?\b/;
  const WILLING_RE = /\b(willing|open|able|wish|plan|consider|comfortable|interested|interest)\b/;

  function matchYesNoQuestion(text) {
    const d = norm(text);
    if (!d) return null;
    if (WORK_AUTH_RE.test(d)) return 'legallyAuthorizedToWork';
    if (SPONSOR_RE.test(d)) return 'requiresSponsorship';
    if (RELOCATE_RE.test(d) && WILLING_RE.test(d)) return 'willingToRelocate';
    return null;
  }

  function fieldKey(el) {
    const d = descriptor(el);
    if (d && (HARD_SKIP.test(d) || /\bcountry code\b|\bdialing code\b|\bphone extension\b|\bextension\b/.test(d))) return null;
    const tokens = autocompleteTokens(el);
    for (const tok of tokens) {
      if (Object.prototype.hasOwnProperty.call(AC_MAP, tok)) {
        // A label that explicitly asks for LinkedIn/GitHub wins over a generic url autocomplete.
        if (tok === 'name' && /\b(company|employer|user|account|reference|emergency|school|university)\b/.test(labelText(el))) continue;
        return AC_MAP[tok];
      }
    }
    if (!d) {
      const t = String(el.type || '').toLowerCase();
      if (t === 'email') return 'email';
      if (t === 'tel') return 'phone';
      return null;
    }
    if (HARD_SKIP.test(d)) return null;
    if (/\bcountry code\b|\bdialing code\b|\bphone extension\b|\bextension\b/.test(d)) return null;

    if (FIRST_RE.test(d)) return 'firstName';
    if (LAST_RE.test(d)) return 'lastName';
    if (FULL_NAME_RE.test(d)) return 'fullName';
    if (/\bemail\b|\be mail\b|\bemailaddress\b/.test(d)) return 'email';
    if (/\b(phone|telephone|mobile|cell)\b/.test(d) && !/\b(phone type|phone device|device type)\b/.test(d)) return 'phone';
    if (/\blinkedin\b/.test(d)) return 'linkedin';
    if (/\bgithub\b/.test(d)) return 'github';
    if (/\b(website|web site|portfolio|personal site|homepage|home page)\b/.test(d)) return 'website';
    if (/\baddress line 2\b|\baddress 2\b|\baddressline2\b|\bapartment\b|\bsuite\b/.test(d)) return 'addressLine2';
    if (/\baddress line 1\b|\baddress 1\b|\baddressline1\b|\bstreet address\b|^address$|\bmailing address\b/.test(d)) return 'addressLine1';
    if (/\bcity\b|\btown\b|\blocality\b/.test(d)) return 'city';
    if (/\bstate\b|\bprovince\b|\bregion\b|\bcounty\b/.test(d)) return 'region';
    if (/\bzip\b|\bzipcode\b|\bpostal\b|\bpostcode\b/.test(d)) return 'postalCode';
    if (/\bcountry\b/.test(d)) return 'country';
    if (/\bcurrent (company|employer)\b|\bpresent (company|employer)\b/.test(d)) return 'currentCompany';
    const yesNo = matchYesNoQuestion(d);
    if (yesNo) return yesNo;
    if (/\bnotice period\b|\bhow much notice\b|\bnotice required\b|\bnotice to start\b|\bnotice to give\b/.test(d)) return 'noticePeriod';
    if (/\b(start date|available start|availability to start|date available|earliest start|when can you start|date can you start|available to start|start availability|availability date)\b/.test(d)) return 'availableStartDate';
    if (/\b(desired|expected|target|requested)\b.{0,30}\b(salary|compensation|pay)\b|\b(salary|compensation|pay) (expectation|expectations|requirement|requirements|request)\b/.test(d)) return 'desiredSalary';

    const type = String(el.type || '').toLowerCase();
    if (type === 'email') return 'email';
    if (type === 'tel') return 'phone';
    if (type === 'url') return 'website';
    return null;
  }

  function packValue(pack, key) {
    if (!pack) return '';
    const A = pack.answers || {};
    const map = {
      legallyAuthorizedToWork: A.legallyAuthorizedToWork, requiresSponsorship: A.requiresSponsorship,
      willingToRelocate: A.willingToRelocate, noticePeriod: A.noticePeriod,
      desiredSalary: A.desiredSalary, availableStartDate: A.availableStartDate
    };
    const value = Object.prototype.hasOwnProperty.call(map, key) ? map[key] : pack[key];
    return String(value == null ? '' : value).trim();
  }

  /* ------------------------------ Field writing ----------------------------- */

  function setNativeValue(el, value) {
    const proto = el.tagName === 'TEXTAREA' ? window.HTMLTextAreaElement.prototype : window.HTMLInputElement.prototype;
    const desc = Object.getOwnPropertyDescriptor(proto, 'value');
    if (desc && desc.set) desc.set.call(el, value); else el.value = value;
    el.dispatchEvent(new Event('input', { bubbles: true }));
    el.dispatchEvent(new Event('change', { bubbles: true }));
    el.dispatchEvent(new Event('blur', { bubbles: true }));
  }

  function fillTextLike(el, rawValue) {
    let value = String(rawValue);
    const type = String(el.type || 'text').toLowerCase();
    if (type === 'number') {
      const compact = value.replace(/,/g, '');
      if (!/^-?\d+(\.\d+)?$/.test(compact)) return 'no_match';
      value = compact;
    } else if (type === 'date') {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(value)) return 'no_match';
    } else if (type === 'month') {
      if (!/^\d{4}-\d{2}$/.test(value)) return 'no_match';
    } else if (type === 'url' && !/^[a-z][a-z0-9+.-]*:/i.test(value)) {
      value = 'https://' + value;
    }
    try { setNativeValue(el, value); } catch (_) { return 'no_match'; }
    return String(el.value) === value ? 'filled' : 'no_match';
  }

  function isPlaceholderOption(opt) {
    if (!opt) return true;
    if (opt.disabled) return true;
    const t = norm(opt.textContent);
    const v = String(opt.value == null ? '' : opt.value).trim();
    if (v === '') return true;
    if (/^(select|choose|please select|please choose|select one|choose one|pick one|make a selection|none|none selected|--+|)$/.test(t)) return true;
    return false;
  }

  function selectHasRealValue(el) {
    const opt = el.options[el.selectedIndex];
    return Boolean(opt && !isPlaceholderOption(opt));
  }

  function optionTargets(key, value) {
    const base = norm(value);
    const out = new Set();
    if (!base) return [];
    out.add(base);
    if (key === 'country') {
      const aliases = COUNTRY_ALIASES[base] || [];
      for (const a of aliases) out.add(a);
    }
    if (key === 'region') {
      if (US_STATES[base]) out.add(US_STATES[base]);
      if (US_STATE_CODES[base]) out.add(US_STATE_CODES[base]);
      if (US_STATES[base]) out.add(base);
    }
    return Array.from(out);
  }

  function fillSelect(el, key, value) {
    if (selectHasRealValue(el)) return 'already';
    const targets = optionTargets(key, value);
    if (!targets.length) return 'no_value';
    const isYesNo = key === 'legallyAuthorizedToWork' || key === 'requiresSponsorship' || key === 'willingToRelocate';
    let match = null;
    let prefixMatch = null;
    for (const opt of el.options) {
      if (isPlaceholderOption(opt)) continue;
      const ot = norm(opt.textContent);
      const ov = norm(opt.value);
      if (targets.indexOf(ot) !== -1 || targets.indexOf(ov) !== -1) { match = opt; break; }
      if (!prefixMatch && isYesNo) {
        for (const t of targets) {
          if (ot === t || ot.indexOf(t + ' ') === 0) { prefixMatch = opt; break; }
        }
      }
    }
    const chosen = match || prefixMatch;
    if (!chosen) return 'no_match';
    try {
      const desc = Object.getOwnPropertyDescriptor(window.HTMLSelectElement.prototype, 'value');
      if (desc && desc.set) desc.set.call(el, chosen.value); else el.value = chosen.value;
      el.dispatchEvent(new Event('input', { bubbles: true }));
      el.dispatchEvent(new Event('change', { bubbles: true }));
      el.dispatchEvent(new Event('blur', { bubbles: true }));
    } catch (_) { return 'no_match'; }
    return el.value === chosen.value ? 'filled' : 'no_match';
  }

    /* ----------------------- Radios, inventory & binding ---------------------- */

  const PLANS = new Map();
  const PLAN_TTL_MS = 3 * 60 * 1000;
  const MAX_PLANS = 8;
  let planCounter = 0;

  function makePlanToken() {
    planCounter++;
    return 'plan-' + Date.now().toString(36) + '-' + planCounter + '-' + Math.random().toString(36).slice(2, 10);
  }

  function collectRadioGroups() {
    const groups = new Map();
    const radios = Array.from(document.querySelectorAll('input[type="radio"]'));
    for (const r of radios) {
      if (r.disabled || !isVisible(r)) continue;
      const name = r.name || '';
      if (!name) continue;
      let formKey = 'doc';
      if (r.form) {
        if (!r.form.__jpFormId) r.form.__jpFormId = 'f' + Math.random().toString(36).slice(2, 8);
        formKey = r.form.__jpFormId;
      }
      const key = formKey + '::' + name;
      if (!groups.has(key)) groups.set(key, []);
      groups.get(key).push(r);
    }
    return Array.from(groups.values());
  }

  function radioOptionText(r) {
    let text = labelText(r);
    if (!text && r.parentElement) text = norm(r.parentElement.textContent);
    return text;
  }

  function classifyYesNo(text) {
    const t = norm(text);
    if (!t) return '';
    if (/^yes\b/.test(t) || t === 'y') return 'yes';
    if (/^no\b/.test(t) || t === 'n') return 'no';
    return '';
  }

  function labelTextByIds(ids) {
    let out = '';
    for (const id of String(ids || '').split(/\s+/)) {
      const el = document.getElementById(id);
      if (el && el.textContent) out += ' ' + el.textContent;
    }
    return out;
  }

  function radioGroupQuestion(radios) {
    const first = radios[0];
    const candidates = [];
    const fieldset = first.closest('fieldset');
    if (fieldset) {
      const legend = fieldset.querySelector('legend');
      if (legend) candidates.push(legend.textContent);
      const labelledby = fieldset.getAttribute('aria-labelledby');
      if (labelledby) candidates.push(labelTextByIds(labelledby));
    }
    const roleGroup = first.closest('[role="radiogroup"]');
    if (roleGroup) {
      const labelledby = roleGroup.getAttribute('aria-labelledby');
      if (labelledby) candidates.push(labelTextByIds(labelledby));
      candidates.push(roleGroup.getAttribute('aria-label') || '');
    }
    candidates.push(deCamel(first.name || ''));
    // Nearest ancestor that contains only this radio pair; useful for div-based forms.
    let anc = first.parentElement;
    for (let depth = 0; anc && depth < 6; depth++, anc = anc.parentElement) {
      const contained = anc.querySelectorAll('input[type="radio"]');
      if (contained.length === 2) {
        const text = norm(anc.textContent);
        if (text && text.length < 600) candidates.push(text);
        break;
      }
    }
    for (const c of candidates) {
      const key = matchYesNoQuestion(c);
      if (key) return key;
    }
    return null;
  }

  function radioGroupLabel(radios) {
    const first = radios[0];
    let text = '';
    const fieldset = first.closest('fieldset');
    if (fieldset) {
      const legend = fieldset.querySelector('legend');
      if (legend && legend.textContent) text = legend.textContent;
      if (!text.trim()) {
        const labelledby = fieldset.getAttribute('aria-labelledby');
        if (labelledby) text = labelTextByIds(labelledby);
      }
    }
    if (!text.trim()) {
      const roleGroup = first.closest('[role="radiogroup"]');
      if (roleGroup) {
        text = roleGroup.getAttribute('aria-label') || '';
        if (!text.trim()) {
          const labelledby = roleGroup.getAttribute('aria-labelledby');
          if (labelledby) text = labelTextByIds(labelledby);
        }
      }
    }
    if (!text.trim()) {
      let anc = first.parentElement;
      for (let depth = 0; anc && depth < 6; depth++, anc = anc.parentElement) {
        const contained = anc.querySelectorAll('input[type="radio"]');
        if (contained.length === 2) {
          const raw = String(anc.textContent || '').replace(/\s+/g, ' ').trim();
          if (raw) { text = raw; break; }
        }
      }
    }
    if (!text.trim()) text = displayLabel(first);
    return truncate(String(text).replace(/\s+/g, ' ').replace(/^\s*\*+\s*/, '').trim(), 70) || 'Unlabelled choice';
  }

  /*
   * Build the complete reviewed field inventory from the live DOM. Each entry
   * keeps the actual element node(s) plus a structural identity (tag, type,
   * descriptor, option texts, label). The content script never re-queries for
   * new fields during filling: it may only write these exact nodes, and any
   * difference in the live inventory aborts the whole fill.
   */
  function collectInventory(includeResume) {
    const entries = [];
    const candidates = Array.from(document.querySelectorAll('input, select, textarea'));
    for (const el of candidates) {
      const tag = el.tagName;
      const type = String(el.type || (tag === 'SELECT' ? 'select' : tag === 'TEXTAREA' ? 'textarea' : 'text')).toLowerCase();
      if (['hidden', 'file', 'radio', 'checkbox', 'submit', 'button', 'reset', 'image', 'password', 'search'].indexOf(type) !== -1) continue;
      if (el.disabled || el.readOnly) continue;
      if (hasUnsafeAutocomplete(el)) continue;
      if (!isVisible(el)) continue;
      const key = fieldKey(el);
      if (!key) continue;
      entries.push({
        kind: 'control', tag: tag, type: type, key: key,
        node: el, nodes: [el],
        label: displayLabel(el),
        identity: tag + '|' + type + '|' + descriptor(el)
      });
    }

    for (const group of collectRadioGroups()) {
      if (group.length !== 2) continue;
      const kinds = group.map(function (r) { return classifyYesNo(radioOptionText(r)); });
      if (!((kinds[0] === 'yes' && kinds[1] === 'no') || (kinds[0] === 'no' && kinds[1] === 'yes'))) continue;
      const key = radioGroupQuestion(group);
      if (!key) continue;
      entries.push({
        kind: 'radio', tag: 'RADIO', type: 'radio', key: key,
        node: group[0], nodes: group,
        label: radioGroupLabel(group),
        identity: 'radio|' + group.map(function (r) { return radioOptionText(r) + '|' + descriptor(r); }).join('||')
      });
    }
    if (includeResume) {
      const targets = candidates.filter(el => {
        if (el.type !== 'file' || el.disabled || el.multiple || !isVisible(el)) return false;
        const label = descriptor(el);
        const accept = el.accept.toLowerCase().split(',').map(item => item.trim());
        return /\b(?:resume|cv|curriculum vitae)\b/.test(label) && !HARD_SKIP.test(label) &&
          (!el.accept || accept.some(item => ['.pdf','application/pdf','*/*'].includes(item)));
      });
      if (targets.length === 1) {
        const file = targets[0];
        entries.push({kind:'file', tag:'INPUT', type:'file', key:'resume', node:file, nodes:[file],
          label:displayLabel(file), identity:descriptor(file) + '|' + file.accept});
      }
    }
    return entries;
  }

  function entryHasValue(entry) {
    if (entry.kind === 'radio') return entry.nodes.some(function (r) { return r.checked; });
    return !controlIsEmpty(entry.node);
  }

  function controlIsEmpty(el) {
    const tag = el.tagName;
    const type = String(el.type || '').toLowerCase();
    if (type === 'file') return !(el.files && el.files.length > 0);
    if (type === 'radio') {
      if (!el.name) return !el.checked;
      const scope = el.form || document;
      return !Array.from(scope.querySelectorAll('input[type="radio"]')).some(function (r) { return r.name === el.name && r.checked; });
    }
    if (type === 'checkbox') return !el.checked;
    if (tag === 'SELECT') return !selectHasRealValue(el);
    return String(el.value || '').trim() === '';
  }

  function hasUnsafeAutocomplete(el) {
    const bad = ['current-password', 'new-password', 'one-time-code', 'cc-number', 'cc-csc', 'cc-exp', 'cc-exp-month', 'cc-exp-year', 'cc-name', 'bday', 'sex'];
    return autocompleteTokens(el).some(function (t) { return bad.indexOf(t) !== -1; });
  }

  function missingRequired() {
    const labels = [];
    const seen = new Set();
    const controls = Array.from(document.querySelectorAll('input[required], select[required], textarea[required], input[aria-required="true"], select[aria-required="true"], textarea[aria-required="true"]'));
    for (const el of controls) {
      const type = String(el.type || '').toLowerCase();
      if (['hidden', 'submit', 'button', 'reset', 'image'].indexOf(type) !== -1) continue;
      if (el.disabled) continue;
      if (type !== 'file' && !isVisible(el)) continue;
      if (!controlIsEmpty(el)) continue;
      let label = '';
      if (type === 'radio') {
        const group = el.name ? Array.from((el.form || document).querySelectorAll('input[type="radio"]')).filter(function (r) { return r.name === el.name; }) : [el];
        const q = radioGroupQuestion(group);
        label = q || deCamel(el.name || '');
      } else if (type === 'file') {
        label = 'Resume / file upload';
      } else {
        label = labelText(el) || deCamel(el.name || el.id || '') || el.getAttribute('placeholder') || 'Required field';
      }
      label = truncate(label.replace(/^\s*\*+\s*/, ''), 48) || 'Required field';
      const key = (type === 'radio' ? 'radio:' + label : label).toLowerCase();
      if (!seen.has(key)) { seen.add(key); labels.push(label); }
    }
    return labels;
  }

  function countFileInputs() {
    return Array.from(document.querySelectorAll('input[type="file"]')).filter(function (el) { return !el.disabled; }).length;
  }

  /*
   * Compare the live form with the reviewed plan. Returns one of:
   * 'ok' | 'expired' | 'url_changed' | 'login_wall' | 'form_changed'.
   * Added, removed, replaced, hidden/disabled, or relabelled matching fields
   * all produce 'form_changed' so nothing unreviewed is filled.
   */
  function planStatus(plan) {
    if (!plan || Date.now() > plan.expiresAt) return 'expired';
    if (window.location.href !== plan.url) return 'url_changed';
    if (isVisiblePassword()) return 'login_wall';
    let live;
    try { live = collectInventory(plan.includeResume); } catch (_) { return 'form_changed'; }
    if (live.length !== plan.entries.length) return 'form_changed';
    for (let i = 0; i < live.length; i++) {
      const now = live[i];
      const then = plan.entries[i];
      if (now.kind !== then.kind || now.key !== then.key || now.tag !== then.tag || now.type !== then.type) return 'form_changed';
      if (now.label !== then.label || now.identity !== then.identity) return 'form_changed';
      if (now.node !== then.node) return 'form_changed';
      if (now.nodes.length !== then.nodes.length) return 'form_changed';
      for (let j = 0; j < now.nodes.length; j++) {
        if (now.nodes[j] !== then.nodes[j]) return 'form_changed';
      }
    }
    return 'ok';
  }

  function fillReviewedRadioGroup(entry, pack, stats) {
    const answer = norm(packValue(pack, entry.key));
    if (answer !== 'yes' && answer !== 'no') return;
    if (entry.nodes.some(function (r) { return r.checked; })) { stats.already++; return; }
    const kinds = entry.nodes.map(function (r) { return classifyYesNo(radioOptionText(r)); });
    const target = entry.nodes[kinds.indexOf(answer)];
    if (!target || target.disabled) { stats.noMatch++; return; }
    try { target.click(); } catch (_) { /* ignore */ }
    if (!target.checked) {
      target.checked = true;
      target.dispatchEvent(new Event('input', { bubbles: true }));
      target.dispatchEvent(new Event('change', { bubbles: true }));
    }
    if (target.checked) stats.filled++; else stats.noMatch++;
  }

  /* Fill ONLY the exact reviewed nodes/keys, revalidating before every write. */
  function fillReviewedPlan(plan, pack, attachment) {
    const stats = { filled: 0, already: 0, noValue: 0, noMatch: 0, files: countFileInputs(), requiredBlank: [], captcha: detectCaptcha(), abortedReason: '' };
    for (const entry of plan.entries) {
      const status = planStatus(plan);
      if (status !== 'ok') { stats.abortedReason = status; return stats; }
      if (entry.kind === 'file') {
        if (!attachment || !controlIsEmpty(entry.node)) continue;
        try {
          const bytes = Uint8Array.from(atob(attachment.data), ch => ch.charCodeAt(0));
          const transfer = new DataTransfer();
          transfer.items.add(new File([bytes], attachment.name, { type: 'application/pdf' }));
          entry.node.files = transfer.files;
          entry.node.dispatchEvent(new Event('input', { bubbles: true }));
          entry.node.dispatchEvent(new Event('change', { bubbles: true }));
          stats.attached = entry.node.files?.[0]?.name === attachment.name;
          if (stats.attached) stats.filled++;
        } catch { stats.attached = false; }
        continue;
      }
      const value = packValue(pack, entry.key);
      if (!value) { stats.noValue++; continue; }
      if (entry.kind === 'radio') {
        fillReviewedRadioGroup(entry, pack, stats);
        continue;
      }
      let outcome;
      if (entry.tag === 'SELECT') {
        outcome = fillSelect(entry.node, entry.key, value);
      } else {
        if (String(entry.node.value || '').trim() !== '') { stats.already++; continue; }
        outcome = fillTextLike(entry.node, value);
      }
      if (outcome === 'filled') stats.filled++;
      else if (outcome === 'already') stats.already++;
      else if (outcome === 'no_value') stats.noValue++;
      else stats.noMatch++;
    }
    // Catch a mutation triggered by the final input/change event too.
    const finalStatus = planStatus(plan);
    if (finalStatus !== 'ok') stats.abortedReason = finalStatus;
    stats.requiredBlank = missingRequired();
    return stats;
  }

/* ------------------------------ Scan & result ----------------------------- */

  function removeBanner() {
    const old = document.getElementById(BANNER_ID);
    if (old) old.remove();
  }

  function el(tag, className, text) {
    const node = document.createElement(tag);
    if (className) node.className = className;
    if (text != null) node.textContent = text;
    return node;
  }

  function bannerHost() {
    let host = document.getElementById(BANNER_ID);
    if (!host) {
      host = document.createElement('div');
      host.id = BANNER_ID;
      host.setAttribute('role', 'status');
      host.setAttribute('aria-live', 'polite');
      host.setAttribute('aria-label', 'JobPilot autofill status');
      (document.body || document.documentElement).appendChild(host);
    }
    host.textContent = '';
    return host;
  }

  // The page banner intentionally contains only counts and generic guidance.
  // It never renders profile values, answers, or the staged application pack.
  function showNotice(kind, title, lines, notes, job) {
    if (!document.body) return null;
    removeBanner();
    const host = bannerHost();
    host.className = 'jp-banner jp-banner--' + kind;

    const head = el('div', 'jp-banner-head');
    head.appendChild(el('span', 'jp-banner-brand', 'JobPilot'));
    const close = el('button', 'jp-banner-close', '×');
    close.type = 'button';
    close.setAttribute('aria-label', 'Dismiss JobPilot notice');
    close.addEventListener('click', removeBanner);
    head.appendChild(close);
    host.appendChild(head);

    host.appendChild(el('div', 'jp-banner-title', title));
    if (job && (job.title || job.company)) {
      host.appendChild(el('div', 'jp-banner-job', [job.title, job.company].filter(Boolean).join(' · ')));
    }
    for (const line of lines || []) if (line) host.appendChild(el('p', 'jp-banner-text', line));
    if (notes && notes.length) {
      const list = el('ul', 'jp-banner-list');
      const shown = notes.slice(0, 6);
      for (const note of shown) list.appendChild(el('li', '', note));
      if (notes.length > shown.length) list.appendChild(el('li', '', '+' + (notes.length - shown.length) + ' more'));
      host.appendChild(list);
    }
    host.appendChild(el('div', 'jp-banner-foot', 'JobPilot never clicks Submit or Next. Review every value and submit on the company site yourself.'));
    return host;
  }

  function displayLabel(el) {
    let text = '';
    if (el.labels && el.labels.length) {
      for (const label of el.labels) if (label.textContent) text += ' ' + label.textContent;
    }
    if (!text.trim()) text = el.getAttribute('aria-label') || el.getAttribute('placeholder') || el.getAttribute('title') || '';
    if (!text.trim()) text = deCamel(el.getAttribute('name') || el.id || '');
    return truncate(String(text).replace(/\s+/g, ' ').replace(/^\s*\*+\s*/, '').trim(), 60) || 'Unlabelled field';
  }

  // Returns only field labels and mapping status plus an opaque plan token for
  // the service worker. No profile data and no existing field values are read
  // into the response. The actual reviewed nodes stay in this isolated world.
  function scanFields(includeResume) {
    const files = countFileInputs();
    const captcha = detectCaptcha();
    if (isVisiblePassword()) return { ok: true, loginWall: true, fields: [], files: files, captcha: captcha, planToken: null };

    const entries = collectInventory(includeResume);
    const token = makePlanToken();
    PLANS.set(token, {
      token: token,
      includeResume,
      url: window.location.href,
      expiresAt: Date.now() + PLAN_TTL_MS,
      entries: entries
    });
    while (PLANS.size > MAX_PLANS) {
      const oldest = PLANS.keys().next().value;
      PLANS.delete(oldest);
    }

    const seen = new Set();
    const fields = [];
    for (const entry of entries) {
      const id = entry.kind + ':' + entry.key + ':' + entry.label.toLowerCase();
      if (seen.has(id)) continue;
      seen.add(id);
      fields.push({ key: entry.key, label: entry.label, status: entryHasValue(entry) ? 'already-filled' : 'blank' });
    }
    return { ok: true, loginWall: false, fields: fields.slice(0, 60), files: files, captcha: captcha, planToken: token };
  }

  function renderResultBanner(stats, job) {
    const manualNotes = [];
    if (stats.files > 0) manualNotes.push(stats.attached ? 'Resume attached. Check the file on the form.' : 'Check the file fields and attach your resume if needed.');
    for (const label of stats.requiredBlank.slice(0, 6)) manualNotes.push('Still blank: ' + label);
    if (stats.captcha) manualNotes.push('A CAPTCHA is present — complete it yourself. JobPilot never interacts with CAPTCHAs.');
    if (stats.already > 0 && stats.filled > 0) manualNotes.push(stats.already + ' already-filled field' + (stats.already === 1 ? ' was' : 's were') + ' left untouched.');

    if (stats.filled > 0) {
      showNotice('success', 'Application fields filled', [
        'Filled ' + stats.filled + ' field' + (stats.filled === 1 ? '' : 's') + ' on this page. Nothing was submitted.',
        'Check every value and attachment, then submit on the company site yourself.'
      ], manualNotes, job);
    } else if (stats.already > 0) {
      showNotice('success', 'Matching fields already have values', [
        'Found ' + stats.already + ' matching field' + (stats.already === 1 ? '' : 's') + ' that already contained a value. JobPilot left them untouched. Nothing was submitted.',
        'If this is a later step of the application, reopen the JobPilot popup after it loads.'
      ], manualNotes, job);
    } else if (stats.noValue > 0) {
      showNotice('blocked', 'Matching fields found, but answers are blank', [
        'JobPilot will not guess answers. Add the missing details in your local profile (Application answers), stage the application again, and confirm in the popup.'
      ], manualNotes, job);
    } else {
      showNotice('idle', 'No matching application fields found', [
        'The form may be on another step or inside an embedded frame. Complete custom questions and essays yourself.',
        'You can fill the form yourself using the Application kit in JobPilot.'
      ], manualNotes, job);
    }
  }

  /* ------------------------------- Entry point ------------------------------- */

  function ensureBody() {
    if (document.body) return Promise.resolve();
    return new Promise(function (resolve) { document.addEventListener('DOMContentLoaded', resolve, { once: true }); });
  }

  function packExpired(meta) {
    return Boolean(meta && meta.expiresAt && Date.now() > meta.expiresAt);
  }

  async function runFill(pack, job, meta, attachment) {
    await ensureBody();

    if (packExpired(meta)) {
      showNotice('blocked', 'This staged approval has expired', [
        'The staged application and its review are valid for a limited time. Nothing was filled.',
        'Return to JobPilot, stage the application again, then reopen the JobPilot popup on this page.'
      ], [], job);
      return { ok: false, reason: 'expired' };
    }

    // Defence in depth: the service worker already compared the live tab URL
    // to the reviewed URL. Check the page's own URL again right before filling.
    if (!meta || typeof meta.reviewedUrl !== 'string' || meta.reviewedUrl !== window.location.href) {
      showNotice('blocked', 'This page changed after review', [
        'The page URL is different from the URL you reviewed in the JobPilot popup. Nothing was filled.',
        'Reopen the JobPilot popup on the page you want to fill and review it again.'
      ], [], job);
      return { ok: false, reason: 'url_changed' };
    }

    if (!pack || (!pack.fullName && !pack.email)) {
      showNotice('idle', 'No application is staged in the helper', [
        'In JobPilot, stage the application, open the company site, then click the JobPilot toolbar icon and review the popup.',
        'The staged pack is kept in browser-session memory for 15 minutes and is never uploaded.'
      ], [], null);
      return { ok: false, reason: 'no_pack' };
    }

    if (isVisiblePassword()) {
      showNotice('blocked', 'Login or account creation needs you', [
        'This page shows a password field. JobPilot never fills passwords, creates accounts, or bypasses login. No fields were changed.',
        'Sign in or create the account yourself, then reopen the JobPilot popup on the application form.'
      ], [], job);
      return { ok: false, reason: 'login_wall' };
    }

    // Consume the reviewed field plan. It is single-use and tied to the exact
    // nodes/labels that the popup displayed.
    const planToken = typeof meta.planToken === 'string' ? meta.planToken : '';
    const plan = planToken ? PLANS.get(planToken) : null;
    if (planToken) PLANS.delete(planToken);
    if (!plan) {
      showNotice('blocked', 'This review is no longer valid', [
        'JobPilot could not find the exact field review that was confirmed in the popup. Nothing was filled.',
        'Reopen the JobPilot popup and review the form again.'
      ], [], job);
      return { ok: false, reason: 'no_review' };
    }

    const precheck = planStatus(plan);
    if (precheck === 'login_wall') {
      showNotice('blocked', 'Login or account creation needs you', [
        'This page shows a password field. JobPilot never fills passwords, creates accounts, or bypasses login. No fields were changed.',
        'Sign in or create the account yourself, then reopen the JobPilot popup on the application form.'
      ], [], job);
      return { ok: false, reason: 'login_wall' };
    }
    if (precheck === 'expired') {
      showNotice('blocked', 'This review has expired', [
        'The reviewed field list is too old. Nothing was filled.',
        'Reopen the JobPilot popup and review the form again.'
      ], [], job);
      return { ok: false, reason: 'expired' };
    }
    if (precheck === 'url_changed') {
      showNotice('blocked', 'This page changed after review', [
        'The page URL is different from the URL you reviewed. Nothing was filled.',
        'Reopen the JobPilot popup on the page you want to fill and review it again.'
      ], [], job);
      return { ok: false, reason: 'url_changed' };
    }
    if (precheck !== 'ok') {
      showNotice('blocked', 'The form changed after review', [
        'Fields, labels, or the form layout changed after you reviewed them in the popup. Nothing was filled.',
        'Reopen the JobPilot popup and review the current form before filling.'
      ], [], job);
      return { ok: false, reason: 'form_changed' };
    }

    const stats = fillReviewedPlan(plan, pack, attachment);
    if (stats.abortedReason) {
      const reason = stats.abortedReason === 'login_wall' ? 'login_wall'
        : (stats.abortedReason === 'url_changed' ? 'url_changed'
          : (stats.abortedReason === 'expired' ? 'expired' : 'form_changed'));
      const partial = stats.filled > 0;
      const message = partial
        ? 'The form changed during filling. Filled ' + stats.filled + ' reviewed field' + (stats.filled === 1 ? '' : 's') + ' before stopping; nothing else was touched. Review the page and reopen the popup.'
        : 'The form changed after you reviewed it. Nothing was filled. Reopen the popup and review the current form.';
      showNotice('blocked', partial ? 'Form changed — fill stopped partway' : 'The form changed after review', [
        message,
        'JobPilot only writes the exact reviewed fields and rechecks the whole form before every write. It never retries into newly added or changed fields.'
      ], [], job);
      return { ok: false, reason: reason, stats: stats, message: message };
    }

    renderResultBanner(stats, job);
    return { ok: true, stats: stats };
  }

  // Only the extension's own service worker can ask for a scan or a fill.
  // Filling is never exposed as an in-page button: the user must confirm the
  // exact tab + URL in the trusted extension popup first.
  chrome.runtime.onMessage.addListener(function (message, sender, sendResponse) {
    if (!sender || sender.id !== chrome.runtime.id) return undefined;
    if (!message || (message.type !== 'JP_SCAN' && message.type !== 'JP_FILL')) return undefined;
    let task;
    if (message.type === 'JP_SCAN') {
      task = ensureBody().then(function () { return scanFields(message.includeResume === true); });
    } else {
      task = runFill(message.pack, message.job, message.meta, message.attachment);
    }
    task.then(function (result) { sendResponse(result); })
      .catch(function (err) { sendResponse({ ok: false, reason: 'error', message: String(err && err.message || err) }); });
    return true;
  });
})();
