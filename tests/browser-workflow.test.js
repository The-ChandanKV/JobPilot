'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { chromium } = require('playwright-core');
const { createAppServer } = require('../server');
const { findBrowser, compileResume, readPdfPageCount } = require('../lib/compile');
const { baseJob } = require('../lib/jobs');
const fs = require('node:fs/promises');

test('real SPA uploads, auto-discovers, prepares a verified PDF and never submits', async t => {
  const executable = findBrowser();
  if (!executable) return t.skip('Requires Chromium');
  const jobsService = {
    async discover() {
      return {sources:[{ok:true,id:'test',label:'Local fixture',count:7}],
        results:['Backend Engineer', 'Data Analyst', 'Sales Engineer', 'Software Engineer', 'AI Engineer', 'Data Engineer', 'Lead Engineer'].map((title,i)=>baseJob('fixture',{
          title, company:'Sample Lab', location:i===3?'India':i===4?'Bengaluru / Pune':'Bengaluru, Karnataka, India',
          remote:i===5, tags:['Python'], description:i===6?'Experience: 5-8 years':'Build Python services.',
          salary:i===1?'15 LPA':'18–24 LPA', url:'https://jobs.example.test/'+i,
        }))};
    }
  };
  const server = createAppServer({jobsService});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  t.after(()=>new Promise(resolve=>server.close(resolve)));
  const base = 'http://127.0.0.1:'+server.address().port;
  const browser = await chromium.launch({executablePath:executable.path,headless:true});
  t.after(()=>browser.close());
  const page = await browser.newPage({ viewport: {width:1360,height:930} });
  page.setDefaultTimeout(10000);
  const unexpected = [], errors = [], requests = [];
  page.on('pageerror', err=>errors.push(err.message));
  await page.route('**/*',route=>{
    const url = new URL(route.request().url());
    if(url.origin !== base) {unexpected.push(url.href);return route.abort();}
    if(route.request().method()==='POST')requests.push([url.pathname, route.request().postDataJSON()]);
    return route.continue();
  });
  const capture = async name => {
    if(process.env.JOBPILOT_CAPTURE) await page.screenshot({path:'.runtime/'+name+'.png'});
  };
  const tex = [
    '\\documentclass[11pt,a4paper]{article}', '\\begin{document}', '\\begin{center}',
    '{\\Huge\\textbf{Asha Example}}\\\\', 'asha@example.test \\textbar{} Pune, India \\textbar{} +91 9876543210',
    '\\end{center}', '\\section*{Technical Skills}', 'Python, SQL, React',
    '\\section*{Work Experience}', 'Software Developer at Example Lab Jan 2022 - Jan 2023', '\\begin{itemize}',
    '\\item Implemented Python services.', '\\end{itemize}', '\\section*{Education}', 'B.Tech at Example University',
    '\\end{document}'
  ].join('\n');
  const original = await compileResume({source:tex,engine:'html'});
  assert.ok(original.pdfBase64);
  await page.goto(base+'/profile');
  const resume=page.getByLabel('Upload Resume',{exact:true});
  await resume.waitFor({state:'attached'});
  assert.equal(await page.getByText(/Target roles|Preferred locations|Preferred work mode/).count(),0);
  await capture('profile-empty');
  await page.getByLabel('Upload LaTeX template',{exact:true}).setInputFiles({
    name:'layout.tex',mimeType:'text/plain',buffer:Buffer.from(tex.replace('Asha Example','Wrong Name'))
  });
  await page.getByText('layout.tex',{exact:true}).waitFor();
  await resume.setInputFiles({name:'resume.pdf',mimeType:'application/pdf',buffer:Buffer.from(original.pdfBase64,'base64')});
  await page.getByText('View matches',{exact:true}).waitFor();
  assert.equal(await page.locator('#profile-name').inputValue(),'Asha Example');
  assert.equal(await page.locator('#profile-email').inputValue(),'asha@example.test');
  assert.match(await page.locator('#profile-city').inputValue(),/Pune/);
  assert.match(await page.locator('#profile-skills').inputValue(),/Python/);
  await capture('profile-imported');
  await page.reload();
  await page.getByText('layout.tex',{exact:true}).waitFor();
  await page.getByText('View matches',{exact:true}).click();
  await page.getByText('Backend Engineer',{exact:true}).waitFor();
  assert.equal(await page.locator('article').count(),1);
  await capture('matches');
  await page.getByRole('button',{name:'More experience (1)'}).click();
  await page.getByText('Lead Engineer',{exact:true}).waitFor();
  await page.getByText(/5 years minimum .* 1 year in your profile/).waitFor();
  await page.getByText('Review role',{exact:true}).click();
  await page.getByText(/Autofill is off/).waitFor();
  assert.equal(await page.getByText('Prepare one-page PDF',{exact:true}).count(),1);
  assert.equal(requests.filter(([path])=>path==='/api/resume/compile').length,0);
  await page.getByText('Change role',{exact:true}).click();
  await page.getByText('Prepare application',{exact:true}).click();
  await page.getByText('Download one-page PDF',{exact:true}).waitFor({timeout:30000});
  const [download] = await Promise.all([page.waitForEvent('download'),page.getByText('Download one-page PDF',{exact:true}).click()]);
  const bytes = await fs.readFile(await download.path());
  assert.equal((await readPdfPageCount(bytes)).pages,1);
  assert.equal(await page.getByRole('link',{name:'Open posting'}).count(),0);
  await page.getByLabel(/I checked my downloaded PDF/).check();
  await capture('application-ready');
  assert.equal(await page.getByRole('link',{name:'Open posting'}).getAttribute('href'),'https://jobs.example.test/0');
  assert.equal(await page.getByText('Prepare autofill',{exact:true}).count(),1);
  const store = await page.evaluate(()=>JSON.parse(localStorage.getItem('jobpilot.private-workspace.v2')));
  assert.equal(store.applications.length,0);
  assert.equal(store.profile.name,'Asha Example');
  assert.match(store.resumeTex,/Wrong Name/);
  assert.ok(requests.some(([path])=>path==='/api/jobs/discover'));
  for(const [path,body] of requests){
    if(path==='/api/jobs/discover')assert.deepEqual(body,{});
    if(path==='/api/resume/compile'){
      assert.match(body.source,/Asha Example/);
      assert.doesNotMatch(body.source,/Wrong Name/);
      assert.match(body.source,/11pt,a4paper/);
    }
  }
  await page.setViewportSize({width:390,height:844});
  await page.goto(base+'/profile');
  await page.getByText('View matches',{exact:true}).waitFor();
  await capture('mobile-profile');
  assert.ok(await page.evaluate(()=>document.documentElement.scrollWidth<=window.innerWidth));
  assert.deepEqual(errors,[]);
  assert.deepEqual(unexpected,[]);
});
