'use strict';

// Node's native TS stripping exercises the actual browser service, matcher and
// policy with the actual loopback API. External boards and rendering are fixtures.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { createAppServer, resolveFrontend } = require('../server');
const { createJobsService } = require('../lib/jobs');
const { readPdfPageCount, findPdfParser } = require('../lib/compile');
const { assessJobPay } = require('../lib/pay');
const { renderLatex } = require('../public/latex-renderer');
const { backendApi, parseCompile, localJobPilotService } = require('../jobpilot-career-desk/src/lib/jobpilot-service.ts');
const { generateTailoredDraft, renderTailoredLatex } = require('../jobpilot-career-desk/src/lib/jobpilot-tailor.ts');
const { safeHttpsUrl, verifiedPdf, employerDestination, reviewPay, payStatus, isJobPayReady, mergeJobs } =
  require('../jobpilot-career-desk/src/lib/jobpilot-policy.ts');

const profile = { ...localJobPilotService.load().profile, name: 'Synthetic Tester',
  email: 'private-marker@example.test', skills: ['SQL', 'Python'], summary: 'Test fixture.',
  experience: 'Analyst | Fictional Lab | Test City | 2024\n- Wrote SQL queries.\n- Checked data.',
  targetRoles: 'Kubernetes', education: 'BSc | Test University | Test City | 2023' };
const input = { title: 'Engineer', company: 'Synthetic Board', description: 'Python, SQL and Kubernetes. Increase uptime 87%.',
  skills: 'SQL, Kubernetes', location: 'Bengaluru', url: 'https://jobs.example.test/open/23', salary: '18 LPA' };
const good = { ok: true, pages: 1, onePage: true, pageCountKnown: true, downloadAllowed: true,
  pdfBase64: Buffer.from('%PDF-1.7\nsynthetic').toString('base64') };

async function fixture(t, compileResume) {
  const calls = [];
  const requests = [];
  const jobsService = createJobsService({
    async fetchImpl(url, init) {
      calls.push({url, init});
      assert.equal(new URL(url).hostname, 'www.arbeitnow.com');
      return new Response(JSON.stringify({data: ['19 LPA', '15 LPA', '14 LPA','12-18 LPA',''].map((salary, id) => ({
        id: id + 1, title: 'Synthetic Analyst', company_name: 'Synthetic Employer',
        location: 'Bangalore', description: 'Research SQL queries.\nSalary: ' + salary, url: 'https://jobs.example.test/' + id, tags: ['SQL'], salary
      }))}));
    }
  });
  const server = createAppServer({ jobsService, compileResume });
  await new Promise((resolve, reject) => server.once('error', reject).listen(0, '127.0.0.1', resolve));
  const base = 'http://127.0.0.1:' + server.address().port;
  const nativeFetch = global.fetch;
  t.mock.method(global, 'fetch', async (path, init) => {
    assert.match(path, /^\/api\//);
    requests.push([path, init.body]);
    return nativeFetch(base + path, init);
  });
  t.after(() => new Promise(resolve => server.close(resolve)));
  const post = async (path, body) => nativeFetch(base + '/api/' + path, {
    method:'POST', headers:{'Content-Type':'application/json'}, body: JSON.stringify(body)
  });
  return { calls, requests, post };
}

test('only selected boards see deliberately entered terms, with no profile or source payload', async t => {
  const { calls, requests, post } = await fixture(t);
  for (const sources of [[], undefined, ['bogus'], ['web'], ['remotive','bogus']]) {
    assert.equal((await post('jobs/search', {q:'analyst', sources})).status, 400);
  }
  assert.equal(calls.length, 0);
  const search = {q:'Analyst', location:'Bangalore', sources:['arbeitnow'], limit:5};
  const response = await backendApi.searchJobs({...search, profile, resumeTex:'never send'}, profile);
  assert.equal(response.ok, true);
  assert.deepEqual(JSON.parse(requests[0][1]), search);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].init.redirect, 'error');
  assert.doesNotMatch(JSON.stringify(calls), /private-marker|never send|Synthetic Tester/);
  const {results, excludedByPay} = response.data;
  assert.deepEqual(results.map(payStatus), ['eligible','uncertain','unknown']);
  assert.deepEqual(excludedByPay.map(payStatus), ['ineligible','ineligible']);
  assert.deepEqual(results.map(isJobPayReady), [true,false,false]);
  assert.deepEqual(results[0].matchedSkills, ['SQL']);
  const refreshed = mergeJobs(results, [results[0].id, results[2].id], [], [{...excludedByPay[0], id:results[0].id}]);
  assert.deepEqual(refreshed.map(payStatus), ['ineligible','unknown']);
});

