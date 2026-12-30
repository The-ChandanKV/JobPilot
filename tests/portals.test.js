'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { chromium } = require('playwright-core');
const { findBrowser } = require('../lib/compile');
const { createAppServer } = require('../server');
const { createJobsService } = require('../lib/jobs');

const secret = 'demo-portal-token-not-real';
const location = 'Bengaluru, Karnataka, India';
const day = 86400000;

function publicPage(minimum = 3) {
  const job = {
    _id: 'one', headline: 'Data Engineer', publicUrl: 'https://cutshort.io/job/one', remoteType: 'remote_not_okay',
    locations: [location], locationsText: location, allSkills: ['SQL'],
    jobFactSummary: {companyName:'Local employer', postedDate:new Date(Date.now() - day).toISOString()},
    salaryRangeText: '₹20L - ₹26L / yr', salaryRange: {currency:'INR', min:2000000, max:2600000},
    expRange: {min: 0, minVanity: minimum, max: 6}, sanitizedComment: '<p>Work with data</p>'
  };
  const confirm = {salaryRange:{...job.salaryRange, min:1000000, minVanity:2000000}};
  const jobs = [{}, {remoteType:'remote_okay'}, {locations:[location, 'Delhi']}, {salaryRangeText:'Upto ₹26L / yr'},
    {salaryRangeText:'₹21L - ₹26L / yr'}, {salaryRangeText:'Best in industry'}, {headline:'Sales Engineer'},
    {publicUrl:'https://other.test/job/link'}, {jobFactSummary:{postedDate:'2020-01-01'}}, confirm, confirm, confirm
  ].map((patch,i) => ({...job, _id:String(i),publicUrl:'https://cutshort.io/job/'+i,...patch}));
  const data = {props:{pageProps:{dehydratedState:{queries:[{state:{data:{data:{pageData:{jobs}}}}}]}}}};
  return '<script id="__NEXT_DATA__" type="application/json">'+JSON.stringify(data)+'</script>';
}

function details(id) {
  const posting = {
    '@type':'JobPosting',identifier:{value:id},title:'Data Engineer',jobLocation:{address:{addressLocality:'Bengaluru'}},
    validThrough:new Date(Date.now() + (id==='11'?-1:1)*day).toISOString(),
    baseSalary:{currency:'INR', value:{unitText:'YEAR', minValue:id==='10'?1400000:2000000, maxValue:2600000}}
  };
  return '<script type="application/ld+json">'+JSON.stringify(posting)+'</script>';
}

function responseFor(url) {
  const engine = url.searchParams.get('engine');
  const base = {title:'Backend Developer',company_name:'Example',job_id:'123',location,experience:{min:0},
    date:new Date().toISOString(), link:'https://www.linkedin.com/jobs/view/123'};
  if (engine==='linkedin_jobs') return {jobs:[base, {...base,job_id:'124'}, {...base,job_id:'125'}, {...base,location:'Mumbai'}]};
  if (engine==='linkedin_job_details') {
    const job_id = url.searchParams.get('job_id');
    return { job:{...base,job_id,description:'Develop APIs',salary:'₹25L/yr - ₹30L/yr',is_remote:job_id==='124'} };
  }
  if (engine==='naukri_jobs') {
    const post = {...base,title:'Platform Engineer',link:'https://www.naukri.com/job-listings-123',skills:['Java'],salary:{text:'19-28 Lacs PA'}};
    return {jobs:[post, {...post,link:post.link+'1',salary:{text:'15-30 Lacs PA'}},
      {...post,link:post.link+'2',location:'Mumbai, Bengaluru'}, {...post,link:post.link+'3',is_remote:true},
      {...post,link:post.link+'4',salary:{text:'Not disclosed'}}, {...post,link:'https://naukri.com.other.test/jobs'}]};
  }
  if (engine==='indeed_jobs') {
    const post = {...base,title:'QA Engineer',link:'https://in.indeed.com/viewjob?jk=abc',
      country:'IN',city:'Bengaluru',salary:{text:'₹18,00,000 - ₹20,00,000 a year'},apply_link:'https://in.indeed.com/applystart'};
    return { jobs:[post,{...post,link:post.link+'1',salary:{is_estimated:true,text:'20 LPA'}},
      {...post,link:post.link+'2',salary:{text:'up to 27 LPA'}},{...post,link:post.link+'3',country:'US'}] };
  }
  throw new Error('Unexpected search');
}

