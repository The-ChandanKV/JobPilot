'use strict';

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { crc32 } = require('node:zlib');
const { importResume } = require('../lib/resume-import');
const { compileResume, readPdfPageCount } = require('../lib/compile');
const { parseResumeText } = require('../jobpilot-career-desk/src/lib/resume-import.ts');
const { generateTailoredDraft } = require('../jobpilot-career-desk/src/lib/jobpilot-tailor.ts');
const { templateLayout } = require('../jobpilot-career-desk/src/lib/resume-template.ts');
const { fitOnePage } = require('../jobpilot-career-desk/src/lib/fit-resume.ts');
const { automaticMatch, verifiedPdf, isBangaloreJob, isJobPayReady, reviewPay } = require('../jobpilot-career-desk/src/lib/jobpilot-policy.ts');
const { stageApplication } = require('../jobpilot-career-desk/src/lib/browser-helper.ts');
const { assessJobPay } = require('../lib/pay');
const { createJobsService } = require('../lib/jobs');
const { createAppServer } = require('../server');

const raw = [
  'Sana Example', 'Backend Engineer', 'sana@example.test | +91 98765 43210 | Pune, India',
  'linkedin.com/in/sana-example | github.com/sana-example | https://sana.example.test',
  'Professional Summary', 'Developer with 5+ years of experience.',
  'Technical Skills', 'Languages: SQL, Python, C++', 'Tools: Docker, Git',
  'Work Experience', 'Developer | 2021 – Present', 'Example Labs – Pune',
  '• Built Python services for the payments team.', '• Reduced delays by 18%.',
  'Education', 'B.Tech | Example University | Pune | 2020',
  'Projects', 'A SQL reporting tool', 'Certifications', 'Example Cloud Certificate', 'Awards', 'Team award',
].join('\n');
const template = [
  '\\documentclass[11pt,a4paper]{article}', '\\usepackage[margin=1.4cm]{geometry}',
  '\\begin{document}', '\\begin{center}Wrong Name\\end{center}', '\\section{Work Experience}',
  'Unverified employer claims', '\\section{Technical Skills}', 'COBOL', '\\input{external}', '\\end{document}'
].join('\n');
const job = { id: 'test', title: 'Backend Engineer', company: 'Example Technologies', skills: ['Python'],
  salary: {evidence:'18 LPA'}, description:'Python, AWS', location:'Bengaluru', applicationUrl:'https://jobs.example.test/1' };

// A stored ZIP member, enough for an actual OOXML document with no external fixtures.
function docx() {
  const name = Buffer.from('word/document.xml');
  const data = Buffer.from('<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body>' +
    raw.split('\n').map(line => '<w:p><w:r><w:t>'+line+'</w:t></w:r></w:p>').join('') + '</w:body></w:document>');
  const local = Buffer.alloc(30), central = Buffer.alloc(46), end = Buffer.alloc(22);
  local.writeUInt32LE(0x04034b50); local.writeUInt16LE(20,4); local.writeUInt32LE(crc32(data),14);
  local.writeUInt32LE(data.length,18); local.writeUInt32LE(data.length,22); local.writeUInt16LE(name.length,26);
  central.writeUInt32LE(0x02014b50); local.copy(central,6,4);
  end.writeUInt32LE(0x06054b50); end.writeUInt16LE(1,8); end.writeUInt16LE(1,10);
  end.writeUInt32LE(central.length + name.length,12); end.writeUInt32LE(local.length + name.length + data.length,16);
  return Buffer.concat([local,name,data,central,name,end]);
}

test('DOCX and plain text import preserve contact, experience, project and education facts', async () => {
  for (const [type, bytes] of [['docx',docx()],['txt',Buffer.from(raw)]]) {
    const text = await importResume({ type, data:bytes.toString('base64') });
    const profile = parseResumeText(text, 'fixture.'+type);
    assert.equal(profile.name,'Sana Example');
    assert.equal(profile.email,'sana@example.test');
    assert.equal(profile.city,'Pune, India');
    assert.equal(profile.phone,'+91 98765 43210');
    assert.equal(profile.experienceYears,'5+ years');
    assert.match(profile.experience,/Developer \| Example Labs \| Pune \| 2021 – Present/);
    assert.match(profile.education,/Example University/);
    assert.deepEqual(profile.skills,['SQL','Python','C++','Docker','Git']);
    assert.match(profile.linkedin,/in\/sana-example/);
    assert.match(profile.github,/github\.com/);
    assert.match(profile.projects,/SQL reporting/);
    assert.match(profile.certifications,/Certificate/);
    assert.match(profile.additional,/Team award/);
    assert.equal(profile.workEligibility,'');
    assert.equal(profile.importedText,raw);
  }
});