test('import rejects HTTPS downgrades before contacting the redirect target', async () => {
  const seen = [];
  const service = createJobsService({
    lookupImpl: async () => [{address:'93.184.216.34',family:4}],
    fetchImpl: async url => {
      seen.push(url);
      return new Response('',{status:302,headers:{location:'http://jobs.example.test/plain'}});
    }
  });
  const result = await service.extractJobFromUrl('https://jobs.example.test/role');
  assert.equal(result.ok,false);
  assert.equal(result.error.code,'INVALID_URL');
  assert.deepEqual(seen,['https://jobs.example.test/role']);
});

test('manual entry rejects remote, missing, conflicting and non-Bangalore job locations', async t => {
  const {post, calls} = await fixture(t);
  for (const patch of [{location:'Pune'}, {location:''}, {location:'Bangalore / Chennai'}, {location:'Remote'},
      {description:'Job location: Hyderabad'}, {title:'Remote Software Engineer'}]) {
    const response = await post('jobs/manual', {...input,...patch});
    assert.equal(response.status, 422);
    assert.equal((await response.json()).error.code,'BANGALORE_ONLY');
  }
  assert.equal(calls.length,0);
});

test('manual jobs never fetch their links, reviews leave unclear pay unverified and cannot unlock excluded pay', async t => {
  const { calls, requests, post } = await fixture(t);
  for (const bad of [{company:''},{title:[]},{url:'javascript:alert(1)'},{url:'https://me:pass@jobs.example.test'}, {description:''}]) {
    assert.equal((await post('jobs/manual',{...input,...bad})).status,400);
  }
  for (const [salary, status] of [['Unpaid','ineligible'],['0 LPA','ineligible'],['14 LPA','ineligible'], ['15 LPA','ineligible'], ['15.01 LPA','eligible'],
    ['15–20 LPA','uncertain'], ['up to 19 LPA','uncertain'], ['Estimated 20 LPA','uncertain'],
    ['$90000 annually','uncertain'], ['INR 2000000','uncertain'], ['','unknown']]) {
    const result = await backendApi.manualJob({...input, salary, profile}, profile);
    assert.equal(result.ok, true, salary);
    const job = result.data;
    assert.equal(payStatus(job), status, salary);
    if (!salary) assert.equal(job.pay.converted, null);
    assert.equal(isJobPayReady(job), status === 'eligible');
    const reviewed = reviewPay(job);
    assert.equal(payStatus(reviewed), status);
    assert.equal(isJobPayReady(reviewed), status !== 'ineligible');
    assert.equal(employerDestination(reviewed, good, true), status === 'ineligible' ? null : input.url);
    assert.equal(employerDestination(reviewed, good, false), null);
    assert.equal(employerDestination(reviewed, null, true), null);
  }
  for (const url of ['http://jobs.example.test','https://user:pass@jobs.example.test','javascript:alert(1)','https://localhost','https://127.0.0.1','https://[::1]']) {
    assert.equal(safeHttpsUrl(url), null);
  }
  assert.equal(calls.length, 0);
  assert.doesNotMatch(JSON.stringify(requests), /private-marker/);
});

test('the selected role changes ordering without importing job-only qualifications', async t => {
  await fixture(t);
  const build = async (skills,description) => {
    const job = (await backendApi.manualJob({...input,skills,description}, profile)).data;
    return generateTailoredDraft(profile, job, 'letter').latex;
  };
  const python = await build('Python','Python, Kubernetes');
  const sql = await build('SQL','SQL, Kubernetes');
  assert.notEqual(python,sql);
  assert.doesNotMatch(python + sql,/Kubernetes/);
});

test('separate profile-derived source contains no unsupported skills, numbers or employer claims', async t => {
  const {requests} = await fixture(t, async ({source,engine}) => {
    assert.equal(engine, 'html');
    assert.match(source, /Synthetic Tester/);
    return {...good};
  });
  const job = (await backendApi.manualJob(input, profile)).data;
  const workspace = { ...localJobPilotService.load(), profile, resumeTex:'ORIGINAL LATEX', jobs:[job] };
  const before = JSON.stringify(workspace);
  const draft = generateTailoredDraft(profile, job, 'a4');
  assert.equal(draft.jobId, job.id);
  assert.match(draft.latex,/Wrote SQL queries/);
  assert.doesNotMatch(draft.latex,/Kubernetes|87|Synthetic Board|ORIGINAL LATEX/i);
  assert.match(renderLatex(draft.latex, { paper:'a4' }).html, /Synthetic Tester/);
  assert.match(renderTailoredLatex(draft, [], 'letter'), /letterpaper/);
  assert.equal(JSON.stringify(workspace), before);
  const pdf = await backendApi.compileResume({source:draft.latex,paper:'a4',engine:'html'});
  assert.ok(pdf.ok && verifiedPdf(pdf.data));
  assert.equal(requests.length,2);
  assert.equal(requests[1][0],'/api/resume/compile');
});