async function fixture(t, denied=false, minimum=3) {
  const calls = [];
  const jobsService = createJobsService({ searchApiKey:'', fetchImpl:async (value,init)=>{
    const url = new URL(value);
    calls.push({url,init});
    if (url.hostname==='cutshort.io') return new Response(url.pathname.startsWith('/jobs/') ? publicPage(minimum) : details(url.pathname.split('/').pop()));
    if (url.hostname!=='www.searchapi.io') throw new Error('No board fixture');
    if (denied) return new Response('private '+secret, {status:401});
    return Response.json(responseFor(url));
  }});
  const server = createAppServer({jobsService});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  t.after(()=>new Promise(resolve=>server.close(resolve)));
  const base = 'http://127.0.0.1:'+server.address().port;
  async function post(path,body={}) {
    const r = await fetch(base+'/api/jobs/'+path,{method:'POST',headers:{'content-type':'application/json'},body:JSON.stringify(body)});
    const result=await r.json();
    assert.ok(!JSON.stringify(result).includes(secret));
    return result;
  }
  return {post,calls,base};
}

test('public portal deduplicates categories and confirms conflicting salary bounds and expiry before matching',async t=>{
  const {post,calls}=await fixture(t);
  const data=await post('discover');
  assert.deepEqual(data.results.map(j=>j.id).sort(),['cutshort:0','cutshort:9']);
  assert.ok(data.results.every(j=>j.pay.converted.lowLpa===20 && j.description==='Work with data'));
  assert.ok(data.results.every(j=>j.minimumYears===3));
  assert.equal(calls.filter(c=>c.url.pathname.startsWith('/job/')).length,3);
  assert.ok(calls.every(c=>!c.init.headers.Authorization && c.url.hostname!=='www.searchapi.io'));
});

test('portal searches require opt-in, send fixed parameters, use capped detail calls, and disconnect cleanly', async t=>{
  const {post,calls,base}=await fixture(t);
  assert.equal((await post('portals',{key:'x'})).error.code,'INVALID_KEY');
  assert.equal((await post('portals',{key:secret})).portalsConfigured,true);
  const status=await (await fetch(base+'/api/status')).json();
  assert.equal(status.portalsConfigured,true);
  assert.ok(!JSON.stringify(status).includes(secret));
  const [data]=await Promise.all([post('discover',{profile:'private-marker'}),post('discover')]);
  assert.deepEqual(data.results.map(j=>j.source).sort(),['Cutshort','Cutshort','Indeed','LinkedIn','Naukri']);
  assert.ok(data.results.every(j=>j.pay.converted.lowLpa>15 && !j.remote && !j.applicationUrl.includes('applystart')));
  assert.ok(calls.every(c=>!c.url.href.includes(secret) && !c.url.href.includes('private-marker') && c.init.redirect==='error'));
  const api=calls.filter(c=>c.url.hostname==='www.searchapi.io');
  assert.equal(api.length,5);
  assert.ok(api.every(c=>c.init.headers.Authorization==='Bearer '+secret));
  assert.ok(calls.filter(c=>!api.includes(c)).every(c=>!c.init.headers.Authorization));
  assert.equal(api.find(c=>c.url.searchParams.get('engine')==='indeed_jobs').url.searchParams.get('gl'),'in');
  assert.equal(api.find(c=>c.url.searchParams.get('engine')==='naukri_jobs').url.searchParams.get('location'),'bangalore');
  assert.equal((await post('portals',{key:''})).portalsConfigured,false);
  assert.ok((await post('discover')).results.every(j=>j.source==='Cutshort'));
  assert.equal(calls.filter(c=>c.url.hostname==='www.searchapi.io').length,5);
});

test('provider rejection exposes no credentials and does not block independent listings',async t=>{
  const {post}=await fixture(t,true);
  await post('portals',{key:secret});
  const data=await post('discover');
  assert.equal(data.sources.filter(s=>s.error==='Check API key').length,3);
  assert.equal(data.results.length,2);
});

test('real Jobs UI connects all three sources without saving the key and disconnects', {timeout:40000},async t=>{
  const executable=findBrowser();
  if (!executable) return t.skip('Requires Chromium');
  const {base}=await fixture(t,false,0);
  const browser=await chromium.launch({executablePath:executable.path, headless:true});
  t.after(()=>browser.close());
  const page=await browser.newPage({viewport:{width:390,height:844}});
  page.setDefaultTimeout(12000);
  await page.goto(base+'/jobs');
  await page.getByText('2 Bangalore matches found.').waitFor();
  await page.locator('summary').filter({hasText:'Extra searches with SearchApi'}).click();
  await page.getByLabel('SearchApi key').fill(secret);
  await page.getByRole('button',{name:'Connect and search'}).click();
  await page.getByText('5 Bangalore matches found.').waitFor();
  assert.equal(await page.locator('article').count(),5);
  assert.equal(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth),true);
  assert.ok(!(await page.evaluate(()=>JSON.stringify(window.localStorage))).includes(secret));
  await page.getByRole('button',{name:'Disconnect portals'}).click();
  await page.getByText('2 Bangalore matches found.').waitFor();
  assert.equal(await page.locator('article').count(),2);
});
