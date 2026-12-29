'use strict';

const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');
const vm = require('vm');
const { launchBrowser, sleep } = require('./helpers/cdp.js');

const EXT_DIR = path.join(__dirname, '..', 'extension');
const backgroundSource = fs.readFileSync(path.join(EXT_DIR, 'background.js'), 'utf8');
const contentSource = fs.readFileSync(path.join(EXT_DIR, 'content.js'), 'utf8');
const popupSource = fs.readFileSync(path.join(EXT_DIR, 'popup.js'), 'utf8');
const popupHtml = fs.readFileSync(path.join(EXT_DIR, 'popup.html'), 'utf8');
const manifest = JSON.parse(fs.readFileSync(path.join(EXT_DIR, 'manifest.json'), 'utf8'));

const EXT_ID = 'ejlgdickaalagbaoplhpijjbhffodpnd';
const POPUP_SENDER = { id: EXT_ID, url: 'chrome-extension://' + EXT_ID + '/popup.html' };

function loadBackground(initialTab) {
  const listeners = {};
  const session = {};
  const calls = { exec: [], css: [], fills: [], scans: 0, badges: [], scripts: 0 };
  let activeTab = initialTab || { id: 42, url: 'https://jobs.example.test/apply/42' };
  const chrome = {
    runtime: {
      id: EXT_ID,
      onMessageExternal: { addListener: function (fn) { listeners.external = fn; } },
      onMessage: { addListener: function (fn) { listeners.popup = fn; } },
      getManifest: function () { return { version: manifest.version }; }
    },
    storage: {
      session: {
        get: async function (key) { const out = {}; if (Object.prototype.hasOwnProperty.call(session, key)) out[key] = JSON.parse(JSON.stringify(session[key])); return out; },
        set: async function (obj) { for (const k of Object.keys(obj)) session[k] = JSON.parse(JSON.stringify(obj[k])); },
        remove: async function (key) { delete session[key]; }
      }
    },
    action: {
      setBadgeText: async function (o) { calls.badges.push(o.text); },
      setBadgeBackgroundColor: async function () {}
    },
    scripting: {
      executeScript: async function (o) { calls.exec.push(o); await sleep(1); },
      insertCSS: async function (o) { calls.css.push(o); }
    },
    tabs: {
      query: async function () { return [JSON.parse(JSON.stringify(activeTab))]; },
      get: async function (tabId) {
        if (!activeTab || activeTab.id !== tabId) throw new Error('No tab with id ' + tabId);
        return JSON.parse(JSON.stringify(activeTab));
      },
      sendMessage: async function (tabId, msg) {
        if (msg.type === 'JP_SCAN') {
          calls.scans++;
          if (msg.includeResume) return { ok:true, fields:[{key:'resume',label:'Resume',status:'blank'}], files:1, planToken:'file-test' };
          return { ok: true, loginWall: false, fields: [{ key: 'firstName', label: 'First name', status: 'blank' }, { key: 'email', label: 'Email', status: 'blank' }], files: 1, captcha: false, planToken: 'plan-test-1' };
        }
        if (msg.type === 'JP_FILL') {
          calls.fills.push({ tabId: tabId, msg: JSON.parse(JSON.stringify(msg)) });
          return { ok: true, stats: { filled: 2, already: 0, noMatch: 0, noValue: 0, files: 1, requiredBlank: [], captcha: false } };
        }
        return { ok: false };
      },
      onUpdated: { addListener: function (fn) { listeners.updated = fn; } }
    }
  };
  const context = vm.createContext({
    chrome: chrome, URL: URL, Date: Date, JSON: JSON, crypto: crypto.webcrypto,
    setTimeout: setTimeout, clearTimeout: clearTimeout, console: console
  });
  vm.runInContext(backgroundSource, context, { filename: 'extension/background.js' });

  function withTimeout(register) {
    return new Promise(function (resolve, reject) {
      const timer = setTimeout(function () { reject(new Error('listener did not respond within 3s')); }, 3000);
      const ret = register(function (resp) { clearTimeout(timer); resolve(resp); });
      if (ret !== true) { clearTimeout(timer); reject(new Error('listener did not keep the message channel open')); }
    });
  }
  function sendExternal(message, sender) {
    return withTimeout(function (respond) { return listeners.external(message, sender, respond); });
  }
  function sendPopup(message, sender) {
    const who = sender === undefined ? POPUP_SENDER : sender;
    return withTimeout(function (respond) { return listeners.popup(message, who, respond); });
  }
  return {
    sendExternal: sendExternal, sendPopup: sendPopup, calls: calls, session: session,
    reviews: function () { return vm.runInContext('reviewSessions', context); },
    setTab: function (tab) { activeTab = JSON.parse(JSON.stringify(tab)); },
    navigate: function (url) { activeTab.url = url; if (listeners.updated) listeners.updated(activeTab.id, { url: url }); },
    triggerUpdate: function (tabId, change) { if (listeners.updated) listeners.updated(tabId, change); }
  };
}

async function queuePack(bg, overrides) {
  const o = overrides || {};
  return bg.sendExternal({
    type: 'JOBPILOT_QUEUE_PACK',
    attachment: o.attachment,
    resumeReviewed: true,
    pdf: { ok: true, pageCountKnown: true, pages: 1, onePage: true, downloadAllowed: true, ...o.pdf },
    pack: o.pack || {
      fullName: 'Jordan Avery', firstName: 'Jordan', lastName: 'Avery', email: 'jordan.avery@example.test', phone: '+1 555 010 0042',
      secretExtra: 'DROP_ME', sourceLatex: 'DROP_LATEX',
      answers: { desiredSalary: 'USD 125,000', legallyAuthorizedToWork: 'Yes', requiresSponsorship: 'No', password: 'DROP_PASSWORD' }
    },
    job: { title: 'Senior Python Platform Engineer', company: 'Acme Data Works (Synthetic)', location: 'Bengaluru', remote: false,
      applicationUrl: 'https://jobs.example.test/apply/42', extra: 'DROP_JOB',
      pay: { thresholdLpa: 15, thresholdInr: 1500000, status: 'eligible', canProceed: true,
        excludedByRule: false, reviewRequired: false, converted: { lowLpa: 18, highLpa: 20 },
        confidence: 'high', ambiguities: [], posted: { text: '18-20 LPA' }, ...o.pay }, ...o.job }
  }, { origin: 'http://127.0.0.1:8765' });
}

