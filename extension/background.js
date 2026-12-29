/*
 * JobPilot Autofill Helper — MV3 service worker.
 *
 * Privacy design:
 *  - No host permissions. The helper receives temporary page access only when
 *    the user opens its toolbar popup (activeTab).
 *  - Application packs come only from the local JobPilot page via Chrome's
 *    externally_connectable messaging (origin-checked below) and live only in
 *    chrome.storage.session (memory, cleared when the browser closes).
 *  - Profile facts are shown ONLY in the extension popup (trusted extension
 *    origin), never in the employer page DOM before the user confirms.
 *  - Consent is single-use and bound to the exact tab id and the full reviewed
 *    URL (scheme, host, path, query, fragment). Any navigation or URL change
 *    between review and fill aborts and requires a fresh review.
 *  - Nothing is sent to JobPilot's server or any third party. There is no
 *    analytics, no remote code, and no "submit" action anywhere in this helper.
 */
'use strict';

const STORAGE_KEY = 'jobpilotPendingApplication';
const PACK_TTL_MS = 15 * 60 * 1000;
const REVIEW_TTL_MS = 2 * 60 * 1000;
const PACK_STRING_LIMIT = 500;
const MAX_PACK_JSON_CHARS = 16000;
// Only the local JobPilot app on its fixed default port may send application
// packs. The server intentionally refuses to start the helper flow on any
// other port, so a different local web app on another port cannot queue data.
const ALLOWED_APP_ORIGINS = ['http://127.0.0.1:8765', 'http://localhost:8765'];

const STRING_FIELDS = [
  'fullName', 'firstName', 'lastName', 'email', 'phone', 'location',
  'addressLine1', 'addressLine2', 'city', 'region', 'postalCode', 'country',
  'linkedin', 'github', 'website', 'currentCompany'
];
const ANSWER_FIELDS = [
  'legallyAuthorizedToWork', 'requiresSponsorship', 'willingToRelocate',
  'noticePeriod', 'desiredSalary', 'availableStartDate'
];

// Pending reviews live only in service-worker memory. If the worker restarts,
// tokens disappear and the user must review again — fail closed.
const reviewSessions = new Map();

function cleanString(value, max) {
  if (typeof value !== 'string' && typeof value !== 'number') return '';
  return String(value).replace(/\s+/g, ' ').trim().slice(0, max || PACK_STRING_LIMIT);
}

function sanitizePack(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return null;
  const pack = { version: 1, generatedAt: cleanString(raw.generatedAt, 40), answers: {} };
  for (const key of STRING_FIELDS) pack[key] = cleanString(raw[key]);
  const answers = raw.answers && typeof raw.answers === 'object' && !Array.isArray(raw.answers) ? raw.answers : {};
  for (const key of ANSWER_FIELDS) pack.answers[key] = cleanString(answers[key], key === 'legallyAuthorizedToWork' || key === 'requiresSponsorship' || key === 'willingToRelocate' ? 10 : PACK_STRING_LIMIT);
  return pack;
}

function cleanHttpUrl(value, max) {
  const s = cleanString(value, max || 500);
  if (!s) return '';
  try {
    const u = new URL(s);
    return u.protocol === 'http:' || u.protocol === 'https:' ? u.href : '';
  } catch (_) {
    return '';
  }
}

function cleanHttpsUrl(value, max) {
  const href = cleanHttpUrl(value, max || 1000);
  if (!href) return '';
  try {
    return new URL(href).protocol === 'https:' ? href : '';
  } catch (_) {
    return '';
  }
}

function sanitizeJob(raw) {
  const j = raw && typeof raw === 'object' ? raw : {};
  return {
    title: cleanString(j.title, 180),
    company: cleanString(j.company, 140),
    applicationUrl: cleanHttpsUrl(j.applicationUrl, 1000)
  };
}

