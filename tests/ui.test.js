'use strict';

// Run the real client bundle against the real same-origin server. The browser
// environment is jsdom with an empty, isolated and entirely synthetic workspace.
const test = require('node:test');
const assert = require('node:assert/strict');
const { setTimeout: delay } = require('node:timers/promises');
const { createAppServer } = require('../server');
const { JSDOM } = require('../jobpilot-career-desk/node_modules/jsdom');

test('print HTML keeps injected title markup inert in a simulated DOM', () => {
  const { buildResumeHtml } = require('../lib/compile');
  const title = '</title><script>alert(1)</script><img src="https://example.test/pixel">';
  const html = buildResumeHtml({ html: '<p>Synthetic resume</p>', meta: {} }, { title });
  const dom = new JSDOM(html);
  try {
    const doc = dom.window.document;
    assert.equal(doc.title, title);
    assert.equal(doc.body.textContent.trim(), 'Synthetic resume');
    assert.equal(doc.querySelectorAll('script, img, link, iframe, object').length, 0);
    assert.match(doc.querySelector('meta[http-equiv="Content-Security-Policy"]').content, /default-src 'none'/);
  } finally { dom.window.close(); }
});

test('production SPA handles a manual role through verified download and manual tracker confirmation', {timeout:45000}, async t => {
  const server = createAppServer({ jobsService: {
    async discover() { return { sources: [{ok:true, id:'test', label:'Test', count:0}], results:[] }; },
    search() { throw Error('unexpected board search'); },
    extractJobFromUrl() { throw Error('unexpected public URL request'); }
  }});
  await new Promise((resolve,reject)=>server.once('error',reject).listen(0,'127.0.0.1',resolve));
  t.after(()=>new Promise(resolve=>server.close(resolve)));
  const base = 'http://127.0.0.1:'+server.address().port;
  const response = await fetch(base+'/profile');
  assert.equal(response.status,200,'Build the nested SPA first');
  const dom = new JSDOM(await response.text(), {url:base+'/profile', runScripts:'outside-only', pretendToBeVisual:true});
  t.after(()=>dom.window.close());
  const { window } = dom;
  const doc = window.document;
  const requests = [];
  const blocked = [];
  const script = doc.querySelector('script[type=module]').src;
  assert.equal(new URL(script).origin,base);
  window.scrollTo = () => {};
  window.fetch = (path, init={}) => {
    const url = new URL(path,base);
    if (url.origin!==base || !['/api/status','/api/jobs/discover','/api/jobs/manual','/api/resume/compile'].includes(url.pathname)) {
      blocked.push(url.href);
      throw Error('Unexpected request');
    }
    requests.push([url.pathname,init.body]);
    return fetch(url,{...init,signal:undefined});
  };
  let download;
  window.URL.createObjectURL = blob => {download = blob;return 'blob:local-fixture';};
  window.URL.revokeObjectURL = () => {};
  doc.addEventListener('click',e=>{ if(e.target.closest('a')) e.preventDefault(); });
  window.eval(await (await fetch(script)).text());
  const find = selector=>doc.querySelector(selector);
  const button = name=>[...doc.querySelectorAll('button')].find(b=>b.textContent.trim()===name);
  const wait = async (predicate, label) => {
    for(let n=0;n<240;n++){ if(predicate()) return; await delay(25); }
    assert.fail('Could not find '+label+' at '+window.location.pathname+' '+doc.body.textContent.slice(-450));
  };
  async function click(name) {
    await wait(()=>button(name)&&!button(name).disabled,name);
    button(name).click();
    await delay(35);
  }
  function fill(selector,value) {
    const field = find('main '+selector);
    assert.ok(field,selector);
    Object.getOwnPropertyDescriptor(Object.getPrototypeOf(field),'value').set.call(field,value);
    field.dispatchEvent(new window.Event('input',{bubbles:true}));
  }
  await wait(()=>find('#profile-name'),'profile');
  fill('#profile-name','Synthetic Tester');
  fill('#profile-email','private-marker@example.test');
  fill('#profile-skills','SQL, Python');
  await click('Save locally');
  await click('Resume studio');
  await wait(()=>find('#resume-source'),'original source');
  fill('#resume-source','Original synthetic source');
  await click('Discover jobs');
  await wait(()=>requests.some(([path])=>path==='/api/jobs/discover'),'default discovery');
  assert.equal(requests.find(([path])=>path==='/api/jobs/discover')[1],'{}');
  await click('Manual entry');
  fill('[name=title]','Synthetic Engineer');
  fill('[name=company]','Mock Employer');
  fill('[name=location]','Bangalore');
  fill('[name=url]','https://jobs.example.test/apply/33');
  fill('[name=salary]','19 LPA');
  fill('[name=description]','Fictional job requires SQL and Kubernetes');
  await click('Add and review job');
  await wait(()=>button('Save to tracker'),'role');
  assert.equal(find('a[target=_blank]'),null);
  await click('Save to tracker');
  await click('Review role');
  await wait(()=>button('Open tracker'),'review');
  await click('Resume studio');
  await click('Generate tailored draft');
  const source=find('#resume-source').value;
  assert.match(source,/Synthetic Tester/);
  assert.doesNotMatch(source,/Kubernetes/);
  assert.equal(button('Compile & verify page count').disabled,true);
  find('#resume-source').parentElement.querySelector('input[type=checkbox]').click();
  await click('Compile & verify page count');
  await click('Download verified one-page PDF');
  assert.equal(download.type,'application/pdf');
  assert.ok(download.size>500);
  await click('Review employer destination');
  await wait(()=>find('main input[type=checkbox]'),'confirmation');
  assert.equal(find('a[target=_blank]'),null);
  find('main input[type=checkbox]').click();
  await wait(()=>find('a[target=_blank]'),'employer URL');
  const link = find('a[target=_blank]');
  assert.equal(link.href,'https://jobs.example.test/apply/33');
  assert.equal(link.rel,'noopener noreferrer');
  link.click(); // the test prevents navigation
  await click('Progress tracker');
  const workspace = () => JSON.parse(window.localStorage.getItem('jobpilot.private-workspace.v2'));
  assert.equal(workspace().applications[0].stage,'saved');
  await click('Mark applied manually');
  await click('I submitted on the employer site');
  assert.equal(workspace().applications[0].stage,'applied');
  assert.equal(workspace().resumeTex,'Original synthetic source');
  assert.equal(workspace().profile.email,'private-marker@example.test');
  assert.ok(!JSON.stringify(workspace()).includes('pdfBase64'));
  assert.equal(requests.filter(([path])=>path==='/api/resume/compile').length,1);
  assert.doesNotMatch(JSON.stringify(requests.filter(([path])=>path!=='/api/resume/compile')),/private-marker|Original synthetic source/);
  assert.deepEqual(blocked,[]);
});