test('manifest is MV3, popup-based, activeTab-only, with no host permissions or content scripts', () => {
  assert.equal(manifest.manifest_version, 3);
  assert.deepEqual(manifest.permissions.toSorted(), ['activeTab', 'scripting', 'storage']);
  assert.equal(manifest.host_permissions, undefined);
  assert.equal(manifest.content_scripts, undefined);
  assert.deepEqual(manifest.externally_connectable.matches, ['http://127.0.0.1/*', 'http://localhost/*']);
  assert.equal(manifest.action.default_popup, 'popup.html');
  assert.ok(manifest.key && manifest.key.length > 100, 'pinned extension key is present');
  assert.match(manifest.content_security_policy.extension_pages, /script-src 'self'/);
  assert.match(backgroundSource, /ALLOWED_APP_ORIGINS = \['http:\/\/127\.0\.0\.1:8765', 'http:\/\/localhost:8765'\]/);
  assert.ok(!backgroundSource.includes('onClicked'), 'toolbar clicks open the popup; no silent click-triggered injection');
  assert.ok(fs.existsSync(path.join(EXT_DIR, 'popup.js')) && fs.existsSync(path.join(EXT_DIR, 'popup.css')));
  assert.match(popupHtml, /<script src="popup\.js"><\/script>/);
  assert.ok(!/<script(?![^>]*\bsrc=)[^>]*>[\s\S]*?<\/script>/i.test(popupHtml), 'no inline script in the popup');
});

test('popup is the only pre-fill surface for facts and uses text-only rendering', () => {
  assert.ok(!contentSource.includes('JP_PREVIEW'), 'old in-page preview flow is removed');
  assert.ok(!/previewFacts|Staged pack expires|Review before filling/.test(contentSource), 'content script must not render profile previews');
  assert.ok(!/facts\s*:/.test(contentSource), 'content script never renders a facts list');
  assert.ok(popupSource.includes('JP_PREPARE_REVIEW') && popupSource.includes('JP_CONFIRM_FILL'));
  assert.ok(popupSource.includes('reviewedUrl: review.reviewedUrl') && popupSource.includes('tabId: review.tabId'));
  assert.ok(!/\.innerHTML\s*=/.test(popupSource), 'popup renders with textContent only');
  assert.ok(!/\.innerHTML\s*=/.test(fs.readFileSync(path.join(EXT_DIR, 'background.js'), 'utf8')));
  assert.ok(!/https?:\/\/(?!jobs\.example)/.test(popupSource.replace(/https:\/\/jobs\.example\.test/g, '')), 'popup has no remote endpoints of its own');
});

test('background only accepts jobs-app messages from the exact JobPilot origins on port 8765', async () => {
  const bg = loadBackground();
  for (const origin of ['http://127.0.0.1:8765', 'http://localhost:8765']) {
    const pong = await bg.sendExternal({ type: 'JOBPILOT_PING' }, { origin: origin });
    assert.equal(pong.ok, true, origin + ' must be accepted');
  }
  const rejected = [
    'http://127.0.0.1:8766', 'http://localhost:8766', 'http://127.0.0.1:3000', 'http://localhost',
    'https://127.0.0.1:8765', 'https://localhost:8765', 'http://127.0.0.1:8765.evil.test',
    'http://127.0.0.1.evil.test:8765', 'http://localhost.evil.test:8765', 'null', '', null, undefined
  ];
  for (const origin of rejected) {
    const resp = await bg.sendExternal({ type: 'JOBPILOT_PING' }, { origin: origin });
    assert.equal(resp.ok, false, String(origin) + ' must be rejected');
    assert.match(resp.error, /Only the local JobPilot app/i);
  }
  const badQueue = await bg.sendExternal({ type: 'JOBPILOT_QUEUE_PACK', pack: { fullName: 'Eve Example', email: 'eve@example.test' } }, { origin: 'http://127.0.0.1:9999' });
  assert.equal(badQueue.ok, false);
  assert.equal(bg.session.jobpilotPendingApplication, undefined);
});

test('background queues only sanitized facts from the app and assigns a fresh pack id', async () => {
  const bg = loadBackground();
  const queued = await queuePack(bg);
  assert.equal(queued.ok, true);
  const pending = bg.session.jobpilotPendingApplication;
  assert.equal(pending.pack.fullName, 'Jordan Avery');
  assert.equal(pending.pack.secretExtra, undefined);
  assert.equal(pending.pack.sourceLatex, undefined);
  assert.equal(pending.pack.answers.password, undefined);
  assert.equal(pending.pack.answers.desiredSalary, 'USD 125,000');
  assert.equal(pending.job.applicationUrl, 'https://jobs.example.test/apply/42');
  assert.equal(pending.job.extra, undefined);
  assert.match(pending.packId, /^pack-[0-9a-f]{24}$/);
  assert.ok(pending.expiresAt > Date.now() + 14 * 60 * 1000);

  const rejected = await bg.sendExternal({ type: 'JOBPILOT_QUEUE_PACK', pack: { fullName: '', email: '' } }, { origin: 'http://127.0.0.1:8765' });
  assert.equal(rejected.ok, false);
  for (const job of [{location:'Pune'}, {location:''}, {remote:true}]) {
    assert.equal((await queuePack(bg, {job})).ok, false);
  }
  const unsafeUrl = await queuePack(bg, { job: { applicationUrl: 'javascript:alert(1)' } });
  assert.equal(unsafeUrl.ok, false);
  assert.equal(bg.session.jobpilotPendingApplication, undefined);
});