// The local app is the trusted source of the assessment. Keep only the
// decision inputs in the evidence. The optional PDF is staged separately.
function reviewEvidence(msg) {
  const pay = msg.job?.pay;
  const pdf = msg.pdf;
  if (msg.job?.location !== 'Bengaluru' || msg.job.remote !== false ||
      !pay || pay.thresholdLpa !== 15 || pay.thresholdInr !== 1500000 ||
      pay.canProceed !== true || pay.excludedByRule !== false || pay.reviewRequired !== false ||
      pdf?.ok !== true || pdf.pageCountKnown !== true || pdf.pages !== 1 || pdf.onePage !== true ||
      pdf.downloadAllowed !== true || pdf.error || pdf.blockedReason || msg.resumeReviewed !== true) return null;
  return {
    location: msg.job.location, remote: msg.job.remote,
    status: pay.status, low: pay.converted?.lowLpa ?? null, high: pay.converted?.highLpa ?? null,
    clear: pay.confidence === 'high' && Array.isArray(pay.ambiguities) && !pay.ambiguities.length &&
      !!cleanString(pay.posted?.text),
    reviewed: pay.decision === 'user-reviewed' && pay.reviewed === true,
    pages: pdf.pages, pageCountKnown: pdf.pageCountKnown
  };
}

function passesReview(evidence) {
  if (evidence?.location !== 'Bengaluru' || evidence.remote !== false ||
      evidence.pages !== 1 || evidence.pageCountKnown !== true) return false;
  const { low, high, status } = evidence;
  if (high !== null && (!Number.isFinite(high) || high <= 15)) return false;
  if (low !== null && (!Number.isFinite(low) || (high !== null && high < low))) return false;
  if (status === 'eligible') return evidence.clear === true && low > 15;
  return (status === 'uncertain' || status === 'unknown') && evidence.reviewed === true;
}

function isLocalJobPilotOrigin(origin) {
  if (typeof origin !== 'string') return false;
  return ALLOWED_APP_ORIGINS.indexOf(origin) !== -1;
}

function makePackId() {
  const bytes = new Uint8Array(12);
  crypto.getRandomValues(bytes);
  return 'pack-' + Array.from(bytes, function (b) { return b.toString(16).padStart(2, '0'); }).join('');
}

function makeReviewToken() {
  const bytes = new Uint8Array(18);
  crypto.getRandomValues(bytes);
  return 'review-' + Array.from(bytes, function (b) { return b.toString(16).padStart(2, '0'); }).join('');
}

async function getPending() {
  let stored;
  try { stored = await chrome.storage.session.get(STORAGE_KEY); } catch (_) { return null; }
  const pending = stored && stored[STORAGE_KEY];
  if (!pending || typeof pending !== 'object' || !pending.packId) return null;
  if (!passesReview(pending.evidence) || !pending.expiresAt || Date.now() > pending.expiresAt) {
    try { await chrome.storage.session.remove(STORAGE_KEY); } catch (_) { /* ignore */ }
    return null;
  }
  return pending;
}

/* --------------------------- Local JobPilot bridge ------------------------ */