test('invalid and empty uploads fail before updating the profile', async () => {
  for (const type of ['pdf','docx','exe']) {
    await assert.rejects(importResume({type,data:Buffer.from('broken').toString('base64')}));
  }
  await assert.rejects(importResume({type:'txt',data:''}));
  assert.throws(()=>parseResumeText('not a resume', 'bad.txt'));
});

test('template layout, contact and job-relevant facts survive a one-page PDF round trip', async () => {
  const profile=parseResumeText(raw,'resume.txt');
  const layout=templateLayout(template);
  const draft=generateTailoredDraft(profile,job,layout.paper,template);
  assert.match(draft.latex,/11pt,a4paper/);
  assert.match(draft.latex,/margin=1.4cm/);
  assert.ok(draft.latex.indexOf('Work Experience')<draft.latex.indexOf('Technical Skills'));
  assert.match(draft.latex,/Python, SQL/);
  assert.doesNotMatch(draft.latex,/Wrong Name|Unverified|COBOL|external|AWS/);
  assert.match(draft.latex,/Sana Example/);
  assert.equal(draft.template,template);
  const result = await compileResume({source:draft.latex,engine:'html'});
  assert.ok(verifiedPdf(result),JSON.stringify(result.error));
  const text = await importResume({type:'pdf', data:result.pdfBase64});
  const roundTrip = parseResumeText(text,'output.pdf');
  assert.equal(roundTrip.name,profile.name);
  assert.equal(roundTrip.email,profile.email);
  assert.match(roundTrip.experience,/Python services/);
  assert.ok(roundTrip.skills.includes('Docker'));
  assert.match(text,/Team award/);
});

test('automatic fit rechecks real PDFs, keeps the top bullet and never releases unverified bytes', async t => {
  const before=process.env.JOBPILOT_PRINT;
  process.env.JOBPILOT_PRINT='text';
  t.after(()=>{ if(before===undefined) delete process.env.JOBPILOT_PRINT; else process.env.JOBPILOT_PRINT=before; });
  const profile=parseResumeText(raw,'resume.txt');
  profile.experience += '\n- Maintained APIs and documented releases.'.repeat(90);
  const draft = generateTailoredDraft(profile,job,'a4',template);
  const fit = await fitOnePage(draft,source=>compileResume({source,engine:'html'}));
  assert.ok(fit.dropped.length>0 && fit.dropped.length<90);
  assert.match(fit.source,/Python services/);
  assert.match(fit.source,/Work Experience/);
  assert.equal((await readPdfPageCount(Buffer.from(fit.proof.pdfBase64,'base64'))).pages,1);
  let calls=0;
  const unknown = await fitOnePage(draft,async()=>{calls++;return {ok:true,pageCountKnown:false,pages:0};});
  assert.equal(calls,1);
  assert.equal(verifiedPdf(unknown.proof),false);
});

test('only explicit Bangalore office locations can unlock a role, even after manual pay review', () => {
  const role={...job,title:'Backend Engineer',pay:assessJobPay({salary:'21 LPA'})};
  for(const location of ['BANgalore','Bengaluru, Karnataka, India','Bengaluru, KA, IN','Bangalore (Hybrid)',
    'In-office in Bangalore, India','Hybrid in Bengaluru, India','Bangalore (Bengaluru)','Bangalore Urban 560001']) {
    assert.equal(automaticMatch({...role,location}),true,location);
  }
  for(const patch of [
    ...['Bangalore Rural','Bangalore, CA','Bangalore + Mumbai','Bengaluru / New York','Chennai, Bangalore','Bangalore or Delhi',
      'India','Worldwide','Bangalore (Remote)','Remote in Bengaluru','Not specified','',null,undefined].map(location=>({location})),
    {remote:true},{workMode:'Remote'},{title:'Remote Developer'},{description:'This is a fully remote job.'},
    {description:'Locations: Bangalore / Mumbai'}, {description:'Work mode: Remote'}, {location:'Bengaluru / India'}
  ]) {
    const blocked={...role,...patch};
    assert.equal(isBangaloreJob(blocked),false,JSON.stringify(patch));
    assert.equal(automaticMatch(blocked),false);
    assert.equal(isJobPayReady(blocked),false);
    assert.equal(isJobPayReady(reviewPay({...blocked,pay:assessJobPay({salary:''})})),false);
  }
});