test('helper rejects missing, excluded and unreviewed pay or unverified PDFs and invalidates old approvals', async () => {
  const bg = loadBackground();
  const reviewed = { status: 'unknown', reviewed: true, decision: 'user-reviewed', converted: null };
  for (const options of [
    { job: { pay: null } }, { pay: { status: 'ineligible' } },
    { pay: { converted: { lowLpa: 15, highLpa: 15 } } },
    { pay: { ...reviewed, converted: { lowLpa: 10, highLpa: 14 } } },
    { pay: { status: 'uncertain' } }, { pdf: { pages: 2 } }, { pdf: { pageCountKnown: false } }
  ]) {
    assert.equal((await queuePack(bg, { pay: reviewed })).ok, true);
    const review = await bg.sendPopup({ type: 'JP_PREPARE_REVIEW' });
    assert.equal(review.ok, true);
    assert.equal((await queuePack(bg, options)).ok, false);
    assert.equal(bg.session.jobpilotPendingApplication, undefined);
    assert.equal(bg.reviews().size, 0);
  }
  await queuePack(bg);
  const review = await bg.sendPopup({ type: 'JP_PREPARE_REVIEW' });
  bg.session.jobpilotPendingApplication.evidence.high = 15;
  assert.equal((await bg.sendPopup({ type: 'JP_CONFIRM_FILL', token: review.token,
    tabId: review.tabId, reviewedUrl: review.reviewedUrl })).ok, false);
  assert.equal(bg.calls.fills.length, 0);
});

test('popup messages are accepted only from this extension popup, never from web content senders', async () => {
  const bg = loadBackground();
  await queuePack(bg);
  const forged = [
    { id: EXT_ID, url: 'https://jobs.example.test/apply/42' },
    { id: 'other-extension-id', url: 'chrome-extension://other-extension-id/popup.html' },
    { id: EXT_ID, url: 'chrome-extension://' + EXT_ID + '/popup.html.evil' },
    { id: EXT_ID },
    null
  ];
  for (const sender of forged) {
    const resp = await bg.sendPopup({ type: 'JP_PREPARE_REVIEW' }, sender);
    assert.equal(resp.ok, false, JSON.stringify(sender));
    assert.equal(resp.reason, 'untrusted_sender');
  }
  assert.equal(bg.calls.exec.length, 0);
  assert.equal(bg.calls.scans, 0);
});

test('review lists site, exact URL, fields and facts in the popup; fill needs a confirmed token and never submits', async () => {
  const bg = loadBackground();
  await queuePack(bg);
  const review = await bg.sendPopup({ type: 'JP_PREPARE_REVIEW' });
  assert.equal(review.ok, true);
  assert.equal(review.tabId, 42);
  assert.equal(review.reviewedUrl, 'https://jobs.example.test/apply/42');
  assert.equal(review.expectedUrl, 'https://jobs.example.test/apply/42');
  assert.equal(review.siteMismatch, false);
  assert.match(review.token, /^review-[0-9a-f]{36}$/);
  assert.deepEqual(review.fields.map((f) => f.key), ['firstName', 'email']);
  assert.ok(review.facts.some((row) => row[0] === 'Email' && row[1] === 'jordan.avery@example.test'));
  assert.equal(review.files, 1);
  assert.equal(bg.calls.exec.length, 1, 'content script injected only when the popup prepares a review');
  assert.equal(bg.calls.fills.length, 0, 'preparing a review never fills');

  // Wrong tab id / URL value against a live token must not fill.
  const wrongTab = await bg.sendPopup({ type: 'JP_CONFIRM_FILL', token: review.token, tabId: 43, reviewedUrl: review.reviewedUrl });
  assert.equal(wrongTab.ok, false);
  assert.equal(wrongTab.reason, 'tab_changed');
  assert.equal(bg.calls.fills.length, 0, 'a failed token is consumed and never fills');

  const second = await bg.sendPopup({ type: 'JP_PREPARE_REVIEW' });
  const wrongUrlArg = await bg.sendPopup({ type: 'JP_CONFIRM_FILL', token: second.token, tabId: 42, reviewedUrl: 'https://jobs.example.test/apply/42?utm=other' });
  assert.equal(wrongUrlArg.ok, false);
  assert.equal(wrongUrlArg.reason, 'url_changed');
  assert.equal(bg.calls.fills.length, 0);

  const third = await bg.sendPopup({ type: 'JP_PREPARE_REVIEW' });
  const filled = await bg.sendPopup({ type: 'JP_CONFIRM_FILL', token: third.token, tabId: 42, reviewedUrl: third.reviewedUrl });
  assert.equal(filled.ok, true);
  assert.equal(filled.stats.filled, 2);
  assert.equal(bg.calls.fills.length, 1);
  const msg = bg.calls.fills[0].msg;
  assert.equal(msg.type, 'JP_FILL');
  assert.equal(msg.meta.tabId, 42);
  assert.equal(msg.meta.reviewedUrl, 'https://jobs.example.test/apply/42');
  assert.equal(msg.meta.planToken, 'plan-test-1', 'fill is bound to the scanned field plan from the same review');
  assert.equal(msg.pack.email, 'jordan.avery@example.test');
  assert.ok(msg.meta.expiresAt <= Date.now() + 2 * 60 * 1000 + 50);

  // Single-use token: replay is rejected.
  const replay = await bg.sendPopup({ type: 'JP_CONFIRM_FILL', token: third.token, tabId: 42, reviewedUrl: third.reviewedUrl });
  assert.equal(replay.ok, false);
  assert.equal(replay.reason, 'no_review');
  assert.equal(bg.calls.fills.length, 1);
});