async function handleExternal(message, sender) {
  const origin = sender && sender.origin;
  if (!isLocalJobPilotOrigin(origin)) return { ok: false, error: 'Only the local JobPilot app may message this helper.' };
  const msg = message && typeof message === 'object' ? message : {};

  if (msg.type === 'JOBPILOT_PING') {
    const pending = await getPending();
    return { ok: true, version: chrome.runtime.getManifest().version, queued: Boolean(pending), expiresAt: pending ? pending.expiresAt : null };
  }

  if (msg.type === 'JOBPILOT_QUEUE_PACK') {
    reviewSessions.clear();
    await chrome.storage.session.remove(STORAGE_KEY);
    const evidence = reviewEvidence(msg);
    const job = sanitizeJob(msg.job);
    if (!passesReview(evidence) || !job.applicationUrl || job.applicationUrl !== msg.job.applicationUrl) {
      return { ok: false, error: 'Review the pay, one-page PDF and exact HTTPS destination before staging.' };
    }
    const pack = sanitizePack(msg.pack);
    const attachment = msg.attachment;
    if (attachment && (evidence.status !== 'eligible' || typeof attachment.name !== 'string' ||
        !/^[a-z0-9-]{1,110}\.pdf$/i.test(attachment.name) || typeof attachment.data !== 'string' ||
        attachment.data.length > 900000 || !/^JVBERi0[A-Za-z0-9+/]+=*$/.test(attachment.data))) {
      return { ok: false, error: 'Cannot stage this PDF. Download the verified copy and attach it manually.' };
    }
    if (!pack || (!pack.fullName && !pack.email)) return { ok: false, error: 'Application pack is empty or invalid.' };
    if (JSON.stringify(pack).length > MAX_PACK_JSON_CHARS) return { ok: false, error: 'Application pack is too large.' };
    const now = Date.now();
    const pending = {
      packId: makePackId(),
      attachment: attachment ? { name: attachment.name, data: attachment.data } : null,
      pack: pack,
      job, evidence,
      queuedAt: now,
      expiresAt: now + PACK_TTL_MS
    };
    await chrome.storage.session.set({ [STORAGE_KEY]: pending });
    return { ok: true, queuedAt: now, expiresInMinutes: Math.round(PACK_TTL_MS / 60000) };
  }

  if (msg.type === 'JOBPILOT_CLEAR_PACK') {
    reviewSessions.clear();
    await chrome.storage.session.remove(STORAGE_KEY);
    return { ok: true };
  }

  return { ok: false, error: 'Unknown message type.' };
}

chrome.runtime.onMessageExternal.addListener(function (message, sender, sendResponse) {
  handleExternal(message, sender).then(function (result) { sendResponse(result); })
    .catch(function () { sendResponse({ ok: false, error: 'The helper could not process that request.' }); });
  return true;
});

/* ------------------------------ Trusted popup ----------------------------- */

function isTrustedPopupSender(sender) {
  if (!sender || sender.id !== chrome.runtime.id) return false;
  const prefix = 'chrome-extension://' + chrome.runtime.id + '/';
  const url = String(sender.url || '');
  if (url.indexOf(prefix) !== 0) return false;
  const file = url.slice(prefix.length);
  return file === 'popup.html' || file.indexOf('popup.html?') === 0 || file.indexOf('popup.html#') === 0;
}

function hostOf(url) {
  try {
    const u = new URL(String(url || ''));
    if (u.protocol !== 'https:') return '';
    return u.hostname.toLowerCase().replace(/^www\./, '');
  } catch (_) {
    return '';
  }
}

function sameSite(a, b) {
  if (!a || !b) return false;
  if (a === b) return true;
  return a.endsWith('.' + b) || b.endsWith('.' + a);
}

function previewFacts(pack) {
  const A = pack.answers || {};
  return [
    ['Name', pack.fullName || [pack.firstName, pack.lastName].filter(Boolean).join(' ')],
    ['Email', pack.email],
    ['Phone', pack.phone],
    ['Location', pack.location],
    ['LinkedIn', pack.linkedin],
    ['GitHub', pack.github],
    ['Website', pack.website],
    ['Current company', pack.currentCompany],
    ['Desired salary', A.desiredSalary],
    ['Work authorization', A.legallyAuthorizedToWork],
    ['Sponsorship needed', A.requiresSponsorship]
  ].filter(function (row) { return row[1]; });
}

async function flashBadge(tabId, text) {
  if (typeof tabId !== 'number') return;
  try {
    await chrome.action.setBadgeBackgroundColor({ tabId: tabId, color: '#b4532a' });
    await chrome.action.setBadgeText({ tabId: tabId, text: text });
    setTimeout(function () { chrome.action.setBadgeText({ tabId: tabId, text: '' }).catch(function () {}); }, 4500);
  } catch (_) { /* badge is optional */ }
}

async function injectHelper(tabId) {
  await chrome.scripting.executeScript({ target: { tabId: tabId }, files: ['content.js'] });
  try { await chrome.scripting.insertCSS({ target: { tabId: tabId }, files: ['content.css'] }); } catch (_) { /* styling is optional */ }
}