test('automatic matching only accepts technical roles with a clear minimum above the cutoff', () => {
  for (const title of ['React Developer','Data Scientist','QA Engineer','SRE','IT Support','DevOps Engineer']) {
    for (const salary of ['15 LPA','15-22 LPA','12–20 LPA','up to 22 LPA','Estimated 21 LPA','']) {
      assert.equal(automaticMatch({location:'Bengaluru',title,pay:assessJobPay({salary})}),false,salary);
    }
    assert.equal(automaticMatch({location:'Bengaluru',title,pay:assessJobPay({salary:'15.01 LPA'})}),true,title);
  }
  for(const title of ['Technical Recruiter','Sales Engineer','Marketing Specialist','HR Manager']) {
    assert.equal(automaticMatch({location:'Bengaluru',title,pay:assessJobPay({salary:'22 LPA'})}),false,title);
  }
  const pay = assessJobPay({description:'We give you €20,000 per year to spend on development tools.'});
  assert.equal(automaticMatch({location:'Bengaluru',title:'Software Engineer',pay}),false);
  assert.equal(automaticMatch({location:'Bengaluru',title:'Data Engineer',pay:assessJobPay({description:'Salary: 19 LPA.'})}),true);
});

test('only the consented helper message contains an attachment, never raw profile or template text', async t=>{
  const extension={id:'test',allowedOrigins:['http://127.0.0.1:8765']};
  const messages=[];
  global.window={location:{origin:extension.allowedOrigins[0]},chrome:{runtime:{
    sendMessage(id,message,done){messages.push(message);done({ok:true});}
  }}};
  t.after(()=>{delete global.window;});
  const profile=parseResumeText(raw,'resume.txt');
  const proof={ok:true,onePage:true,pageCountKnown:true,pages:1,downloadAllowed:true,pdfBase64:'JVBERi0xLjQ='};
  const role={...job,pay:assessJobPay({salary:'18 LPA'})};
  await stageApplication(extension,profile,role,{...proof,pages:2},'resume.pdf');
  await stageApplication(extension,profile,{...role,title:'Marketing Manager'},proof,'resume.pdf');
  await stageApplication(extension,profile,{...role,pay:assessJobPay({salary:'15 LPA'})},proof,'resume.pdf');
  await stageApplication(extension,profile,{...role,location:'New York'},proof,'resume.pdf');
  assert.equal(messages.length,0);
  assert.equal(await stageApplication(extension,profile,role,proof,'resume.pdf'),'');
  assert.equal(messages.length,1);
  const [message]=messages;
  assert.equal(message.type,'JOBPILOT_QUEUE_PACK');
  assert.equal(message.pack.email,profile.email);
  assert.equal(message.job.location,'Bengaluru');
  assert.equal(message.job.remote,false);
  assert.equal(message.attachment.data,proof.pdfBase64);
  assert.doesNotMatch(JSON.stringify(message),/importedText|resumeTex|Built Python|submit/i);
});

test('discovery combines feeds, deduplicates URLs and does not send a profile or require preferences', async t=>{
  const calls=[];
  const jobsService=createJobsService({fetchImpl:async url=>{
    calls.push(url);
    if (url.includes('/boards/hackerrank/')) return Response.json({jobs:['16 LPA','14 LPA','21 LPA','16 LPA','35 LPA'].map((salary,i)=>({
      id:i+1, title:i===2?'Recruiter':'Software Engineer', absolute_url:'https://jobs.example.test/'+(i%3),
      location:{name:i===4?'Bangalore / Delhi':'Bangalore, India'},content:'&lt;p&gt;Salary: '+salary+'&lt;/p&gt;'
    }))});
    if (url.includes('/sarvam?')) return Response.json({jobs:[{}, {secondaryLocations:[{location:'Hyderabad'}]}, {workplaceType:'Remote'}].map((patch,i)=>({
      id:'aa'+i,isListed:true,title:'Data Engineer',location:'Bengaluru, India', ...patch,
      jobUrl:'https://jobs.ashbyhq.com/test/aa'+i,applyUrl:'https://jobs.ashbyhq.com/test/aa'+i+'/application',
      compensation:{summaryComponents:[{compensationType:'Salary',interval:'1 YEAR',minValue:1800000,maxValue:2100000,currencyCode:'INR'}]}
    }))});
    throw Error('Unavailable');
  }});
  const server=createAppServer({jobsService});
  await new Promise(resolve=>server.listen(0,'127.0.0.1',resolve));
  t.after(()=>new Promise(resolve=>server.close(resolve)));
  const payload=await (await fetch('http://127.0.0.1:'+server.address().port+'/api/jobs/discover',{
    method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({profile:raw}),
  })).json();
  assert.equal(payload.results.length,2);
  assert.equal(payload.results.find(j=>j.source==='Greenhouse').applicationUrl,'https://jobs.example.test/0');
  assert.ok(payload.results.every(isBangaloreJob));
  assert.ok(payload.results.some(j=>j.applicationUrl.endsWith('/application')));
  assert.equal(calls.filter(url=>!url.startsWith('https://cutshort.io/')).length,7);
  assert.equal(calls.filter(url=>url.endsWith('/day.json')).length,1);
  const callCount=calls.length;
  assert.doesNotMatch(calls.join(' '),/Sana|sana|Pune|Python|example\.test/);
  await jobsService.discover();
  assert.equal(calls.length,callCount);
});
