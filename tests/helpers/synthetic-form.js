'use strict';

// A second test environment for the existing synthetic form fixtures only.
// It exercises message and DOM logic. It cannot test Chrome layout or CSP.
const { JSDOM } = require('../../jobpilot-career-desk/node_modules/jsdom');
const { setTimeout: delay } = require('node:timers/promises');

module.exports = function syntheticForm(html) {
  const { window } = new JSDOM(html, {
    url: 'https://jobs.example.test/apply/42#step-1',
    runScripts: 'outside-only', pretendToBeVisual: true
  });
  window.__submitted = 0;
  window.document.addEventListener('submit', event => {
    event.preventDefault();
    window.__submitted++;
  });
  // jsdom has no layout engine. Model fixture positions and the offscreen trap.
  window.HTMLElement.prototype.getBoundingClientRect = function () {
    const left = parseFloat(this.style.left) || 10;
    const top = parseFloat(this.style.top) || 10;
    return { left, top, width: 160, height: 24, right: left + 160, bottom: top + 24 };
  };
  return {
    async evaluate(source) { return structuredClone(await window.eval(source)); },
    async waitFor(source, timeout, label) {
      const until = Date.now() + timeout;
      while (Date.now() < until) {
        if (window.eval(source)) return;
        await delay(25);
      }
      throw new Error('Timed out waiting for ' + label);
    },
    close() { window.close(); }
  };
};