test('same-origin different-job navigation after review aborts fill and requires a fresh review', async () => {
  const bg = loadBackground();
  await queuePack(bg);
  const review = await bg.sendPopup({ type: 'JP_PREPARE_REVIEW' });
  assert.equal(review.ok, true);

  // Same origin, different job path.
  bg.navigate('https://jobs.example.test/apply/99');
  const afterPath = await bg.sendPopup({ type: 'JP_CONFIRM_FILL', token: review.token, tabId: 42, reviewedUrl: review.reviewedUrl });
  assert.equal(afterPath.ok, false);
  assert.equal(afterPath.reason, 'no_review', 'tab update invalidates the token immediately');
  assert.equal(bg.calls.fills.length, 0);

  // Fresh review at job 99; navigate to a query-only variant and then a fragment-only variant.
  const review2 = await bg.sendPopup({ type: 'JP_PREPARE_REVIEW' });
  assert.equal(review2.reviewedUrl, 'https://jobs.example.test/apply/99');
  bg.navigate('https://jobs.example.test/apply/99?job=other');
  let res = await bg.sendPopup({ type: 'JP_CONFIRM_FILL', token: review2.token, tabId: 42, reviewedUrl: review2.reviewedUrl });
  assert.equal(res.ok, false);
  assert.equal(bg.calls.fills.length, 0);

  const review3 = await bg.sendPopup({ type: 'JP_PREPARE_REVIEW' });
  assert.equal(review3.reviewedUrl, 'https://jobs.example.test/apply/99?job=other');
  // Without a tab event (e.g. missed update), the live URL check still catches it.
  bg.setTab({ id: 42, url: 'https://jobs.example.test/apply/99?job=other#step-3' });
  res = await bg.sendPopup({ type: 'JP_CONFIRM_FILL', token: review3.token, tabId: 42, reviewedUrl: review3.reviewedUrl });
  assert.equal(res.ok, false);
  assert.equal(res.reason, 'url_changed');
  assert.equal(bg.calls.fills.length, 0);

  // Even a fresh popup review cannot authorize the old pack for another role.
  const review4 = await bg.sendPopup({ type: 'JP_PREPARE_REVIEW' });
  assert.equal(review4.reviewedUrl, 'https://jobs.example.test/apply/99?job=other#step-3');
  res = await bg.sendPopup({ type: 'JP_CONFIRM_FILL', token: review4.token, tabId: 42, reviewedUrl: review4.reviewedUrl });
  assert.equal(res.reason, 'destination_changed');
  assert.equal(bg.calls.fills.length, 0);
  await queuePack(bg, { job: { applicationUrl: review4.reviewedUrl } });
  const fresh = await bg.sendPopup({ type: 'JP_PREPARE_REVIEW' });
  res = await bg.sendPopup({ type: 'JP_CONFIRM_FILL', token: fresh.token, tabId: 42, reviewedUrl: fresh.reviewedUrl });
  assert.equal(res.ok, true);
  assert.equal(bg.calls.fills.length, 1);
  assert.equal(bg.calls.fills[0].msg.meta.reviewedUrl, 'https://jobs.example.test/apply/99?job=other#step-3');
});

