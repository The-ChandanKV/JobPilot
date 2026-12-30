'use strict';

const test = require('node:test');
const assert = require('node:assert/strict');
const { parseResumeText, upgradeImport } = require('../jobpilot-career-desk/src/lib/resume-parse.ts');
const { generateTailoredDraft, renderTailoredLatex } = require('../jobpilot-career-desk/src/lib/jobpilot-tailor.ts');
const { experienceMonths, jobMinimumYears } = require('../jobpilot-career-desk/src/lib/experience.ts');
const { withLocalMatch } = require('../jobpilot-career-desk/src/lib/jobpilot-utils.ts');
const { fitOnePage } = require('../jobpilot-career-desk/src/lib/fit-resume.ts');
const { compileResume, validateResumeSource, readPdfPageCount } = require('../lib/compile');
const { importResume } = require('../lib/resume-import');

const resume = [
  'Riya Example', 'Bangalore | riya@example.test', 'Summary', 'Engineering student and developer.',
  'Education', 'Sample College Bangalore', 'Engineering 2022 – 2026',
  'Experience', 'Developer Intern June 2025 – Present', 'Example Lab Bangalore',
  '– Built Java services and tests.', 'Projects', 'Sample Library | Java, SQL',
  '– Indexed a collection of', 'sample titles for faster lookup.', '– Improved test coverage by 30%.',
  'Analytics | Python', '– Reported changes in traffic', 'with scheduled jobs.',
  'Technical Skills', 'Languages: Java, Python', 'Data: SQL',
  'Leadership & Achievements', '• Placed among 4,500+ teams', 'in a national challenge.',
  '• Research: Reviewed 12 studies.', '• Leadership: Led a student club.'
].join('\n');
const template = String.raw`\documentclass[letterpaper,10pt]{article}
\addtolength{\oddsidemargin}{-0.60in}
\newcommand{\resumeItem}[1]{\input{untrusted}}
\newcommand{\resumeSubheading}[4]{#1}
\newcommand{\resumeProjectHeading}[1]{#1}
\begin{document}
\begin{center}{\Huge \textbf{Riya Example}} riya@example.test \href{https://example.test}{Portfolio}\end{center}
\section{Summary} Imaginary title
\section{Education}
\section{Experience}
\section{Projects}
\href{https://example.test/library}{\textbf{Sample Library}}
\section{Technical Skills}
\textbf{Languages:} Python, Java, Invented \\
\textbf{Data:} SQL
\section{Leadership \& Achievements}
\resumeItem{\textbf{4,500+} teams}
\end{document}`;
const job = {title:'Java Developer',company:'Example',description:'Java development, 2+ years of experience',
  skills:['Java'],missingSkills:[],salary:{evidence:'18 LPA'},location:'Bengaluru'};
const profile = parseResumeText(resume, 'profile.pdf');
const draft = generateTailoredDraft(profile, job, 'letter', template);

test('wrapped bullets stay with the right project and leadership stays out of skills', () => {
  assert.deepEqual(profile.skills,['Java','Python','SQL']);
  assert.equal(profile.additional.split('\n').length,3);
  assert.match(profile.additional,/4,500\+ teams in a national challenge\./);
  assert.match(profile.additional,/Research: Reviewed 12 studies/);
  assert.equal(draft.model.projects.length,2);
  assert.match(draft.model.projects[0].description,/collection of sample titles for faster lookup\.\n- Improved/);
  assert.match(draft.model.projects[1].description,/traffic with scheduled jobs\./);
});

test('saved imports migrate once without replacing manually corrected fields', () => {
  const old = {...profile,importVersion:undefined,projects:resume.split('Projects\n')[1].split('\nTechnical Skills')[0],
    summary:'Manually reviewed summary',skills:['Custom skill'],additional:'My edited achievements'};
  const next = upgradeImport(old);
  assert.equal(next.projects,profile.projects);
  assert.equal(next.additional,old.additional);
  assert.equal(next.summary,old.summary);
  assert.deepEqual(next.skills,old.skills);
  assert.equal(upgradeImport(next),next);
});

