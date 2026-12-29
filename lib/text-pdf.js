'use strict';

// Secondary print path for hosts that cannot launch a headless browser.
// Consume the existing safe renderer's markup only. No external resources,
// actions, HTML interpretation, native TeX or embedded JavaScript.
const { htmlToText } = require('../public/latex-renderer');

// Standard PDF Helvetica and Helvetica Bold advance widths, ASCII 32..126,
// in thousandths of an em. Reserve a full em for extended characters.
const widths = [
  [278,278,355,556,556,889,667,191,333,333,389,584,278,333,278,278,
    556,556,556,556,556,556,556,556,556,556,278,278,584,584,584,556,
    1015,667,667,722,722,667,611,778,722,278,500,667,556,833,722,778,
    667,778,722,667,611,722,667,944,667,667,611,278,278,278,469,556,
    333,556,556,500,556,556,278,556,556,222,222,500,222,833,556,556,
    556,556,333,500,278,556,500,722,500,500,500,334,260,334,584],
  [278,333,474,556,556,889,722,238,333,333,389,584,278,333,278,278,
    556,556,556,556,556,556,556,556,556,556,333,333,584,584,584,611,
    975,722,722,722,722,667,611,778,722,278,556,722,611,833,722,778,
    667,778,722,667,611,722,667,944,667,667,611,333,278,333,584,556,
    333,556,611,556,611,556,333,611,611,278,278,556,278,889,611,611,
    611,611,389,556,333,611,556,778,556,556,500,389,280,389,584]
];

const extra = '€_‚ƒ„…†‡ˆ‰Š‹Œ_Ž__‘’“”•–—˜™š›œ_žŸ';
function encode(value) {
  const bytes = [];
  for (const ch of value.normalize('NFC')) {
    const n = ch.codePointAt(0);
    if ((n >= 32 && n <= 126) || (n >= 160 && n <= 255)) bytes.push(n);
    else if (extra.includes(ch)) bytes.push(128 + extra.indexOf(ch));
    else throw new Error('The fallback font cannot display U+' + n.toString(16).toUpperCase() + '. Use a working browser renderer to preserve this character.');
  }
  // Hex strings keep arbitrary text out of PDF object syntax.
  return Buffer.from(bytes).toString('hex');
}

function measure(text, font, size) {
  let units = 0;
  for (const ch of text) units += widths[font][ch.codePointAt(0) - 32] ?? 1100;
  return units * size / 1000;
}

function wrap(text, width, font, size) {
  const rows = [];
  let row = '';
  let used = 0;
  for (const word of text.split(/\s+/)) {
    const space = row ? measure(' ',font,size) : 0;
    if (row && used + space + measure(word,font,size) > width) {
      rows.push(row);
      row = '';
      used = 0;
    }
    if (row) { row += ' '; used += space; }
    for (const ch of word) {
      const advance = measure(ch,font,size);
      if (used + advance > width) { rows.push(row); row = ''; used = 0; }
      row += ch;
      used += advance;
    }
  }
  if (row) rows.push(row);
  return rows;
}

function layout(rendered) {
  const [width, height] = rendered.meta.paper === 'a4' ? [595.28,841.89] : [612,792];
  const body = rendered.meta.fontSize || 10;
  const margin = rendered.meta.marginPt ?? 40;
  const vertical = rendered.meta.marginPt ?? 36;
  const pages = [[]];
  let y = height - vertical;
  let hasText = false;
  function nextPage() {
    if (pages.length >= 250) throw new Error('Too many pages to render safely.');
    pages.push([]);
    y = height - vertical;
  }
  // Split only on structural tags emitted by latex-renderer.js. Decode
  // entities after splitting so escaped user text cannot inject layout.
  const parts = rendered.html.split(/(<div class="latex-page-break"><\/div>|<hr[^>]*>|<\/(?:div|li|pre|h[1-6])>|<br\s*\/?>)/i);
  for (const part of parts) {
    if (part === '<div class="latex-page-break"></div>') { nextPage(); continue; }
    if (!part || part.startsWith('</div>')) continue;
    const section = /<h[1-6]\b/.test(part);
    const centered = part.includes('latex-center-line');
    const name = /latex-[Hh]uge/.test(part);
    const role = part.includes('latex-hfill-line');
    const font = Number(section || name || role);
    const size = name ? 21 : section ? body + 1 : part.includes('latex-small') ? 9 : body;
    const leading = size * 1.27;
    const plain = htmlToText(part.replace(/<span class="latex-hfill-right">/g,'   |   ')).replace(/\s+/g,' ').trim();
    if (!plain) continue;
    hasText = true;
    const bullet = plain.startsWith('•');
    const color = section ? '0.04 0.27 0.39' : '0.08 0.12 0.17';
    y -= section ? 8 : role ? 4 : 1;
    if (section && y < vertical + leading + body * 1.27) nextPage();
    const rows = wrap(plain,width - margin * 2 - (bullet ? 12 : 0),font,size);
    for (const [index,row] of rows.entries()) {
      if (y - leading < vertical) nextPage();
      const x = centered ? (width - measure(row,font,size))/2 : margin + (bullet && index ? 12 : 0);
      y -= leading;
      pages.at(-1).push('BT /F' + font + ' ' + size + ' Tf ' + color + ' rg ' +
        x.toFixed(2) + ' ' + y.toFixed(2) + ' Td <' + encode(row) + '> Tj ET');
    }
    if (section) {
      y -= 3;
      pages.at(-1).push('0.66 0.75 0.79 RG 0.6 w ' + margin + ' ' + y.toFixed(2) +
        ' m ' + (width-margin) + ' ' + y.toFixed(2) + ' l S');
      y -= 2;
    }
  }
  if (!hasText) throw new Error('No printable text was found.');
  return { width, height, pages };
}

function renderTextPdf(rendered) {
  const {width,height,pages} = layout(rendered);
  const objects = [
    '<< /Type /Catalog /Pages 2 0 R >>',
    '<< /Type /Pages /Count ' + pages.length + ' /Kids [' + pages.map((_,i) => (5+i*2)+' 0 R').join(' ') + '] >>',
    ...['Helvetica','Helvetica-Bold'].map(face => '<< /Type /Font /Subtype /Type1 /BaseFont /'+face+' /Encoding /WinAnsiEncoding >>')
  ];
  for (const page of pages) {
    const stream = page.join('\n') + '\n';
    objects.push('<< /Type /Page /Parent 2 0 R /MediaBox [0 0 '+width+' '+height+'] ' +
      '/Resources << /Font << /F0 3 0 R /F1 4 0 R >> >> /Contents '+(objects.length+2)+' 0 R >>',
      '<< /Length '+stream.length+' >>\nstream\n'+stream+'endstream');
  }
  let pdf = '%PDF-1.4\n';
  const xref = ['0000000000 65535 f \n'];
  for (const [i, obj] of objects.entries()) {
    xref.push(String(pdf.length).padStart(10,'0')+' 00000 n \n');
    pdf += (i+1)+' 0 obj\n'+obj+'\nendobj\n';
  }
  const start = pdf.length;
  pdf += 'xref\n0 '+xref.length+'\n'+xref.join('')+'trailer\n<< /Root 1 0 R /Size '+xref.length+' >>\nstartxref\n'+start+'\n%%EOF\n';
  // The layout count is never used as proof. The caller must parse these bytes.
  return Buffer.from(pdf, 'ascii');
}

module.exports = { renderTextPdf };