test('both HTTP and frontend discard PDF bytes on contradictory counts or flags', async t => {
  let current;
  const { post } = await fixture(t, async () => ({...current}));
  for (const patch of [{pages:2},{pages:0},{pages:'1'},{pages:undefined},{pageCountKnown:null},{pageCountKnown:false},
    {pageCountKnown:'true'},{onePage:false},{ok:false},{downloadAllowed:false},{blockedReason:'blocked'},{pdfBase64:'invalid'}]) {
    current = {...good,...patch};
    const body = await (await post('resume/compile', {source:'Synthetic'})).json();
    assert.equal(body.pdfBase64, undefined);
    assert.equal(body.downloadAllowed,false);
    const parsed = parseCompile(current, 'failure');
    assert.equal(parsed.pdfBase64,null);
    assert.equal(verifiedPdf(current),false);
  }
  assert.equal((await post('resume/compile', {source:'Synthetic',engine:'pdflatex'})).status,400);
  assert.equal(verifiedPdf(parseCompile(good,'failure')),true);
});

test('description-only LPA and ordinary numbers are distinguished', () => {
  assert.equal(assessJobPay({description:'Salary: 15 LPA.'}).status, 'ineligible');
  assert.equal(assessJobPay({description:'Salary: 18 LPA.'}).status, 'eligible');
  assert.equal(assessJobPay({salary:'21 LPA',description:'Salary: 15 LPA.'}).status, 'uncertain');
  assert.equal(assessJobPay({description:'5 years of experience. 20 days off.'}).converted,null);
});

test('private browser persistence round-trips original LaTeX and tracker records without a staged pack', t => {
  const local = new Map();
  global.window = {localStorage:{getItem:key => local.get(key),setItem:(key,value) => local.set(key,value)}};
  t.after(() => {delete global.window;});
  const state = localJobPilotService.load();
  assert.equal(state.profile.name,'');
  assert.equal(state.jobs.length,0);
  const data = {...state, profile, resumeTex:'Original\n% unchanged', applications:[{id:'a',jobId:'j',notes:'Synthetic note',stage:'saved',stageDate:'2026-01-01',checklist:[],resumeChangeNotes:'',isSample:false}]};
  assert.equal(localJobPilotService.save(data),true);
  assert.deepEqual(localJobPilotService.load(),data);
  assert.equal(local.size,1);
  assert.doesNotMatch([...local.values()][0],/pdfBase64|JOBPILOT_QUEUE_PACK/);
  const old = {...input, id:'j', location:'Pune', salary:{}, pay:assessJobPay(input), skills:[], matchedSkills:[], missingSkills:[]};
  localJobPilotService.save({...data, selectedJobId:old.id, jobs:[old,{...old,id:'untracked',location:'Remote'}]});
  const restored = localJobPilotService.load();
  assert.equal(restored.selectedJobId,'');
  assert.deepEqual(restored.applications,data.applications);
  assert.deepEqual(restored.jobs.map(job=>job.id),[old.id]);
  assert.equal(employerDestination(restored.jobs[0],good,true),null);
});

// A minimal real PDF with a cross-reference table and page tree, no external assets.
function blankPdf(count) {
  const pages = Array.from({length:count}, (_,i)=>i+3);
  const objects = ['<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Count '+count+' /Kids ['+pages.map(n=>n+' 0 R').join(' ')+'] >>',
    ...pages.map(()=>'<< /Type /Page /Parent 2 0 R /MediaBox [0 0 612 792] /Resources << >> >>')];
  let pdf = '%PDF-1.4\n';
  const entries = ['0000000000 65535 f \n'];
  objects.forEach((obj,i) => {entries.push(String(pdf.length).padStart(10,'0')+' 00000 n \n'); pdf+=(i+1)+' 0 obj\n'+obj+'\nendobj\n';});
  const start = pdf.length;
  return Buffer.from(pdf+'xref\n0 '+entries.length+'\n'+entries.join('')+'trailer\n<< /Size '+entries.length+' /Root 1 0 R >>\nstartxref\n'+start+'\n%%EOF\n');
}

test('real installed PDF parser distinguishes one and two pages without a browser', async t => {
  if (!findPdfParser()) return t.skip('No parser installed');
  for (const pages of [1,2]) {
    const count = await readPdfPageCount(blankPdf(pages));
    assert.equal(count.known,true);
    assert.equal(count.pages,pages);
  }
});

test('default SPA location is the integrated nested clone', () => {
  assert.equal(resolveFrontend().webDir,require('path').resolve('jobpilot-career-desk/dist'));
});