function purgeReviewsForTab(tabId) {
  for (const [token, session] of reviewSessions) {
    if (session.tabId === tabId) reviewSessions.delete(token);
  }
}

chrome.tabs.onUpdated.addListener(function (tabId, changeInfo) {
  // Any URL change (including same-origin path/query/fragment changes) aborts
  // pending reviews for that tab.
  if (changeInfo && (changeInfo.url || changeInfo.status === 'loading')) purgeReviewsForTab(tabId);
});

async function prepareReview() {
  const pending = await getPending();
  if (!pending) return { ok: false, reason: 'no_pack' };
  const tabs = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
  const tab = Array.isArray(tabs) ? tabs[0] : null;
  if (!tab || typeof tab.id !== 'number') return { ok: false, reason: 'no_tab' };
  const liveUrl = cleanHttpsUrl(tab.url || tab.pendingUrl || '');
  if (!liveUrl) return { ok: false, reason: 'not_https', tabId: tab.id, url: cleanHttpUrl(tab.url || '', 1000) };

  let scan;
  try {
    await injectHelper(tab.id);
    scan = await chrome.tabs.sendMessage(tab.id, { type: 'JP_SCAN', includeResume: !!pending.attachment });
  } catch (_) {
    return { ok: false, reason: 'page_blocked', tabId: tab.id };
  }
  if (!scan || !scan.ok) return { ok: false, reason: 'scan_failed', tabId: tab.id, loginWall: Boolean(scan && scan.loginWall) };

  // Re-read the tab after scanning. If it navigated while the scan was in
  // flight, do not offer a review for a stale URL.
  const after = await chrome.tabs.get(tab.id);
  if (!after || after.url !== liveUrl) return { ok: false, reason: 'url_changed', tabId: tab.id };

  const token = makeReviewToken();
  const now = Date.now();
  const expiresAt = Math.min(now + REVIEW_TTL_MS, pending.expiresAt);
  reviewSessions.set(token, {
    tabId: tab.id,
    reviewedUrl: liveUrl,
    packId: pending.packId,
    resume: Boolean(scan.fields?.some(field => field.key === 'resume' && field.status === 'blank')),
    planToken: typeof scan.planToken === 'string' ? scan.planToken : '',
    expiresAt: expiresAt
  });

  const currentHost = hostOf(liveUrl);
  const expectedUrl = cleanHttpsUrl(pending.job.applicationUrl);
  const expectedHost = hostOf(expectedUrl);
  const mismatch = !expectedHost || !sameSite(currentHost, expectedHost) || expectedUrl !== liveUrl;
  const payload = {
    ok: true,
    token: token,
    tabId: tab.id,
    reviewedUrl: liveUrl,
    expectedUrl: expectedUrl,
    currentHost: currentHost,
    expectedHost: expectedHost,
    siteMismatch: mismatch,
    sameOriginDifferentUrl: Boolean(expectedUrl) && expectedUrl !== liveUrl && sameSite(currentHost, expectedHost),
    job: pending.job,
    facts: previewFacts(pending.pack),
    attachmentName: pending.attachment?.name || '',
    fields: Array.isArray(scan.fields) ? scan.fields.slice(0, 60) : [],
    files: Number(scan.files) || 0,
    captcha: Boolean(scan.captcha),
    loginWall: Boolean(scan.loginWall),
    packExpiresAt: pending.expiresAt,
    reviewExpiresAt: expiresAt
  };
  return payload;
}