test('different-site staged URL, tab switches, re-staged packs, and expiry all fail closed', async () => {
  const bg = loadBackground({ id: 7, url: 'https://ats.example.org/careers/apply?job=42' });
  await queuePack(bg);
  const mismatch = await bg.sendPopup({ type: 'JP_PREPARE_REVIEW' });
  assert.equal(mismatch.ok, true);
  assert.equal(mismatch.siteMismatch, true);
  assert.equal(mismatch.currentHost, 'ats.example.org');
  assert.equal(mismatch.expectedHost, 'jobs.example.test');
  // The popup must still require the confirmation box even for a same-origin URL.
  assert.match(popupSource, /checkbox\.addEventListener\('change'/);
  assert.match(popupSource, /fillBtn\.disabled = !checkbox\.checked \|\| busy \|\| !active/);
  assert.match(popupSource, /if \(!active \|\| busy \|\| !checkbox\.checked\) return;/);

  // A different tab id is refused.
  const otherTab = await bg.sendPopup({ type: 'JP_CONFIRM_FILL', token: mismatch.token, tabId: 8, reviewedUrl: mismatch.reviewedUrl });
  assert.equal(otherTab.ok, false);
  assert.equal(otherTab.reason, 'tab_changed');
  assert.equal(bg.calls.fills.length, 0);

  // Re-staging a pack clears outstanding reviews and changes the pack id.
  const review = await bg.sendPopup({ type: 'JP_PREPARE_REVIEW' });
  const oldPackId = bg.session.jobpilotPendingApplication.packId;
  assert.equal(bg.reviews().size, 1);
  await queuePack(bg);
  assert.notEqual(bg.session.jobpilotPendingApplication.packId, oldPackId);
  assert.equal(bg.reviews().size, 0);
  let res = await bg.sendPopup({ type: 'JP_CONFIRM_FILL', token: review.token, tabId: 7, reviewedUrl: review.reviewedUrl });
  assert.equal(res.ok, false);
  assert.equal(res.reason, 'no_review');

  // Manually rewinding a live token's expiry is still refused.
  const expiring = await bg.sendPopup({ type: 'JP_PREPARE_REVIEW' });
  for (const session of bg.reviews().values()) session.expiresAt = Date.now() - 1;
  res = await bg.sendPopup({ type: 'JP_CONFIRM_FILL', token: expiring.token, tabId: 7, reviewedUrl: expiring.reviewedUrl });
  assert.equal(res.ok, false);
  assert.equal(res.reason, 'review_expired');
  assert.equal(bg.calls.fills.length, 0);

  // No staged pack: no review, no injection, no fill.
  const empty = loadBackground();
  const none = await empty.sendPopup({ type: 'JP_PREPARE_REVIEW' });
  assert.equal(none.ok, false);
  assert.equal(none.reason, 'no_pack');
  assert.equal(empty.calls.exec.length, 0);
  assert.equal(empty.calls.fills.length, 0);
});

test('plain HTTP pages are refused and activeTab-injected content is never messaged for a review', async () => {
  const bg = loadBackground({ id: 5, url: 'http://jobs.example.test/apply/5' });
  await queuePack(bg);
  const res = await bg.sendPopup({ type: 'JP_PREPARE_REVIEW' });
  assert.equal(res.ok, false);
  assert.equal(res.reason, 'not_https');
  assert.equal(bg.calls.exec.length, 0);
  assert.equal(bg.calls.scans, 0);
  assert.equal(bg.calls.fills.length, 0);
});

/* ----------------------- content script in real Chrome --------------------- */

let browser = null;
// Start Chrome only for tests that actually need a DOM.
after(async () => { if (browser) await browser.close(); });

const FORM_HTML = `<!doctype html><html><head><meta charset="utf-8"><title>Synthetic application</title></head><body>
<h1>Apply to Acme Data Works (Synthetic)</h1>
<form id="app">
  <label for="firstName">First name</label><input id="firstName" name="firstName" autocomplete="given-name">
  <label for="lastName">Last name</label><input id="lastName" name="lastName" autocomplete="family-name">
  <label for="email">Email</label><input id="email" type="email" name="email">
  <label for="phone">Phone</label><input id="phone" type="tel" name="phone">
  <label for="salary">Desired salary</label><input id="salary" name="desiredSalary">
  <label for="authorized">Legally authorized to work?</label><select id="authorized" name="workAuth"><option value="">Select</option><option>Yes</option><option>No</option></select>
  <label for="cover">Cover letter</label><textarea id="cover" name="coverLetter"></textarea>
  <label for="resume">Resume</label><input id="resume" type="file" name="resume">
  <label for="hw">Honeypot</label><input id="hw" name="website" style="position:absolute;left:-9999px" autocomplete="off" tabindex="-1">
  <button type="submit" id="submitBtn" onclick="event.preventDefault(); window.__submitted = (window.__submitted || 0) + 1;">Submit application</button>
</form>
<script>window.__submitted = 0;</script>
</body></html>`;

const PACK = {
  version: 1, generatedAt: '2026-12-27T00:00:00.000Z',
  fullName: 'Jordan Avery', firstName: 'Jordan', lastName: 'Avery',
  email: 'jordan.avery@example.test', phone: '+1 555 010 0042', location: 'Portland, OR',
  currentCompany: 'Northwind Analytics (Synthetic)',
  answers: { desiredSalary: 'USD 125,000', legallyAuthorizedToWork: 'Yes', requiresSponsorship: 'No' }
};
const JOB = { title: 'Senior Python Platform Engineer', company: 'Acme Data Works (Synthetic)', applicationUrl: 'https://jobs.example.test/apply/42' };

async function openForm(html) {
  const doc = html || FORM_HTML;
  let page;
  if (process.env.JOBPILOT_TEST_DOM === 'jsdom') {
    page = require('./helpers/synthetic-form')(doc);
  } else {
    browser ??= await launchBrowser();
    page = await browser.newPage();
    await page.navigate('data:text/html;charset=utf-8,' + encodeURIComponent(doc) + '#step-1');
  }
  await page.evaluate(`window.chrome = { runtime: { id: 'jp-test-ext', onMessage: { addListener: function (fn) { window.__jpHandler = fn; } } } }; 'ok'`);
  await page.evaluate(contentSource + '\n; "injected"');
  return page;
}

async function sendToContent(page, message) {
  return page.evaluate(`new Promise(function (resolve) {
    var called = false;
    var timer = setTimeout(function () { resolve({ ok: false, reason: 'test_timeout' }); }, 5000);
    var ret = window.__jpHandler(${JSON.stringify(message)}, { id: 'jp-test-ext' }, function (resp) { clearTimeout(timer); called = true; resolve(resp); });
    if (ret !== true && !called) { clearTimeout(timer); resolve({ badReturn: ret }); }
  })`);
}

async function currentUrl(page) {
  return page.evaluate(`window.location.href`);
}

async function scan(page) {
  return sendToContent(page, { type: 'JP_SCAN' });
}

async function fill(page, pack, reviewedUrl, expiresAt, planToken) {
  let token = planToken;
  if (token === undefined) {
    const scanned = await scan(page);
    token = scanned && scanned.planToken ? scanned.planToken : null;
  }
  return sendToContent(page, { type: 'JP_FILL', pack: pack, job: JOB, meta: { tabId: 42, reviewedUrl: reviewedUrl, planToken: token, expiresAt: expiresAt || (Date.now() + 600000) } });
}

async function values(page) {
  return JSON.parse(await page.evaluate(`JSON.stringify({
    firstName: document.getElementById('firstName').value, lastName: document.getElementById('lastName').value,
    email: document.getElementById('email').value, phone: document.getElementById('phone').value,
    salary: document.getElementById('salary').value, authorized: document.getElementById('authorized').value,
    cover: document.getElementById('cover').value, honeypot: document.getElementById('hw').value, submitted: window.__submitted,
    bannerTitle: (document.querySelector('.jp-banner-title') || {}).textContent || '',
    bannerText: (document.getElementById('jobpilot-banner') || {}).textContent || '',
    hasButton: !!document.querySelector('#jobpilot-banner button.jp-banner-fill')
  })`));
}

test('content scan reports field labels only, never profile values, and modifies nothing', async () => {
  const page = await openForm();
  try {
    const url = await currentUrl(page);
    assert.ok(url.endsWith('#step-1'));
    const result = await scan(page);
    assert.equal(result.ok, true);
    assert.equal(result.loginWall, false);
    assert.equal(result.files, 1);
    assert.deepEqual(result.fields.map((f) => f.key).toSorted(), ['desiredSalary', 'email', 'firstName', 'lastName', 'legallyAuthorizedToWork', 'phone']);
    assert.ok(result.fields.some((f) => f.label === 'Email' && f.status === 'blank'));
    const raw = JSON.stringify(result);
    assert.ok(!raw.includes('Jordan') && !raw.includes('jordan.avery@') && !raw.includes('555 010'), 'scan must not contain profile values');
    const v = await values(page);
    assert.equal(v.firstName, '');
    assert.equal(v.email, '');
    assert.equal(v.hasButton, false, 'no in-page fill button exists');
    assert.equal(v.bannerText, '', 'scanning does not render a page banner');
    assert.equal(await page.evaluate(`document.body.textContent.includes('Jordan Avery')`), false, 'no profile data is in the site DOM before confirmation');
  } finally { page.close(); }
});

test('content fill requires the exact reviewed URL including fragment and rejects same-origin different-job URLs', async () => {
  const page = await openForm();
  try {
    const url = await currentUrl(page);
    const wrongSameOrigin = url.replace('#step-1', '#step-2');
    let resp = await fill(page, PACK, wrongSameOrigin);
    assert.equal(resp.ok, false);
    assert.equal(resp.reason, 'url_changed');
    let v = await values(page);
    assert.equal(v.firstName, '');
    assert.equal(v.email, '');
    assert.match(v.bannerTitle, /changed after review/i);
    assert.ok(!v.bannerText.includes('Jordan Avery') && !v.bannerText.includes('jordan.avery@'), 'blocked banner contains no profile facts');
    assert.equal(v.submitted, 0);

    const wrongQuery = url.replace('#step-1', '') + '?job=99#step-1';
    resp = await fill(page, PACK, wrongQuery);
    assert.equal(resp.ok, false);
    assert.equal(resp.reason, 'url_changed');
    v = await values(page);
    assert.equal(v.firstName, '', 'query/path change must not fill');

    resp = await fill(page, PACK, 'https://jobs.example.test/apply/99');
    assert.equal(resp.ok, false);
    assert.equal(resp.reason, 'url_changed');
    validateUnfilled(await values(page));
  } finally { page.close(); }
});

function validateUnfilled(v) {
  assert.equal(v.firstName, '');
  assert.equal(v.lastName, '');
  assert.equal(v.email, '');
  assert.equal(v.phone, '');
  assert.equal(v.salary, '');
  assert.equal(v.authorized, '');
  assert.equal(v.cover, '');
  assert.equal(v.submitted, 0);
}

test('content fill with the exact reviewed URL fills matching visible fields, never submits, and keeps facts out of the banner', async () => {
  const page = await openForm();
  try {
    const url = await currentUrl(page);
    const resp = await fill(page, PACK, url);
    assert.equal(resp.ok, true, JSON.stringify(resp));
    assert.equal(resp.stats.filled, 6);
    await page.waitFor(`((document.querySelector('.jp-banner-title') || {}).textContent || '').indexOf('Application fields filled') !== -1`, 5000, 'fill result banner');
    const v = await values(page);
    assert.equal(v.firstName, 'Jordan');
    assert.equal(v.lastName, 'Avery');
    assert.equal(v.email, 'jordan.avery@example.test');
    assert.equal(v.phone, '+1 555 010 0042');
    assert.equal(v.salary, 'USD 125,000');
    assert.equal(v.authorized, 'Yes');
    assert.equal(v.cover, '', 'cover letter must never be filled');
    assert.equal(v.honeypot, '', 'off-screen honeypot must never be filled');
    assert.equal(v.submitted, 0, 'helper must never submit the form');
    assert.equal(await page.evaluate(`document.getElementById('resume').files.length`), 0);
    assert.equal(v.hasButton, false, 'there is no in-page fill button to replay');
    assert.match(v.bannerText, /Filled 6 fields/);
    assert.ok(!v.bannerText.includes('Jordan') && !v.bannerText.includes('jordan.avery@') && !v.bannerText.includes('555 010'), 'page banner contains only counts, not facts');
  } finally { page.close(); }
});

test('login wall, missing pack, expired approval, and wrong-URL fills leave every field untouched', async () => {
  const loginHtml = FORM_HTML.replace('<form id="app">', '<form id="app"><label for="pw">Password</label><input id="pw" type="password" name="password">');
  const loginPage = await openForm(loginHtml);
  try {
    const url = await currentUrl(loginPage);
    const scanRes = await scan(loginPage);
    assert.equal(scanRes.loginWall, true);
    assert.equal(scanRes.fields.length, 0);
    const resp = await fill(loginPage, PACK, url);
    assert.equal(resp.ok, false);
    assert.equal(resp.reason, 'login_wall');
    validateUnfilled(await values(loginPage));
    assert.equal(await loginPage.evaluate(`document.getElementById('pw').value`), '');
    assert.equal(await loginPage.evaluate(`!!document.querySelector('.jp-banner-fill')`), false);
  } finally { loginPage.close(); }

  const page = await openForm();
  try {
    const url = await currentUrl(page);
    let resp = await fill(page, PACK, url, Date.now() - 1);
    assert.equal(resp.ok, false);
    assert.equal(resp.reason, 'expired');
    validateUnfilled(await values(page));
    assert.match((await values(page)).bannerTitle, /expired/i);

    resp = await fill(page, null, url);
    assert.equal(resp.ok, false);
    assert.equal(resp.reason, 'no_pack');
    validateUnfilled(await values(page));
    assert.match((await values(page)).bannerTitle, /No application is staged/i);

    // Wrong sender is ignored entirely.
    const ignored = await page.evaluate(`String(window.__jpHandler({ type: 'JP_FILL', pack: ${JSON.stringify(PACK)}, job: ${JSON.stringify(JOB)}, meta: { reviewedUrl: window.location.href } }, { id: 'evil' }, function () {}))`);
    assert.equal(ignored, 'undefined');
    validateUnfilled(await values(page));
  } finally { page.close(); }
});

test('reviewed field plan fails closed when a supported field is added, replaced, or relabelled after review', async () => {
  // Added field after review.
  let page = await openForm();
  try {
    const url = await currentUrl(page);
    const scanned = await scan(page);
    assert.ok(scanned.planToken);
    await page.evaluate(`(function () {
      var l = document.createElement('label'); l.htmlFor = 'addedLinkedin'; l.textContent = 'LinkedIn profile';
      var i = document.createElement('input'); i.id = 'addedLinkedin'; i.name = 'linkedin';
      document.getElementById('app').appendChild(l); document.getElementById('app').appendChild(i);
      return true;
    })()`);
    const resp = await fill(page, PACK, url, undefined, scanned.planToken);
    assert.equal(resp.ok, false);
    assert.equal(resp.reason, 'form_changed');
    validateUnfilled(await values(page));
    assert.equal(await page.evaluate(`document.getElementById('addedLinkedin').value`), '');
    assert.match((await values(page)).bannerTitle, /form changed/i);
  } finally { page.close(); }

  // Replaced node (same id/name/label, different DOM node) after review.
  page = await openForm();
  try {
    const url = await currentUrl(page);
    const scanned = await scan(page);
    await page.evaluate(`(function () { var old = document.getElementById('email'); old.replaceWith(old.cloneNode(true)); return true; })()`);
    const resp = await fill(page, PACK, url, undefined, scanned.planToken);
    assert.equal(resp.ok, false);
    assert.equal(resp.reason, 'form_changed');
    validateUnfilled(await values(page));
  } finally { page.close(); }

  // Relabelled field that maps to a different key after review.
  page = await openForm();
  try {
    const url = await currentUrl(page);
    const scanned = await scan(page);
    await page.evaluate(`(function () { document.querySelector('label[for="phone"]').textContent = 'LinkedIn URL'; document.getElementById('phone').name = 'linkedin'; return true; })()`);
    const resp = await fill(page, PACK, url, undefined, scanned.planToken);
    assert.equal(resp.ok, false);
    assert.equal(resp.reason, 'form_changed');
    validateUnfilled(await values(page));
  } finally { page.close(); }

  // Field made invisible after review (hidden from the live inventory).
  page = await openForm();
  try {
    const url = await currentUrl(page);
    const scanned = await scan(page);
    await page.evaluate(`(function () { document.getElementById('lastName').style.display = 'none'; return true; })()`);
    const resp = await fill(page, PACK, url, undefined, scanned.planToken);
    assert.equal(resp.ok, false);
    assert.equal(resp.reason, 'form_changed');
    validateUnfilled(await values(page));
  } finally { page.close(); }
});

test('event-driven mutation during fill stops immediately and never writes fields that changed or appeared after consent', async () => {
  // Adding a new supported field during the first write.
  let page = await openForm();
  try {
    const url = await currentUrl(page);
    const scanned = await scan(page);
    await page.evaluate(`(function () {
      document.getElementById('firstName').addEventListener('input', function () {
        if (document.getElementById('lateField')) return;
        var l = document.createElement('label'); l.htmlFor = 'lateField'; l.textContent = 'GitHub';
        var i = document.createElement('input'); i.id = 'lateField'; i.name = 'github';
        document.getElementById('app').appendChild(l); document.getElementById('app').appendChild(i);
      });
      return true;
    })()`);
    const resp = await fill(page, PACK, url, undefined, scanned.planToken);
    assert.equal(resp.ok, false);
    assert.equal(resp.reason, 'form_changed');
    assert.equal(resp.stats.filled, 1, 'only the first reviewed field was written before the mutation was detected');
    const v = await values(page);
    assert.equal(v.firstName, 'Jordan');
    assert.equal(v.lastName, '', 'later reviewed fields must not be written after the mutation');
    assert.equal(v.email, '');
    assert.equal(await page.evaluate(`document.getElementById('lateField').value`), '', 'newly added field must never be filled');
    assert.equal(v.submitted, 0);
    assert.match(v.bannerTitle, /stopped partway/i);
    assert.ok(!v.bannerText.includes('Jordan') && !v.bannerText.includes('jordan.avery@'), 'partial-fill banner contains no facts');
  } finally { page.close(); }

  // Relabelling a later field during the first write.
  page = await openForm();
  try {
    const url = await currentUrl(page);
    const scanned = await scan(page);
    await page.evaluate(`(function () {
      document.getElementById('firstName').addEventListener('input', function () {
        document.querySelector('label[for="email"]').textContent = 'LinkedIn profile';
      });
      return true;
    })()`);
    const resp = await fill(page, PACK, url, undefined, scanned.planToken);
    assert.equal(resp.ok, false);
    assert.equal(resp.reason, 'form_changed');
    assert.equal(resp.stats.filled, 1);
    const v = await values(page);
    assert.equal(v.firstName, 'Jordan');
    assert.equal(v.email, '', 'relabelled field must not be filled');
    assert.equal(v.phone, '');
    assert.equal(v.submitted, 0);
  } finally { page.close(); }

  // Replacing a later field node during the first write.
  page = await openForm();
  try {
    const url = await currentUrl(page);
    const scanned = await scan(page);
    await page.evaluate(`(function () {
      document.getElementById('firstName').addEventListener('input', function () {
        var old = document.getElementById('email');
        if (old) old.replaceWith(old.cloneNode(true));
      });
      return true;
    })()`);
    const resp = await fill(page, PACK, url, undefined, scanned.planToken);
    assert.equal(resp.ok, false);
    assert.equal(resp.reason, 'form_changed');
    assert.equal(resp.stats.filled, 1);
    const v = await values(page);
    assert.equal(v.firstName, 'Jordan');
    assert.equal(v.email, '', 'replacement node must not be filled');
    assert.equal(v.phone, '');
    assert.equal(v.submitted, 0);
  } finally { page.close(); }
});

test('field plan is single-use and a fill without a reviewed plan changes nothing', async () => {
  const page = await openForm();
  try {
    const url = await currentUrl(page);
    const scanned = await scan(page);
    let resp = await fill(page, PACK, url, undefined, null);
    assert.equal(resp.ok, false);
    assert.equal(resp.reason, 'no_review');
    validateUnfilled(await values(page));

    resp = await fill(page, PACK, url, undefined, 'plan-forged-token');
    assert.equal(resp.ok, false);
    assert.equal(resp.reason, 'no_review');
    validateUnfilled(await values(page));

    resp = await fill(page, PACK, url, undefined, scanned.planToken);
    assert.equal(resp.ok, true);
    assert.equal(resp.stats.filled, 6);

    await page.evaluate(`(function () { document.getElementById('firstName').value = ''; document.getElementById('lastName').value = ''; return true; })()`);
    resp = await fill(page, PACK, url, undefined, scanned.planToken);
    assert.equal(resp.ok, false);
    assert.equal(resp.reason, 'no_review');
    assert.equal((await values(page)).firstName, '', 'reusing a reviewed plan must not fill again');
  } finally { page.close(); }
});

test('staged PDF needs clear pay, a one-page proof, a matching reviewed tab and explicit attachment consent', async () => {
  const bg = loadBackground();
  const attachment = {name:'jobpilot-test.pdf',data:Buffer.from('%PDF-1.4\nfixture').toString('base64')};
  assert.equal((await queuePack(bg,{attachment,pdf:{pages:2}})).ok,false);
  assert.equal((await queuePack(bg,{attachment,pay:{status:'unknown',reviewed:true,decision:'user-reviewed'}})).ok,false);
  assert.equal((await queuePack(bg,{attachment:{...attachment,name:'../../bad.pdf'}})).ok,false);
  assert.equal((await queuePack(bg,{attachment})).ok,true);
  for (const attachResume of [false,true]) {
    const review = await bg.sendPopup({type:'JP_PREPARE_REVIEW'});
    assert.equal(review.attachmentName,attachment.name);
    assert.ok(!JSON.stringify(review).includes(attachment.data));
    const result = await bg.sendPopup({type:'JP_CONFIRM_FILL',token:review.token,tabId:review.tabId,reviewedUrl:review.reviewedUrl,attachResume});
    assert.equal(result.ok,true);
    assert.deepEqual(bg.calls.fills.at(-1).msg.attachment,attachResume?attachment:null);
  }
});

test('a confirmed resume goes into the visible resume input only, with no submission', async t => {
  if (process.env.JOBPILOT_TEST_DOM==='jsdom') return t.skip('Native DataTransfer requires a browser');
  const page=await openForm(FORM_HTML.replace('</form>', '<label>Cover letter<input type="file" id="letter"></label></form>'));
  try {
    const review=await sendToContent(page,{type:'JP_SCAN',includeResume:true});
    assert.equal(review.fields.filter(f=>f.key==='resume').length,1);
    const result=await sendToContent(page,{type:'JP_FILL',pack:PACK,job:JOB,
      attachment:{name:'resume.pdf',data:Buffer.from('%PDF-1.4\nfixture').toString('base64')},
      meta:{reviewedUrl:await currentUrl(page),planToken:review.planToken,expiresAt:Date.now()+60000}});
    assert.equal(result.stats.attached,true);
    assert.equal(await page.evaluate('document.getElementById("resume").files[0].name'),'resume.pdf');
    assert.equal(await page.evaluate('document.getElementById("letter").files.length'),0);
    assert.equal((await values(page)).submitted,0);
  } finally { page.close(); }
});

test('content script source accepts only scan/fill from its own worker and has no submit or click path', () => {
  assert.ok(!contentSource.includes('JP_PREVIEW'));
  assert.match(contentSource, /message\.type !== 'JP_SCAN' && message\.type !== 'JP_FILL'/);
  assert.match(contentSource, /sender\.id !== chrome\.runtime\.id/);
  assert.ok(!/requestSubmit|\.submit\s*\(/.test(contentSource));
  assert.ok(!/dispatchEvent\(new (Mouse)?Event\(['"]submit/.test(contentSource));
  assert.ok(!/jp-banner-fill/.test(contentSource), 'no in-page fill button remains');
  // The only call to .click() is for a radio option matching the confirmed answer.
  const clickCalls = contentSource.match(/\.click\s*\(/g) || [];
  assert.ok(clickCalls.length <= 1, 'unexpected DOM click call count: ' + clickCalls.length);
  assert.ok(!/querySelector[^;]*submit[^;]*\.click/i.test(contentSource));
});
