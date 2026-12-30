'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { createJobsService, baseJob } = require('../lib/jobs');
const { readEdition, annualPay } = require('../lib/daily-jobs');
const { createAppServer } = require('../server');
const { automaticMatch, qualifyingJob } = require('../jobpilot-career-desk/src/lib/jobpilot-policy.ts');
const { withLocalMatch } = require('../jobpilot-career-desk/src/lib/jobpilot-utils.ts');
const { chromium } = require('playwright-core');
const { findBrowser } = require('../lib/compile');

const day = 86400000;
const now = Date.now() - 1000;
const iso = ms => new Date(ms).toISOString();
const pay = {min:1800000,max:2400000,period:'yearly',currency:'INR'};
const hosts = {
  linkedin:'www.linkedin.com/jobs/view/', naukri:'www.naukri.com/job-listings-',
  indeed:'in.indeed.com/viewjob?jk=abcd', wellfound:'wellfound.com/jobs/', weekday:'jobs.weekday.works/',
};

function posting(source, id, changes={}) {
  const url = 'https://' + hosts[source] + (1000+id);
  return {id, company:'Example Lab', title:'Software Engineer', status:'listed', location:'Bengaluru, KA, India',
    url, sources:[{source_id:source,url}], experience:'0-2 Yrs', salary:pay,
    posted_at:iso(now-day), workplace_type:'onsite',description:'Build Java services.', ...changes};
}
function edition(jobs) {
  return {schema_version:1,date:iso(now).slice(0,10),collected_at:iso(now),
    sources:Object.keys(hosts).map(id=>({source:{id},status:'partial'})),jobs};
}
const sample = edition([
  posting('linkedin',1), posting('linkedin',1),
  posting('naukri',2,{experience:'5-8 Yrs'}),
  posting('indeed',3,{location:'KA, India',experience:null,
    description:'Freshers welcome. This is an in-office role in Bengaluru. Work Location: In person'}),
  posting('wellfound',4,{experience:null,location:'Bengaluru; Karnataka; India',
    salary:{currency:'INR',value:{unitText:'YEAR',minValue:1900000,maxValue:2100000}}}),
  posting('weekday',5,{salary:{...pay,min:1500000}}),
  posting('naukri',6,{salary:null,description:'Similar jobs: Bangalore · ₹35 - 40 LPA'}),
  posting('linkedin',7,{description:'New grads ok. Requires 3+ years of experience.'}),
]);

async function fixture(t) {
  const requests=[];
  const jobsService=createJobsService({searchApiKey:'',fetchImpl:async(url, options)=>{
    requests.push({url,options});
    if (url.endsWith('/day.json')) return Response.json(sample);
    throw Error('Other feeds offline');
  }});
  const server=createAppServer({jobsService});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  t.after(()=>new Promise(resolve=>server.close(resolve)));
  const base='http://127.0.0.1:'+server.address().port;
  const discover=async()=> (await fetch(base+'/api/jobs/discover',
    {method:'POST',headers:{'Content-Type':'application/json'},body:'{}'})).json();
  return {base,requests,discover};
}

test('one keyless edition covers all portals, with partial coverage, strict pay and deduplication',async t=>{
  const {discover,requests}=await fixture(t);
  const [data]=await Promise.all([discover(),discover()]);
  assert.equal(data.ok,true);
  assert.deepEqual(data.results.map(j=>j.source).sort(),['Indeed','LinkedIn','LinkedIn','Naukri','Wellfound']);
  assert.ok(data.sources.filter(s=>s.id.startsWith('daily-')).every(s=>s.ok&&s.partial&&s.asOf===sample.date));
  const reads=requests.filter(req=>req.url.endsWith('/day.json'));
  assert.equal(reads.length,1);
  assert.equal(reads[0].options.redirect,'error');
  assert.ok(requests.every(({url,options})=>!options.headers.Authorization && !options.body && !/searchapi\.io/.test(url)));
  const jobs=data.results.map(j=>withLocalMatch({...j,skills:j.tags,missingSkills:[]},{skills:[],experience:'',experienceYears:'6 months'}));
  assert.equal(jobs.filter(qualifyingJob).length,5);
  assert.deepEqual(jobs.filter(automaticMatch).map(j=>j.source).sort(),['Indeed','LinkedIn']);
  assert.equal(jobs.filter(j=>j.experienceGap).length,2);
  assert.equal(jobs.find(j=>j.source==='Wellfound').checkExperience,true);
});

test('stale or malformed editions and ambiguous annual pay are rejected',()=>{
  for (const patch of [{schema_version:2},{jobs:{}},{collected_at:iso(now-4*day)},{collected_at:'bad date'}]) {
    assert.throws(()=>readEdition(JSON.stringify({...sample,...patch}),baseJob));
  }
  for(const change of [{estimated:true},{type:'estimate'},{text:'Up to 24 LPA'},{period:'monthly'},
    {min:null},{max:null},{min:2800000},{currency:null}]) assert.equal(annualPay({...pay,...change}),'');
});

test('state-only, multi-city, remote, expired and off-domain records cannot qualify',()=>{
  const records=[
    {location:'India'},{location:'KA, India',description:'Our company has an office in Bangalore.'},
    {location:'KA, India',description:'Location: Bengaluru / Hyderabad'},
    {location:'KA, India',description:'Location: Bangalore, Pune'},
    {location:'Bengaluru; Mumbai'},{description:'Work location: Pune'},
    {workplace_type:'remote'},{description:'Work from home.'},{title:'Software Engineer - Chennai'},
    {title:'Software Recruiter'},{posted_at:iso(now-91*day)},{valid_through:iso(now-day)},
    {title:'Sales Engineer'},{url:'https://in.indeed.com.example.test/viewjob?jk=123456'},
    {url:'https://in.indeed.com/applystart'},{url:'http://in.indeed.com/viewjob?jk=123456'},
    {sources:[{source_id:'indeed',url:'https://in.indeed.com/viewjob?jk=wrongjob'}]},
  ].map((patch,i)=>posting('indeed',i,patch));
  assert.equal(readEdition(JSON.stringify(edition(records)),baseJob).get('indeed').checked,0);
});

test('Jobs page highlights verified freshers with source links and no key prompt or submission',async t=>{
  const executable=findBrowser();
  if(!executable)return t.skip('Requires Chromium');
  const {base}=await fixture(t);
  const browser=await chromium.launch({executablePath:executable.path,headless:true});
  t.after(()=>browser.close());
  const page=await browser.newPage({viewport:{width:390,height:844}});
  page.setDefaultTimeout(12000);
  await page.goto(base+'/jobs');
  await page.getByText('Free · No API key needed').waitFor();
  await page.getByRole('heading',{name:'Open to freshers'}).waitFor();
  assert.equal(await page.locator('article').count(),2);
  assert.equal(await page.getByLabel('SearchApi key').isVisible(),false);
  assert.equal(await page.getByRole('link',{name:'View original on Indeed'}).getAttribute('href'),sample.jobs[3].url);
  assert.equal(await page.getByRole('button',{name:/submit/i}).count(),0);
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth));
  await page.getByRole('button',{name:'Check experience (3)'}).click();
  assert.equal(await page.locator('article').count(),3);
  assert.equal(await page.getByText('Prepare application',{exact:true}).count(),0);
});