async function confirmFill(msg) {
  const token = cleanString(msg.token, 120);
  const tabId = msg.tabId;
  const reviewedUrl = cleanString(msg.reviewedUrl, 2000);
  const session = token ? reviewSessions.get(token) : null;
  // Single-use: consume the token before any further checks.
  if (token) reviewSessions.delete(token);
  if (!session) return { ok: false, reason: 'no_review', error: 'This review expired or was already used. Close the popup and review the page again.' };
  if (Date.now() > session.expiresAt) return { ok: false, reason: 'review_expired', error: 'The review expired. Review the page again before filling.' };
  if (typeof tabId !== 'number' || tabId !== session.tabId) return { ok: false, reason: 'tab_changed', error: 'The active tab changed after review. Nothing was filled.' };
  if (reviewedUrl !== session.reviewedUrl) return { ok: false, reason: 'url_changed', error: 'The page address changed after review. Nothing was filled.' };

  let tab;
  try { tab = await chrome.tabs.get(tabId); } catch (_) { tab = null; }
  if (!tab || cleanHttpsUrl(tab.url || '') !== session.reviewedUrl) {
    return { ok: false, reason: 'url_changed', error: 'The page navigated or its URL changed after review. Nothing was filled. Review the new page.' };
  }
  const pending = await getPending();
  if (!pending) return { ok: false, reason: 'no_pack', error: 'No staged application pack is available.' };
  if (pending.packId !== session.packId) return { ok: false, reason: 'pack_changed', error: 'The staged application changed after review. Nothing was filled.' };
  if (pending.job.applicationUrl !== session.reviewedUrl) {
    return { ok: false, reason: 'destination_changed', error: 'Review the new destination in JobPilot before filling.' };
  }
  if (Date.now() > pending.expiresAt) return { ok: false, reason: 'pack_expired', error: 'The staged application pack expired. Nothing was filled.' };

  try {
    await injectHelper(tabId);
    const latest = await getPending();
    const [active] = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
    if (latest?.packId !== session.packId || active?.id !== tabId ||
        active.url !== session.reviewedUrl || Date.now() > session.expiresAt) {
      return { ok: false, reason: 'review_changed', error: 'The active tab or reviewed application changed.' };
    }
    const result = await chrome.tabs.sendMessage(tabId, {
      type: 'JP_FILL',
      pack: pending.pack,
      attachment: session.resume && msg.attachResume === true ? pending.attachment : null,
      job: pending.job,
      meta: {
        tabId: tabId,
        reviewedUrl: session.reviewedUrl,
        planToken: session.planToken,
        expiresAt: Math.min(pending.expiresAt, session.expiresAt)
      }
    });
    if (!result || !result.ok) {
      await flashBadge(tabId, '!');
      const fallback = result && result.reason === 'form_changed'
        ? 'The form changed after you reviewed it. Nothing unreviewed was filled. Review the page and reopen the popup.'
        : 'The page could not be filled. Nothing was submitted.';
      return {
        ok: false,
        reason: (result && result.reason) || 'fill_failed',
        error: (result && typeof result.message === 'string' && result.message) || fallback,
        stats: (result && result.stats) || null
      };
    }
    return { ok: true, stats: result.stats || null };
  } catch (_) {
    await flashBadge(tabId, '!');
    return { ok: false, reason: 'page_blocked', error: 'This page cannot be filled (it may be a restricted browser page).' };
  }
}

async function handlePopupMessage(message, sender) {
  if (!isTrustedPopupSender(sender)) return { ok: false, reason: 'untrusted_sender', error: 'Request rejected.' };
  const msg = message && typeof message === 'object' ? message : {};
  if (msg.type === 'JP_PREPARE_REVIEW') return prepareReview();
  if (msg.type === 'JP_CONFIRM_FILL') return confirmFill(msg);
  if (msg.type === 'JP_CANCEL_REVIEW') {
    if (typeof msg.token === 'string') reviewSessions.delete(msg.token);
    return { ok: true };
  }
  return { ok: false, reason: 'unknown_message', error: 'Unknown request.' };
}

chrome.runtime.onMessage.addListener(function (message, sender, sendResponse) {
  handlePopupMessage(message, sender).then(function (result) { sendResponse(result); })
    .catch(function () { sendResponse({ ok: false, reason: 'error', error: 'The helper could not complete that request.' }); });
  return true;
});
