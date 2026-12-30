'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { matchJob, buildTailoredResume } = require('../jobpilot-career-desk/src/lib/vendor/jobpilot-matcher.js');
const { withLocalMatch } = require('../jobpilot-career-desk/src/lib/jobpilot-utils.ts');
const { generateTailoredDraft } = require('../jobpilot-career-desk/src/lib/jobpilot-tailor.ts');
const { checkHelper } = require('../jobpilot-career-desk/src/lib/browser-helper.ts');
const { parseResumeText } = require('../jobpilot-career-desk/src/lib/resume-parse.ts');

const role = { title: 'Founding Engineer', company: 'Example', skills: [], tags: [],
  description: 'What you’ll do Build front-end and backend APIs, AI agents and integrations for payments. ' +
    'What we look for Testing. Familiarity with booking engines is a plus. ' +
    'Compensation We discuss cash and equity. How we hire Take a Python test. Apply with a GitHub link.' };
const skills = (...items) => ({ skills: [{ items }] });
const terms = items => items.map(item => item.term).toSorted();

test('PDF line wrapping preserves multi-word skills and respects real list boundaries', () => {
  const parsed = parseResumeText('Example Person\nexample@example.test\nTechnical Skills\nAI: Python, Prompt\nEngineering, Machine\nLearning, Java,\nScript\nTools: Docker\nGit', 'example.pdf');
  assert.deepEqual(parsed.skills, ['Python', 'Prompt Engineering', 'Machine Learning', 'Java', 'Script', 'Docker', 'Git']);
});

test('flattened posting uses technical requirements without cash, company, interview or generic title words', () => {
  const r = matchJob(role, skills('REST APIs', 'Agentic workflows', 'Full-stack', 'API integration', 'Testing'));
  assert.deepEqual(terms(r.matched), ['AI agents', 'APIs', 'Backend', 'Frontend', 'Integrations', 'Testing']);
  assert.deepEqual(terms(r.missing), ['AI', 'Booking systems', 'Payments']);
  assert.equal(r.missing.find(item => item.term === 'Booking systems').weight, 1);
  assert.equal(r.score, Math.round(100 * 12 / 17));
  assert.equal(matchJob({ ...role, description: 'Full stack. ' + role.description }, skills('REST APIs', 'Agentic workflows', 'Full-stack', 'API integration', 'Testing')).score, r.score);
});

test('title, core and preferred skills count once, with no missing-title penalty', () => {
  const job = { title: 'Python developer', description: 'Requirements Python Python and SQL. Nice to have Docker.' };
  assert.equal(matchJob(job, skills('Python')).score, 50);
  assert.equal(matchJob(job, skills('SQL')).score, 33);
  assert.equal(matchJob(job, skills('Docker')).score, 17);
  assert.equal(matchJob({ ...job, title: 'Developer' }, skills('Python', 'SQL', 'Docker')).score, 100);
  const empty = matchJob({ title: 'Engineer', description: 'Cash and equity. Join us. Join us.' }, skills('Engineer'));
  assert.equal(empty.keywordCount, 0);
  assert.equal(empty.score, 0);
});

test('related tools provide half credit in one direction and never manufacture resume claims', () => {
  const job = { title: 'Engineer', description: 'Frontend and backend' };
  const profile = { ...skills('React.js', 'Flask'), summary: 'Engineer' };
  const result = buildTailoredResume(profile, job);
  assert.equal(result.analysis.score, 50);
  assert.deepEqual(result.analysis.matched.map(x => x.via), ['Flask', 'React']);
  assert.equal(result.summaryAddon, '');
  assert.equal(matchJob({ title: 'React developer', description: 'Flask' }, skills('Full stack')).score, 0);
  assert.equal(matchJob(job, skills('React.js', 'Next.js', 'Flask')).score, 50);
});

test('skills use token boundaries, punctuation aliases, explicit tags and section exclusions', () => {
  const job = { title: 'Developer', description: 'About us We use AWS. Requirements Java, C++, C#, Go, SQL and React.js. ' +
    'Kubernetes is not required. Benefits Free Python books. Technical requirements K8s.',
    tags: ['Elixir', 'Elixir', 'Remote'] };
  const result = matchJob(job, { ...skills('JavaScript', 'C++', 'Go', 'NoSQL', 'React', 'Kubernetes'),
    contact: { fullName: 'Java', email: 'sql@example.test' }, projects: [{ description: 'https://example.test/elixir' }] });
  assert.deepEqual(terms(result.matched), ['C++', 'Go', 'Kubernetes', 'React']);
  assert.deepEqual(terms(result.missing), ['C#', 'Elixir', 'Java', 'SQL']);
  assert.equal(matchJob({ title: 'Developer', description: 'Go to the office.' }, skills('Go')).keywordCount, 0);
});

test('project and experience evidence ranks original facts and keeps results stable across views and reloads', () => {
  const job = { ...role, id: 'fixture', location: 'Bengaluru', salary: { evidence: '' }, missingSkills: ['old gap'] };
  const profile = { name: 'Example', skills: ['Testing'], summary: '', education: '', experienceYears: '',
    projects: 'Unrelated project\n- Wrote documentation.\nCheckout\n- Integrated payment APIs.',
    experience: 'Intern\n- Wrote documentation.\n- Built AI agents.' };
  const card = withLocalMatch(job, profile);
  const draft = generateTailoredDraft(profile, card, 'letter');
  assert.equal(card.match, draft.matchScore);
  assert.deepEqual(card.matchedSkills, draft.matchedSkills);
  assert.deepEqual(card.missingSkills, draft.missingSkills);
  assert.deepEqual(withLocalMatch(card, profile), card);
  assert.deepEqual(card.skills, []);
  assert.equal(draft.model.projects[0].name, 'Checkout');
  assert.equal(draft.model.experience[0].bullets[0].text, 'Built AI agents.');
  assert.doesNotMatch(draft.latex, /booking systems|old gap/i);
});

test('browser connection probe sends only a ping on allowed origins and handles an unavailable helper', async t => {
  const origin = 'http://127.0.0.1:8765';
  const extension = { id: 'fixture', allowedOrigins: [origin] };
  const messages = [];
  const runtime = { sendMessage(id, msg, callback) {
    messages.push({ id, msg });
    callback({ ok: true, version: '1.0.0' });
  } };
  t.after(() => { delete global.window; });
  global.window = { chrome: { runtime }, location: { origin }, setTimeout, clearTimeout };
  assert.equal(await checkHelper(extension), '1.0.0');
  assert.deepEqual(messages, [{ id: 'fixture', msg: { type: 'JOBPILOT_PING' } }]);
  global.window.location.origin = 'https://example.test';
  assert.equal(await checkHelper(extension), '');
  assert.equal(messages.length, 1);
  global.window.location.origin = origin;
  runtime.lastError = { message: 'No receiver' };
  assert.equal(await checkHelper(extension), '');
  runtime.sendMessage = () => { throw Error('extension reloaded'); };
  assert.equal(await checkHelper(extension), '');
});
