'use strict';

/*
 * Server-side wrapper around the shared compensation gate. Jobs whose posted
 * annual pay is provably at or below INR 15 LPA are excluded from the active
 * results list; uncertain/unknown roles stay visible but are marked as
 * requiring user review before the frontend will let them proceed.
 */

const Salary = require('../public/salary.js');

const PAY_RULE = {
  thresholdInr: Salary.THRESHOLD_INR,
  thresholdLpa: Salary.THRESHOLD_LPA,
  comparison: 'strictly above',
  fxReferenceDate: Salary.FX_REFERENCE.date,
  fxBandPercent: Math.round(Salary.FX_BAND * 100),
  note: 'Only posted pay evidence is parsed. Below/equal is excluded; uncertain or missing pay needs explicit user review and is never labelled guaranteed eligible.'
};

function assessJobPay(job, options) {
  return Salary.assessCompensation(job, options);
}

function annotateJobs(jobs) {
  const active = [];
  const excludedByPay = [];
  for (const job of Array.isArray(jobs) ? jobs : []) {
    const pay = assessJobPay(job);
    const annotated = Object.assign({}, job, { pay: pay });
    if (pay.status === 'ineligible') excludedByPay.push(annotated);
    else active.push(annotated);
  }
  return { active: active, excludedByPay: excludedByPay };
}

module.exports = { Salary, PAY_RULE, assessJobPay, annotateJobs };
