/*
 * JobPilot review popup (trusted extension origin).
 *
 * This is the only place profile facts are displayed before filling. The
 * employer page is scanned for field labels only; nothing is placed into the
 * page DOM until the user ticks the confirmation box and presses the fill
 * button. That approval is single-use and bound to the exact tab + full URL
 * shown here. Any navigation or URL change invalidates it.
 */
'use strict';

(function () {
  const content = document.getElementById('content');
  let active = null;
  let busy = false;

  function node(tag, className, text) {
    const el = document.createElement(tag);
    if (className) el.className = className;
    if (text != null) el.textContent = text;
    return el;
  }

  function clear() {
    content.textContent = '';
  }

  function send(message) {
    return chrome.runtime.sendMessage(message).catch(function () {
      return { ok: false, reason: 'error', error: 'The helper did not respond. Close and reopen the popup.' };
    });
  }

  function addCard(className, children) {
    const card = node('div', 'card' + (className ? ' ' + className : ''));
    for (const child of children) if (child) card.appendChild(child);
    content.appendChild(card);
    return card;
  }

  function renderMessage(title, message, extra) {
    clear();
    content.appendChild(node('h1', '', title));
    if (message) content.appendChild(node('p', 'muted', message));
    if (extra) content.appendChild(extra);
  }

  function addFacts(rows) {
    if (!rows || !rows.length) return;
    content.appendChild(node('h2', '', 'Facts that will be used'));
    const card = node('div', 'card');
    const dl = document.createElement('dl');
    for (const row of rows) {
      dl.appendChild(node('dt', '', row[0]));
      dl.appendChild(node('dd', '', row[1]));
    }
    card.appendChild(dl);
    content.appendChild(card);
  }

  function addFields(review) {
    content.appendChild(node('h2', '', 'Fields detected on this page'));
    const card = node('div', 'card');
    if (!review.fields.length) {
      card.appendChild(node('p', 'muted', 'No supported application fields were detected. Filling is disabled.'));
    } else {
      const list = node('ul', 'fields');
      for (const field of review.fields) {
        const li = document.createElement('li');
        li.appendChild(node('span', 'field-label', field.label));
        li.appendChild(node('span', 'field-status ' + field.status, field.status === 'blank' ? 'if available' : 'already filled — leave'));
        list.appendChild(li);
      }
      card.appendChild(list);
    }
    content.appendChild(card);
  }

  function addNotes(review) {
    const notes = [
      'Passwords, CAPTCHAs, essays, demographic, payment, and government-ID fields are never filled.',
      'Review and submission stay entirely manual. JobPilot never presses Submit, Next, or Apply.'
    ];
    if (review.files > 0) notes.push('Check all attachments. Other file fields need your attention.');
    if (review.captcha) notes.push('A CAPTCHA is present — complete it yourself.');
    if (review.loginWall) notes.push('A visible password field is present. Sign in first, then reopen this popup.');
    notes.push('Approval is single-use for this tab and this exact URL. It expires in about ' + Math.max(1, Math.round((review.reviewExpiresAt - Date.now()) / 60000)) + ' minute(s).');
    const ul = node('ul', 'notes');
    for (const n of notes) ul.appendChild(node('li', '', n));
    content.appendChild(ul);
  }

  function invalidate(message) {
    if (!active) return;
    const token = active.token;
    active = null;
    void send({ type: 'JP_CANCEL_REVIEW', token: token });
    clear();
    content.appendChild(node('h1', '', 'Page changed — review again'));
    content.appendChild(node('p', 'muted', message || 'This tab navigated or its URL changed after you opened the review. Nothing was filled.'));
    const card = addCard('warn', [node('p', '', 'Close this popup and click the JobPilot toolbar icon again on the page you want to fill.')]);
    card.setAttribute('role', 'alert');
  }

  function renderReview(review) {
    clear();
    const job = review.job || {};
    const title = review.siteMismatch ? 'Check this site before filling' : 'Review before filling';
    content.appendChild(node('h1', '', title));

    const jobCard = addCard('job', [
      node('div', 'job-title', job.title || 'Staged role'),
      node('div', 'job-meta', job.company || 'Company not recorded')
    ]);
    jobCard.setAttribute('aria-label', 'Staged job');

    if (review.loginWall) {
      const warn = addCard('blocked', [
        node('strong', '', 'Sign in before filling'),
        node('p', '', 'This page shows a password field. JobPilot never fills passwords, creates accounts, or bypasses login. No fields were filled. Sign in yourself, then reopen this popup.')
      ]);
      warn.setAttribute('role', 'alert');
      addNotes(review);
      return;
    }

    content.appendChild(node('div', '', 'Current tab — exact URL reviewed:'));
    content.appendChild(node('div', 'url', review.reviewedUrl));
    if (review.expectedUrl) {
      content.appendChild(node('div', '', 'Staged application URL:'));
      content.appendChild(node('div', 'url', review.expectedUrl));
    }

    if (review.siteMismatch) {
      let reason;
      if (!review.expectedUrl) {
        reason = 'No application URL was staged, so JobPilot cannot confirm this is the right employer site.';
      } else if (review.sameOriginDifferentUrl) {
        reason = 'This is the same website but a different URL (path, query, or fragment) from the staged application. It may be a different job or a later step — compare the employer, role, and form on screen.';
      } else {
        reason = 'This tab is “' + review.currentHost + '”, but the staged application was for “' + review.expectedHost + '”. A redirect to an ATS can be legitimate — check the employer and role on screen.';
      }
      const warn = addCard('warn', [node('strong', '', 'URL does not match the staged application'), node('p', '', reason)]);
      warn.setAttribute('role', 'alert');
      content.appendChild(node('p', 'muted', 'Save this exact employer form URL in JobPilot and prepare autofill again.'));
      return;
    }

    addFacts(review.facts);
    addFields(review);

    const canFill = review.fields.length > 0 && !review.loginWall;
    if (!canFill) {
      addNotes(review);
      content.appendChild(node('p', 'muted', 'Filling is disabled because no supported fields were detected.'));
      return;
    }

    const attach = document.createElement('input');
    attach.type = 'checkbox';
    if (review.attachmentName && review.fields.some(field => field.key === 'resume' && field.status === 'blank')) {
      const option = node('label', 'confirm-box');
      option.append(attach, node('span', '', 'Attach ' + review.attachmentName + '. The site may upload it immediately.'));
      content.appendChild(option);
    }
    const label = document.createElement('label');
    label.className = 'confirm-box';
    const checkbox = document.createElement('input');
    checkbox.type = 'checkbox';
    checkbox.id = 'confirm-review';
    const text = node('span', '', review.siteMismatch
      ? 'I reviewed this exact tab and URL, checked that this is the right employer and application form for “' + (job.title || 'this job') + '”, and confirm filling these facts.'
      : 'I reviewed this exact tab, URL, and the facts above for “' + (job.title || 'this job') + '”, and confirm filling them.');
    label.appendChild(checkbox);
    label.appendChild(text);
    content.appendChild(label);

    const actions = node('div', 'actions');
    const fillBtn = node('button', 'primary', 'Fill reviewed fields');
    fillBtn.type = 'button';
    fillBtn.id = 'fill-reviewed';
    fillBtn.disabled = true;
    const cancelBtn = node('button', '', 'Cancel');
    cancelBtn.type = 'button';
    cancelBtn.id = 'cancel-review';
    actions.appendChild(fillBtn);
    actions.appendChild(cancelBtn);
    content.appendChild(actions);

    addNotes(review);

    checkbox.addEventListener('change', function () {
      fillBtn.disabled = !checkbox.checked || busy || !active;
    });
    cancelBtn.addEventListener('click', function () {
      if (active) void send({ type: 'JP_CANCEL_REVIEW', token: active.token });
      active = null;
      window.close();
    });

    fillBtn.addEventListener('click', async function () {
      if (!active || busy || !checkbox.checked) return;
      busy = true;
      fillBtn.disabled = true;
      checkbox.disabled = true;
      fillBtn.textContent = 'Filling…';
      const review = active;
      const result = await send({
        type: 'JP_CONFIRM_FILL',
        attachResume: attach.checked,
        token: review.token,
        tabId: review.tabId,
        reviewedUrl: review.reviewedUrl
      });
      busy = false;
      fillBtn.textContent = 'Fill reviewed fields';
      if (!result || !result.ok) {
        active = null;
        const reason = result && result.error ? result.error : 'Nothing was filled.';
        const partial = Boolean(result && result.stats && Number(result.stats.filled) > 0);
        clear();
        content.appendChild(node('h1', '', partial ? 'Form changed — fill stopped partway' : 'Not filled'));
        const card = addCard('blocked', [node('p', '', reason), node('p', '', 'Check the form on the page carefully. Close this popup and reopen it to review the current form before any further fill.')]);
        card.setAttribute('role', 'alert');
        return;
      }
      active = null;
      const stats = result.stats || {};
      const filled = Number(stats.filled) || 0;
      const already = Number(stats.already) || 0;
      clear();
      content.appendChild(node('h1', '', filled > 0 ? 'Fields filled — review and submit yourself' : 'No fields were changed'));
      const summary = filled > 0
        ? 'Filled ' + filled + ' field' + (filled === 1 ? '' : 's') + '. Nothing was submitted. ' + (stats.attached ? 'PDF attached.' : 'Check the resume attachment.') + ' Review and submit yourself.'
        : 'No blank supported fields were filled' + (already > 0 ? ' (' + already + ' already had values)' : '') + '. Nothing was submitted.';
      const card = addCard('ok', [node('p', '', summary)]);
      card.setAttribute('role', 'status');
      content.appendChild(node('p', 'muted', 'You can close this popup now. The outcome banner on the page contains only counts, never your profile facts.'));
    });
  }

  async function init() {
    active = null;
    clear();
    content.appendChild(node('p', 'muted', 'Checking the current tab and staged application…'));
    const review = await send({ type: 'JP_PREPARE_REVIEW' });
    if (!review || !review.ok) {
      const reason = (review && review.reason) || 'error';
      if (reason === 'no_pack') {
        renderMessage('No application is staged', 'In JobPilot, stage the application for the job you are applying to, then open the company site and click the JobPilot toolbar icon again.');
      } else if (reason === 'not_https') {
        renderMessage('This page cannot be filled', 'JobPilot autofill only works on HTTPS application pages. Plain HTTP pages are refused so profile facts are not sent unencrypted.');
      } else if (reason === 'url_changed') {
        renderMessage('Page changed — review again', 'The page navigated while it was being checked. Close this popup and click the JobPilot toolbar icon again.');
      } else if (reason === 'page_blocked' || reason === 'scan_failed') {
        renderMessage('This page cannot be inspected', 'Browser-internal pages, PDF viewers, and some embedded forms cannot be filled. Open the employer application form in the tab and try again.');
      } else {
        renderMessage('Could not prepare the review', 'Close this popup and click the JobPilot toolbar icon again.');
      }
      return;
    }
    active = review;
    renderReview(review);
  }

  chrome.tabs.onUpdated.addListener(function (tabId, changeInfo) {
    if (!active || tabId !== active.tabId) return;
    if (changeInfo && (changeInfo.url || changeInfo.status === 'loading')) {
      invalidate('This tab navigated or its URL changed after the review opened. Nothing was filled.');
    }
  });

  chrome.tabs.onActivated.addListener(function (info) {
    if (active && info && info.tabId !== active.tabId) {
      invalidate('You switched tabs after the review opened. Nothing was filled.');
    }
  });

  window.addEventListener('beforeunload', function () {
    if (active) void send({ type: 'JP_CANCEL_REVIEW', token: active.token });
  });

  void init();
})();
