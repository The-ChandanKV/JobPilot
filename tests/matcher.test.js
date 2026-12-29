'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const Matcher = require('../public/matcher.js');
const Demo = require('../public/demo-data.js');
const Salary = require('../public/salary.js');

const profile = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'synthetic-profile.json'), 'utf8'));
const job = JSON.parse(fs.readFileSync(path.join(__dirname, 'fixtures', 'synthetic-job.json'), 'utf8'));

test('matcher scores synthetic profile against synthetic job with transparent gaps', () => {
  const m = Matcher.matchJob(job, profile);
  assert.ok(m.score > 0 && m.score <= 100, 'score in range: ' + m.score);
  assert.equal(typeof m.band, 'string');
  assert.match(m.method, /No profile data leaves this device/i);
  const matched = m.matched.map((k) => k.term);
  const missing = m.missing.map((k) => k.term);
  for (const term of ['Python', 'SQL', 'FastAPI', 'PostgreSQL', 'Docker']) {
    assert.ok(matched.includes(term), 'expected matched keyword ' + term + '; matched=' + matched.join(','));
  }
  for (const gap of ['Kubernetes', 'Terraform', 'Kafka', 'GraphQL']) {
    assert.ok(missing.includes(gap), 'expected gap ' + gap + '; missing=' + missing.join(','));
  }
  // Deterministic.
  assert.deepEqual(Matcher.matchJob(job, profile), m);
});

test('tailoring only reorders/selects existing facts and never inserts missing keywords', () => {
  const model = Matcher.buildTailoredResume(profile, job);
  assert.deepEqual(model.addedFacts, []);
  assert.equal(model.experience.length, profile.experience.length);
  const originalBullets = new Set(profile.experience.flatMap((e) => e.bullets));
  for (let i = 0; i < model.experience.length; i++) {
    const e = model.experience[i];
    assert.equal(e.title, profile.experience[i].title);
    assert.equal(e.company, profile.experience[i].company);
    assert.equal(e.start, profile.experience[i].start);
    assert.equal(e.end, profile.experience[i].end);
    for (const b of e.bullets) assert.ok(originalBullets.has(b.text), 'bullet must be verbatim from profile: ' + b.text);
  }
  const originalSkills = new Set(profile.skills.flatMap((g) => g.items));
  for (const g of model.skills) for (const it of g.items) assert.ok(originalSkills.has(it.text), 'skill must exist in profile: ' + it.text);
  if (model.summaryAddon) {
    assert.match(model.summaryAddon, /^Best-matched skills for this role: /);
    for (const term of model.summaryAddon.replace(/^Best-matched skills for this role: /, '').replace(/\.$/, '').split(', ')) {
      assert.ok(originalSkills.has(term), 'summary addon term must already be a listed skill: ' + term);
    }
  }
  const latex = Matcher.resumeToLatex(model, { paper: 'letter' });
  for (const gap of ['Kubernetes', 'Terraform', 'Kafka', 'GraphQL']) {
    assert.ok(!new RegExp('\\b' + gap + '\\b', 'i').test(latex), 'missing keyword must not be inserted: ' + gap);
  }
  assert.match(latex, /\\documentclass\[10pt,letterpaper\]\{article\}/);
  assert.match(latex, /Jordan Avery/);
  assert.match(latex, /\\end\{document\}/);
});

test('every certification is serialized on its own LaTeX line (no run-together certs)', () => {
  const model = Matcher.buildTailoredResume(profile, job);
  const latex = Matcher.resumeToLatex(model, { paper: 'letter' });
  const lines = latex.split('\n');
  const certStart = lines.findIndex((l) => l === '\\section*{CERTIFICATIONS}');
  assert.ok(certStart >= 0);
  const certLines = lines.slice(certStart + 1, lines.indexOf('\\end{document}'));
  assert.equal(certLines.length, 2);
  for (const line of certLines) assert.match(line, /\\textbf\{.+Synthetic\)\}.*\\\\( \hfill .+)?$|\\textbf\{.+Synthetic\)\}.*\\\\$/);
  assert.ok(certLines[0].includes('Certified ScrumMaster'));
  assert.ok(certLines[1].includes('Tableau Desktop Specialist'));
  assert.ok(certLines.every((l) => l.endsWith('\\\\')), 'each cert line ends with a LaTeX line break');
});

test('drop candidates preserve mandatory facts and are ordered optional-first', () => {
  const model = Matcher.buildTailoredResume(profile, job);
  const drops = Matcher.dropCandidates(model);
  assert.ok(drops.length > 0);
  assert.equal(drops[0].id, 'summaryAddon');
  const ids = new Set(drops.map((d) => d.id));
  // First bullet of each role is mandatory.
  for (const e of model.experience) assert.ok(!ids.has(e.bullets[0].id), 'top bullet must never be droppable');
  // Roles, base summary, skills, education, contact are not candidates.
  assert.ok(drops.every((d) => ['summaryAddon', 'certification', 'project', 'bullet'].includes(d.type)));
  // Dropping certificates/projects via resumeToLatex actually removes them.
  const dropped = new Set(drops.filter((d) => d.type === 'certification' || d.type === 'project').map((d) => d.id));
  const latex = Matcher.resumeToLatex(model, { dropped: dropped });
  assert.ok(!latex.includes('\\section*{CERTIFICATIONS}'));
  assert.ok(!latex.includes('\\section*{PROJECTS}'));
  assert.match(latex, /\\section\*\{EXPERIENCE\}/);
  assert.match(latex, /\\section\*\{SKILLS\}/);
});

test('autofill pack contains facts only and omits resume source, raw profile, and sensitive keys', () => {
  const pack = Matcher.buildAutofillPack(Object.assign({}, profile, {
    sourceLatex: '\\documentclass{article} SECRET_LATEX_MARKER',
    answers: Object.assign({}, profile.answers, { password: 'hunter2', ssn: '000-00-0000', coverLetter: 'SECRET_ESSAY' })
  }));
  assert.equal(pack.fullName, 'Jordan Avery');
  assert.equal(pack.firstName, 'Jordan');
  assert.equal(pack.lastName, 'Avery');
  assert.equal(pack.email, profile.contact.email);
  assert.equal(pack.answers.desiredSalary, profile.answers.desiredSalary);
  const json = JSON.stringify(pack);
  for (const forbidden of ['SECRET_LATEX_MARKER', 'sourceLatex', 'SECRET_ESSAY', 'hunter2', 'ssn', 'password', 'coverLetter', 'summary']) {
    assert.ok(!json.includes(forbidden), 'pack must not include ' + forbidden);
  }
  assert.equal(pack.fullName.length <= 120, true);
});

test('demo data is marked synthetic and shared fixture job stays unspecified-pay for review', () => {
  assert.match(Demo.profile._synthetic, /fictional/i);
  assert.equal(Demo.profile.contact.email.endsWith('@example.test'), true);
  assert.equal(Demo.job.company, job.company);
  assert.equal(Demo.job.salary, '');
  const pay = Salary.assessCompensation(job);
  assert.equal(pay.status, 'unknown');
  assert.equal(pay.canProceed, false);
  // Demo profile email is not a real deliverable domain.
  assert.match(profile.contact.email, /@example\.test$/);
});
