'use strict';

const { Worker, isMainThread, parentPort, workerData } = require('node:worker_threads');
const MAX_FILE = 5 * 1024 * 1024;
const MAX_TEXT = 80000;

async function pdfText(bytes) {
  if (!bytes.subarray(0, 5).equals(Buffer.from('%PDF-'))) throw Error();
  const { getDocument } = await import('pdfjs-dist/legacy/build/pdf.mjs');
  const loader = getDocument({ data: Uint8Array.from(bytes), useSystemFonts: false,
    isEvalSupported: false, useWorkerFetch: false, useWasm: false, verbosity: 0 });
  try {
    const document = await loader.promise;
    if (document.numPages > 20) throw Error();
    const lines = [];
    const links = new Set();
    for (let i = 1; i <= document.numPages; i++) {
      const page = await document.getPage(i);
      let line = '', lastY, right;
      for (const item of (await page.getTextContent()).items) {
        if (!('str' in item)) continue;
        const x = item.transform[4], y = item.transform[5];
        if (line && (Math.abs(lastY - y) > Math.max(3, item.height * 0.5) || x < right - 12)) {
          lines.push(line);
          line = '';
        }
        if (line && x - right > 1.5) line += x - right > 24 ? ' | ' : ' ';
        line += item.str;
        lastY = y;
        right = x + item.width;
        if (item.hasEOL) { lines.push(line); line = ''; }
      }
      if (line) lines.push(line);
      for (const a of await page.getAnnotations()) {
        if (/^https?:\/\/(?:[\w.-]+\.)?(?:linkedin\.com\/in|github\.com)\/[^/]+\/?$/i.test(a.url)) links.add(a.url);
      }
      page.cleanup();
    }
    const text = lines.join('\n');
    return text.trim() ? [...Array.from(links).filter(url => !text.includes(url)), text].join('\n') : '';
  } finally {
    await loader.destroy();
  }
}

function readWordXml(xml) {
  const { SaxesParser } = require('saxes');
  const parser = new SaxesParser({ xmlns: true });
  const text = [];
  let inText = false, bullet = false;
  parser.on('doctype', () => { throw Error(); });
  parser.on('opentag', tag => {
    if (tag.local === 't') inText = true;
    if (tag.local === 'numPr') bullet = true;
    if (tag.local === 'tab') text.push(' | ');
    if (tag.local === 'br') text.push('\n');
  });
  parser.on('text', value => {
    if (!inText) return;
    if (bullet) text.push('• ');
    bullet = false;
    text.push(value);
  });
  parser.on('closetag', tag => {
    if (tag.local === 't') inText = false;
    if (tag.local === 'p') { text.push('\n'); bullet = false; }
  });
  parser.write(xml).close();
  return text.join('');
}

// Extract only Word's paragraphs, never attachments, macros or remote relationships.
async function docxText(bytes) {
  const yauzl = require('yauzl');
  const archive = await new Promise((resolve, reject) => {
    yauzl.fromBuffer(bytes, { lazyEntries: true }, (err, zip) => err ? reject(err) : resolve(zip));
  });
  const parts = new Map();
  let total = 0;
  try {
    if (archive.entryCount > 2000) throw Error();
    for await (const entry of archive.eachEntry()) {
      if (!/^word\/(document|header\d+|footer\d+)\.xml$/.test(entry.fileName)) continue;
      if (entry.uncompressedSize > MAX_FILE || parts.has(entry.fileName)) throw Error();
      const stream = await archive.openReadStreamPromise(entry);
      const chunks = [];
      for await (const chunk of stream) {
        total += chunk.length;
        if (total > MAX_FILE) throw Error();
        chunks.push(chunk);
      }
      parts.set(entry.fileName, readWordXml(Buffer.concat(chunks).toString('utf8')));
    }
    if (!parts.has('word/document.xml')) throw Error();
    const area = name => name.includes('header') ? 0 : name.includes('footer') ? 2 : 1;
    return [...parts.keys()].sort((a,b) => area(a) - area(b)).map(key => parts.get(key)).join('\n');
  } finally { archive.close(); }
}

async function extractText(type, bytes) {
  let text;
  if (type === 'pdf') text = await pdfText(bytes);
  else if (type === 'docx') text = await docxText(bytes);
  else text = new TextDecoder('utf-8', {fatal:true}).decode(bytes);
  text = text.normalize('NFKC').replace(/\r\n?/g, '\n').replace(/[\u200b-\u200f\ufeff]/g, '').trim();
  if (text.length > MAX_TEXT || /[\x00-\x08\x0e-\x1f]/.test(text)) throw Error();
  return text;
}

let busy = false;
async function importResume({ type, data }) {
  if (!['pdf','docx','txt'].includes(type) || typeof data !== 'string' ||
      !data || data.length > 4 * Math.ceil(MAX_FILE / 3) || /[^a-zA-Z0-9+/=]/.test(data) ||
      Buffer.byteLength(data, 'base64') > MAX_FILE) {
    throw Error('Choose a PDF, DOCX or UTF-8 text resume up to 5 MB.');
  }
  if (busy) throw Error('A resume is already being read. Try again shortly.');
  busy = true;
  try {
    const worker = new Worker(__filename, { workerData: { type, data }, resourceLimits: { maxOldGenerationSizeMb: 192 } });
    const text = await new Promise((resolve, reject) => {
      const timer = setTimeout(() => { void worker.terminate(); }, 18000);
      worker.once('message', resolve);
      worker.once('error', reject);
      worker.once('exit', () => { clearTimeout(timer); reject(Error()); });
    });
    if (!text) throw Error();
    return text;
  } catch {
    throw Error('Could not read this resume. Use a text-based, unlocked PDF, DOCX or UTF-8 text file with up to 80,000 characters. Scans need OCR first.');
  } finally { busy = false; }
}

if (!isMainThread && parentPort && workerData?.data) {
  extractText(workerData.type, Buffer.from(workerData.data, 'base64')).then(text => parentPort.postMessage(text));
}

module.exports = { importResume };