test('generated macros preserve all six headings, links, skill labels and complete entries during fitting', () => {
  const src = draft.latex;
  assert.ok(validateResumeSource(src));
  assert.match(src,/\\addtolength\{\\oddsidemargin\}\{-0\.6in\}/);
  assert.deepEqual(Array.from(src.matchAll(/^\\section\{(.+?)\}/gm),m=>m[1]),
    ['Summary','Education','Experience','Projects','Technical Skills','Leadership \\& Achievements']);
  assert.match(src,/\\resumeSubheading\{Developer Intern\}/);
  assert.match(src,/\\resumeProjectHeading\{\\href\{https:\/\/example.test\/library\}/);
  assert.match(src,/\\textbf\{Languages:\} Java, Python/);
  assert.doesNotMatch(src,/untrusted|Imaginary|Invented/);
  const trimmed = renderTailoredLatex(draft,draft.optionalDrops.map(item=>item.id),'letter');
  assert.match(trimmed,/Sample Library/);
  assert.match(trimmed,/Research: Reviewed/);
  assert.doesNotMatch(trimmed,/Analytics|scheduled jobs/);
  const other = generateTailoredDraft({...profile,email:'second@example.test'},job,'letter',template);
  assert.doesNotMatch(other.latex,/example\.test\/library|Portfolio/);
});

test('the native compiler rejects modified macros, raw commands and invalid second links before launch',async()=>{
  for (const text of ['\\input{private}', '\\href{https://example.test}{one} \\href{file:///local}{two}', '\\write18{bad}', '^^41']) {
    const result = await compileResume({source:draft.latex.replace('\\end{document}',text+'\n\\end{document}')});
    assert.equal(result.error?.code,'INVALID_FORMAT');
  }
  assert.equal(validateResumeSource(draft.latex.replace('\\usepackage','\\input')),false);
});

test('work history merges concurrent periods, ignores bullet dates and respects explicit durations',()=>{
  const now = new Date(2025,11,29);
  assert.equal(experienceMonths(profile,now),6);
  assert.equal(experienceMonths({experience:'Jan 2022 – Jan 2023\n06/2022 to 06/2023\n- 2010 – 2019 growth'},now),17);
  assert.equal(experienceMonths({...profile,experienceYears:'1.5 years'}),18);
  assert.equal(experienceMonths({experience:'Undated',experienceYears:'Fresher'}),0);
  assert.equal(experienceMonths({experience:'Undated'}),undefined);
  assert.equal(withLocalMatch(job,{...profile,experienceYears:'6 months'}).experienceGap,true);
  assert.equal(withLocalMatch(job,{...profile,experienceYears:'2 years'}).experienceGap,false);
  assert.equal(withLocalMatch(job,{...profile,experienceYears:'',experience:''}).experienceGap,false);
});

test('experience checks recognize ranges and explicit minima without counting optional qualifications or company age',()=>{
  for (const [description,years] of [['Experience: 18+ Years',18],['5–8 years of experience',5],['Exp : 6 - 9 yrs',6],
    ['5 to 8 Years',5],['2+ years of experience in Applied AI',2],['At least 1.5 years',1.5],['0-1 years',0],
    ['Founded 20 years ago',undefined],['3+ years preferred',undefined],['Up to 2 years of experience',undefined]]) {
    assert.equal(jobMinimumYears({...job,description}),years,description);
  }
  assert.equal(jobMinimumYears({title:'Engineer (7+ Years)',description:''}),7);
  assert.equal(jobMinimumYears({...job,minimumYears:0}),0);
});

test('offline Tectonic verifies a real PDF and blocks long PDFs until a complete project can be omitted',
  {skip:process.env.JOBPILOT_TEST_TEX!=='1',timeout:60000},async()=>{
    const compile = source => compileResume({source});
    const proof = await compile(draft.latex);
    assert.equal(proof.engine,'tectonic',proof.error?.message);
    assert.equal((await readPdfPageCount(Buffer.from(proof.pdfBase64,'base64'))).pages,1);
    const text = await importResume({type:'pdf',data:proof.pdfBase64});
    assert.match(text,/4,500\+/);
    assert.match(text,/Research:/);
    const large = generateTailoredDraft({...profile,projects:profile.projects+'\nReport | CSV\n- '+'Inspected sample records. '.repeat(500)},job,'letter',template);
    const long = await compile(large.latex);
    assert.ok(long.pages>1 && !long.downloadAllowed && !long.pdfBase64);
    const fitted = await fitOnePage(large,compile);
    assert.equal(fitted.proof.pages,1);
    assert.ok(fitted.proof.downloadAllowed && fitted.dropped.length);
    assert.doesNotMatch(fitted.source,/Inspected sample records/);
    assert.match(fitted.source,/Sample Library/);
    assert.match(fitted.source,/Research:/);
  });
