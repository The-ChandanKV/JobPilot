/*
 * JobPilot built-in LaTeX renderer (safe, offline, no TeX required).
 *
 * This is intentionally a *subset* renderer for common single-column resume
 * LaTeX. It never executes TeX, never passes raw HTML through, and never loads
 * remote resources. Unsupported commands are reported as warnings so the UI
 * can tell the user when a real local TeX engine is needed.
 *
 * Works in the browser (window.JobPilotLatex) and in Node (module.exports).
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.JobPilotLatex = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const HTML_ESCAPES = { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' };

  const SIZE_CLASSES = new Set([
    'tiny', 'scriptsize', 'footnotesize', 'small', 'normalsize', 'large', 'Large', 'LARGE', 'huge', 'Huge'
  ]);

  const SYMBOL_COMMANDS = {
    '&': '&', '%': '%', '$': '$', '#': '#', '_': '_', '{': '{', '}': '}',
    'textbackslash': '\\', 'textasciitilde': '~', 'textasciicircum': '^', 'textbar': '|',
    'textendash': '–', 'textemdash': '—', 'textbullet': '•', 'textperiodcentered': '·',
    'ldots': '…', 'dots': '…', 'LaTeX': 'LaTeX', 'TeX': 'TeX', 'copyright': '©', 'textregistered': '®',
    'texttrademark': '™', 'pounds': '£', 'euro': '€', 'textdegree': '°'
  };

  const SPACE_COMMANDS = {
    ',': '&#8201;', ':': '&nbsp;', ';': '&nbsp;', '!': '', ' ': '&nbsp;', '~': '&nbsp;',
    quad: '&emsp;', qquad: '&emsp;&emsp;', enspace: '&ensp;', thinspace: '&#8201;'
  };

  const BLOCK_IGNORE_WITH_ARG = new Set([
    'label', 'index', 'bibliographystyle', 'bibliography', 'addcontentsline', 'phantomsection'
  ]);

  const LINEBREAK_CMD = '\\';

  function escapeHtml(value) {
    return String(value == null ? '' : value).replace(/[&<>"']/g, function (c) { return HTML_ESCAPES[c]; });
  }

  function escapeAttr(value) {
    return escapeHtml(value).replace(/\n/g, ' ');
  }

  function decodeEntities(value) {
    return String(value)
      .replace(/&#39;/g, "'").replace(/&quot;/g, '"').replace(/&gt;/g, '>').replace(/&lt;/g, '<').replace(/&amp;/g, '&')
      .replace(/&nbsp;/g, ' ').replace(/&emsp;/g, ' ').replace(/&ensp;/g, ' ').replace(/&#8201;/g, ' ');
  }

  /* ----------------------------- LaTeX escaping ---------------------------- */

  const LATEX_ESCAPE_MAP = {
    '\\': '\\textbackslash{}', '{': '\\{', '}': '\\}', '$': '\\$', '&': '\\&', '#': '\\#',
    '%': '\\%', '_': '\\_', '~': '\\textasciitilde{}', '^': '\\textasciicircum{}'
  };

  function escapeLatex(value) {
    return Array.from(String(value == null ? '' : value)).map(function (ch) {
      if (Object.prototype.hasOwnProperty.call(LATEX_ESCAPE_MAP, ch)) return LATEX_ESCAPE_MAP[ch];
      if (ch === '\u00a0') return '~';
      return ch;
    }).join('');
  }

  function sanitizeHttpUrl(raw) {
    let u = String(raw == null ? '' : raw).trim().replace(/[\u0000-\u001f\u007f\s]+/g, '');
    if (!u) return '';
    if (/^www\./i.test(u)) u = 'https://' + u;
    if (/^(https?:\/\/|mailto:|tel:)/i.test(u)) return u;
    return '';
  }

  function escapeLatexUrl(raw) {
    const u = sanitizeHttpUrl(raw);
    if (!u) return '';
    return Array.from(u).map(function (ch) {
      if (ch === '\\') return '\\textbackslash{}';
      if (ch === '{') return '\\{';
      if (ch === '}') return '\\}';
      if (ch === '%') return '\\%';
      if (ch === '#') return '\\#';
      if (ch === '&') return '\\&';
      return ch;
    }).join('');
  }

  /* ------------------------------- Tokenizer ------------------------------- */

  function stripComments(src) {
    let out = '';
    let i = 0;
    while (i < src.length) {
      const ch = src[i];
      if (ch === '\\' && i + 1 < src.length) {
        out += ch + src[i + 1];
        i += 2;
        continue;
      }
      if (ch === '%') {
        while (i < src.length && src[i] !== '\n') i++;
        continue;
      }
      out += ch;
      i++;
    }
    return out;
  }

  function typographic(text) {
    return text
      .replace(/---/g, '—')
      .replace(/--/g, '–')
      .replace(/``/g, '“')
      .replace(/''/g, '”');
  }

  function tokenize(src) {
    const tokens = [];
    let text = '';
    function flushText() {
      if (text) {
        tokens.push({ type: 'text', value: text });
        text = '';
      }
    }
    let i = 0;
    while (i < src.length) {
      const ch = src[i];
      if (ch === '\\') {
        const next = src[i + 1];
        if (next == null) { text += '\\'; i++; continue; }
        if (/[A-Za-z@]/.test(next)) {
          let j = i + 1;
          while (j < src.length && /[A-Za-z@]/.test(src[j])) j++;
          let name = src.slice(i + 1, j);
          let star = false;
          if (src[j] === '*') { star = true; j++; }
          flushText();
          tokens.push({ type: 'cmd', name: name, star: star });
          i = j;
          continue;
        }
        if (/\s/.test(next)) {
          // A backslash followed by whitespace is a control space (unless it is
          // an end-of-line and followed by another backslash, not valid TeX).
          flushText();
          tokens.push({ type: 'cmd', name: ' ', star: false });
          i += 2;
          continue;
        }
        flushText();
        tokens.push({ type: 'cmd', name: next, star: false });
        i += 2;
        continue;
      }
      if (ch === '{') { flushText(); tokens.push({ type: 'open' }); i++; continue; }
      if (ch === '}') { flushText(); tokens.push({ type: 'close' }); i++; continue; }
      if (ch === '~') { flushText(); tokens.push({ type: 'cmd', name: '~', star: false }); i++; continue; }
      if (ch === '$') {
        // Math mode is intentionally not supported. Keep raw source visible and
        // warn rather than rendering a misleading formula.
        let j = i + 1;
        while (j < src.length && src[j] !== '$') j++;
        if (j < src.length) {
          flushText();
          tokens.push({ type: 'math', raw: src.slice(i + 1, j) });
          i = j + 1;
          continue;
        }
      }
      text += ch;
      i++;
    }
    flushText();
    return tokens;
  }

  /* --------------------------- Token-list helpers -------------------------- */

  function skipWhitespace(nodes, idx) {
    let i = idx;
    while (i < nodes.length && nodes[i].type === 'text' && /^\s*$/.test(nodes[i].value)) i++;
    return i;
  }

  /** Read a brace group (or a single token) at idx. Returns [nodes, nextIdx]. */
  function readGroup(nodes, idx) {
    let i = idx;
    let sawWs = false;
    while (i < nodes.length && nodes[i].type === 'text' && /^\s*$/.test(nodes[i].value)) { i++; sawWs = true; }
    if (i >= nodes.length) return [[], idx];
    const first = nodes[i];
    if (first.type === 'open') {
      const out = [];
      let depth = 1;
      i++;
      while (i < nodes.length && depth > 0) {
        const n = nodes[i];
        if (n.type === 'open') depth++;
        else if (n.type === 'close') {
          depth--;
          if (depth === 0) { i++; break; }
        }
        out.push(n);
        i++;
      }
      return [out, i];
    }
    if (!sawWs) return [[first], i + 1];
    return [[], idx];
  }

  /** Read an optional [...] argument. Returns [rawString|null, nextIdx]. */
  function readOptional(nodes, idx) {
    let i = idx;
    while (i < nodes.length && nodes[i].type === 'text' && /^\s*$/.test(nodes[i].value)) i++;
    if (i >= nodes.length || nodes[i].type !== 'text' || nodes[i].value.charAt(0) !== '[') return [null, idx];
    let raw = '';
    let j = i;
    while (j < nodes.length) {
      const n = nodes[j];
      if (n.type === 'text') {
        let t = n.value;
        if (j === i) t = t.slice(1);
        const close = t.indexOf(']');
        if (close !== -1) {
          raw += t.slice(0, close);
          return [raw, j + 1];
        }
        raw += t;
      } else if (n.type === 'cmd') {
        raw += '\\' + n.name;
      } else if (n.type === 'open') raw += '{';
      else if (n.type === 'close') raw += '}';
      else if (n.type === 'math') raw += '$' + n.raw + '$';
      j++;
    }
    return [null, idx];
  }

  function nodesToText(nodes) {
    let out = '';
    for (const n of nodes) {
      if (n.type === 'text') out += n.value;
      else if (n.type === 'math') out += '$' + n.raw + '$';
      else if (n.type === 'open') out += '{';
      else if (n.type === 'close') out += '}';
      else if (n.type === 'cmd') {
        if (Object.prototype.hasOwnProperty.call(SYMBOL_COMMANDS, n.name)) out += SYMBOL_COMMANDS[n.name];
        else if (n.name === '\\') out += '\n';
        else out += '';
      }
    }
    return out;
  }

  function parseLengthToPt(raw, maxPt) {
    const m = String(raw == null ? '' : raw).trim().match(/^(-?\d+(?:\.\d+)?)\s*(pt|em|ex|in|cm|mm)\b/i);
    if (!m) return null;
    let value = parseFloat(m[1]);
    const unit = m[2].toLowerCase();
    if (unit === 'em') value *= 10;
    else if (unit === 'ex') value *= 4.3;
    else if (unit === 'in') value *= 72;
    else if (unit === 'cm') value *= 28.3465;
    else if (unit === 'mm') value *= 2.83465;
    if (!isFinite(value)) return null;
    value = Math.max(0, Math.min(maxPt == null ? 72 : maxPt, value));
    return Math.round(value * 100) / 100;
  }

  /* ------------------------------- Rendering ------------------------------- */

  function addWarning(ctx, message) {
    ctx.warnings.add(message);
  }

  function renderInline(nodes, ctx) {
    let out = '';
    let i = 0;
    while (i < nodes.length) {
      const n = nodes[i];
      if (n.type === 'text') { out += escapeHtml(typographic(n.value)); i++; continue; }
      if (n.type === 'open') {
        // Braces scope declarations; they are not printed literally.
        const [inner, ni] = readGroup(nodes, i);
        out += renderInline(inner, ctx);
        i = ni; continue;
      }
      if (n.type === 'close') { i++; continue; }
      if (n.type === 'math') {
        addWarning(ctx, 'Math mode ($...$) is shown as raw text by the built-in renderer.');
        out += escapeHtml('$' + n.raw + '$');
        i++;
        continue;
      }
      if (n.type !== 'cmd') { i++; continue; }
      const name = n.name;

      if (SIZE_CLASSES.has(name)) {
        const rest = renderInline(nodes.slice(i + 1), ctx);
        return out + '<span class="latex-' + name + '">' + rest + '</span>';
      }
      if (name === 'bfseries' || name === 'bf') {
        return out + '<strong>' + renderInline(nodes.slice(i + 1), ctx) + '</strong>';
      }
      if (name === 'itshape' || name === 'it' || name === 'slshape' || name === 'sl') {
        return out + '<em>' + renderInline(nodes.slice(i + 1), ctx) + '</em>';
      }
      if (name === 'ttfamily' || name === 'tt') {
        return out + '<code>' + renderInline(nodes.slice(i + 1), ctx) + '</code>';
      }
      if (name === 'mdseries' || name === 'upshape' || name === 'normalfont' || name === 'rmfamily' || name === 'sffamily' || name === 'selectfont') {
        i++;
        continue;
      }

      if (name === 'textbf' || name === 'textmd') {
        const [arg, ni] = readGroup(nodes, i + 1);
        out += name === 'textbf' ? '<strong>' + renderInline(arg, ctx) + '</strong>' : renderInline(arg, ctx);
        i = ni; continue;
      }
      if (name === 'textit' || name === 'emph' || name === 'textsl') {
        const [arg, ni] = readGroup(nodes, i + 1);
        out += '<em>' + renderInline(arg, ctx) + '</em>';
        i = ni; continue;
      }
      if (name === 'underline' || name === 'uline') {
        const [arg, ni] = readGroup(nodes, i + 1);
        out += '<u>' + renderInline(arg, ctx) + '</u>';
        i = ni; continue;
      }
      if (name === 'texttt') {
        const [arg, ni] = readGroup(nodes, i + 1);
        out += '<code>' + renderInline(arg, ctx) + '</code>';
        i = ni; continue;
      }
      if (name === 'textsc') {
        const [arg, ni] = readGroup(nodes, i + 1);
        out += '<span class="latex-textsc">' + renderInline(arg, ctx) + '</span>';
        i = ni; continue;
      }
      if (name === 'textrm' || name === 'textsf' || name === 'textnormal' || name === 'textup' || name === 'text' || name === 'mbox' || name === 'hbox' || name === 'mathrm' || name === 'operatorname') {
        const [arg, ni] = readGroup(nodes, i + 1);
        out += renderInline(arg, ctx);
        i = ni; continue;
      }
      if (name === 'mathbf') {
        const [arg, ni] = readGroup(nodes, i + 1);
        out += '<strong>' + renderInline(arg, ctx) + '</strong>';
        i = ni; continue;
      }
      if (name === 'mathit') {
        const [arg, ni] = readGroup(nodes, i + 1);
        out += '<em>' + renderInline(arg, ctx) + '</em>';
        i = ni; continue;
      }
      if (name === 'href') {
        const [urlNodes, ni] = readGroup(nodes, i + 1);
        const [labelNodes, nj] = readGroup(nodes, ni);
        const rawUrl = nodesToText(urlNodes).trim();
        const url = sanitizeHttpUrl(rawUrl);
        const label = renderInline(labelNodes, ctx);
        if (!url) {
          addWarning(ctx, 'A link with an unsupported or unsafe URL was shown as plain text.');
          out += label || escapeHtml(rawUrl);
        } else {
          const external = /^https?:/i.test(url);
          out += '<a href="' + escapeAttr(url) + '"' + (external ? ' target="_blank" rel="noopener noreferrer"' : '') + '>' + (label || escapeHtml(url)) + '</a>';
        }
        i = nj; continue;
      }
      if (name === 'url' || name === 'nolinkurl') {
        const [urlNodes, ni] = readGroup(nodes, i + 1);
        const rawUrl = nodesToText(urlNodes).trim();
        const url = sanitizeHttpUrl(rawUrl);
        if (url) {
          const external = /^https?:/i.test(url);
          out += '<a href="' + escapeAttr(url) + '"' + (external ? ' target="_blank" rel="noopener noreferrer"' : '') + '>' + escapeHtml(rawUrl) + '</a>';
        } else {
          addWarning(ctx, 'A link with an unsupported or unsafe URL was ignored.');
          out += escapeHtml(rawUrl);
        }
        i = ni; continue;
      }
      if (name === 'textcolor' || name === 'color') {
        const [, ni] = readGroup(nodes, i + 1);
        if (name === 'textcolor') {
          const [arg, nj] = readGroup(nodes, ni);
          out += renderInline(arg, ctx);
          i = nj;
        } else {
          i = ni;
        }
        addWarning(ctx, 'Text colors are ignored by the built-in renderer.');
        continue;
      }
      if (name === 'hspace' || name === 'hspace*') {
        const [arg, ni] = readGroup(nodes, i + 1);
        const raw = nodesToText(arg).trim();
        if (/^(\\fill|\\stretch|0pt)?$/.test(raw) && raw !== '0pt') out += '<span class="hfill-gap" aria-hidden="true"></span>';
        else {
          const pt = parseLengthToPt(raw, 96);
          if (pt != null) out += '<span class="latex-hspace" style="display:inline-block;width:' + pt + 'pt"></span>';
        }
        i = ni; continue;
      }
      if (name === 'hfill' || name === 'dotfill' || name === 'hrulefill') {
        out += '<span class="hfill-gap" aria-hidden="true"></span>';
        i++; continue;
      }
      if (Object.prototype.hasOwnProperty.call(SPACE_COMMANDS, name)) {
        out += SPACE_COMMANDS[name]; i++; continue;
      }
      if (name === LINEBREAK_CMD || name === 'newline' || name === 'linebreak') {
        const [, afterOpt] = readOptional(nodes, i + 1);
        out += '<br>'; i = afterOpt; continue;
      }
      if (name === 'par') { out += '<br>'; i++; continue; }
      if (Object.prototype.hasOwnProperty.call(SYMBOL_COMMANDS, name)) {
        out += escapeHtml(SYMBOL_COMMANDS[name]); i++; continue;
      }
      if (name === 'today') {
        out += escapeHtml(new Date().toLocaleDateString('en-US', { year: 'numeric', month: 'long', day: 'numeric' }));
        i++; continue;
      }
      if (name === 'begin' || name === 'end') {
        const [arg, ni] = readGroup(nodes, i + 1);
        addWarning(ctx, 'An environment inside a line was flattened by the built-in renderer.');
        i = ni; continue;
      }
      if (name === 'vspace' || name === 'vspace*' || name === 'hspace') {
        const [, ni] = readGroup(nodes, i + 1);
        i = ni; continue;
      }
      if (name === 'item') {
        out += '• '; i++; continue;
      }
      if (name === 'centering' || name === 'noindent' || name === 'raggedright' || name === 'raggedleft') {
        i++; continue;
      }

      // Unknown command: keep the first braced argument's text, report a warning.
      let j = skipWhitespace(nodes, i + 1);
      if (j < nodes.length && nodes[j].type === 'open') {
        const [arg, nj] = readGroup(nodes, j);
        addWarning(ctx, 'Unsupported command \\' + name + '{} — its text was kept, but formatting may differ.');
        out += renderInline(arg, ctx);
        i = nj;
      } else {
        addWarning(ctx, 'Unsupported command \\' + name + ' was ignored.');
        i = j > i ? (j > i + 1 ? j : i + 1) : i + 1;
      }
    }
    return out;
  }

  function isBlankLineHtml(line) {
    const text = decodeEntities(String(line).replace(/<[^>]*>/g, '')).replace(/\s+/g, '');
    return text.length === 0 && !/hfill-gap/.test(line);
  }

  function renderLine(line) {
    if (/hfill-gap/.test(line)) {
      const parts = line.split(/<span class="hfill-gap"[^>]*><\/span>/);
      if (parts.length >= 2) {
        const left = parts[0].trim();
        const right = parts.slice(1).join(' ').trim();
        return '<div class="latex-line latex-hfill-line"><span>' + left + '</span><span class="latex-hfill-right">' + right + '</span></div>';
      }
    }
    return '<div class="latex-line">' + line.trim() + '</div>';
  }

  function renderLines(buf, ctx) {
    if (!buf.length) return '';
    const html = renderInline(buf, ctx);
    const lines = html.split(/<br\s*\/?>/i);
    let out = '';
    for (const line of lines) {
      if (isBlankLineHtml(line)) continue;
      out += renderLine(line);
    }
    return out;
  }

  function takeEnvironment(nodes, start, env, ctx) {
    let depth = 1;
    let j = start;
    while (j < nodes.length) {
      const n = nodes[j];
      if (n.type === 'cmd' && n.name === 'begin') {
        const [a, k] = readGroup(nodes, j + 1);
        if (nodesToText(a).trim() === env) depth++;
        j = Math.max(k, j + 1);
        continue;
      }
      if (n.type === 'cmd' && n.name === 'end') {
        const [a, k] = readGroup(nodes, j + 1);
        if (nodesToText(a).trim() === env) {
          depth--;
          if (depth === 0) return [nodes.slice(start, j), k];
        }
        j = Math.max(k, j + 1);
        continue;
      }
      j++;
    }
    addWarning(ctx, 'Missing \\end{' + env + '}; the rest of the document was rendered inside it.');
    return [nodes.slice(start), nodes.length];
  }

  function renderList(content, ordered, ctx) {
    const items = [];
    let current = null;
    let i = 0;
    while (i < content.length) {
      const n = content[i];
      if (n.type === 'cmd' && n.name === 'item') {
        let j = i + 1;
        const [label, j2] = readOptional(content, j);
        current = { label: label, nodes: [] };
        items.push(current);
        i = j2;
        continue;
      }
      if (current) current.nodes.push(n);
      // Text before the first \item is ignored, as in LaTeX lists.
      i++;
    }
    const tag = ordered ? 'ol' : 'ul';
    let html = '<' + tag + ' class="latex-list ' + (ordered ? 'latex-enumerate' : 'latex-itemize') + '">';
    for (const item of items) {
      const label = item.label ? '<span class="latex-item-label">' + escapeHtml(item.label) + '</span> ' : '';
      html += '<li>' + label + renderBlocks(item.nodes, ctx) + '</li>';
    }
    html += '</' + tag + '>';
    return html;
  }

  function splitOnTopLevelCmd(nodes, names) {
    const chunks = [];
    let current = [];
    let i = 0;
    while (i < nodes.length) {
      const n = nodes[i];
      if (n.type === 'cmd' && names.has(n.name)) {
        chunks.push(current);
        current = [];
        let next = i + 1;
        if (n.name === LINEBREAK_CMD) { const [, nj] = readOptional(nodes, next); next = nj; }
        i = next;
        continue;
      }
      current.push(n);
      i++;
    }
    chunks.push(current);
    return chunks;
  }

  function renderCenter(content, ctx) {
    const chunks = splitOnTopLevelCmd(content, new Set([LINEBREAK_CMD, 'newline', 'par']));
    let html = '<div class="latex-center">';
    for (const chunk of chunks) {
      if (!chunk.length) continue;
      const inner = renderInline(chunk, ctx).trim();
      if (isBlankLineHtml(inner)) continue;
      html += '<div class="latex-center-line">' + inner + '</div>';
    }
    html += '</div>';
    return html;
  }

  function renderEnvironment(env, content, ctx) {
    if (env === 'itemize') return renderList(content, false, ctx);
    if (env === 'enumerate') return renderList(content, true, ctx);
    if (env === 'description') return renderList(content, false, ctx);
    if (env === 'center') return renderCenter(content, ctx);
    if (env === 'flushleft' || env === 'flushright' || env === 'quote' || env === 'quotation' || env === 'samepage' || env === 'minipage' || env === 'abstract' || env === 'document') {
      return renderBlocks(content, ctx);
    }
    if (env === 'tabular' || env === 'tabularx' || env === 'array' || env === 'longtable') {
      // Column specs (e.g. {p{3in}r}) were already consumed by the caller.
      addWarning(ctx, 'Table/tabular layout is flattened by the built-in renderer; text is kept.');
      return '<div class="latex-tabular-flat">' + renderBlocks(content, ctx) + '</div>';
    }
    if (env === 'verbatim' || env === 'lstlisting' || env === 'minted') {
      addWarning(ctx, 'Code/verbatim environments are flattened by the built-in renderer.');
      const raw = nodesToText(content);
      return '<pre class="latex-pre">' + escapeHtml(raw.trim()) + '</pre>';
    }
    addWarning(ctx, 'Unsupported environment {' + env + '} — its contents were kept, but layout may differ.');
    return '<div class="latex-env">' + renderBlocks(content, ctx) + '</div>';
  }

  function skipDefinition(nodes, idx) {
    // Best-effort skip of \newcommand{\foo}[2][default]{body}
    let i = idx;
    i = skipWhitespace(nodes, i);
    if (i < nodes.length && (nodes[i].type === 'open' || nodes[i].type === 'cmd')) {
      if (nodes[i].type === 'open') { const [, ni] = readGroup(nodes, i); i = ni; }
      else i++;
    }
    for (let k = 0; k < 3; k++) {
      const [opt, ni] = readOptional(nodes, i);
      if (opt == null) break;
      i = ni;
    }
    i = skipWhitespace(nodes, i);
    if (i < nodes.length && nodes[i].type === 'open') { const [, ni] = readGroup(nodes, i); i = ni; }
    return i;
  }

  function renderBlocks(nodes, ctx) {
    let out = '';
    let buf = [];
    function flush() {
      if (buf.length) {
        out += renderLines(buf, ctx);
        buf = [];
      }
    }
    let i = 0;
    while (i < nodes.length) {
      const n = nodes[i];
      if (n.type !== 'cmd') { buf.push(n); i++; continue; }
      const name = n.name;

      if (name === 'section' || name === 'subsection' || name === 'subsubsection') {
        flush();
        const [arg, ni] = readGroup(nodes, i + 1);
        const level = name === 'section' ? 2 : (name === 'subsection' ? 3 : 4);
        out += '<h' + level + ' class="latex-heading latex-section">' + renderInline(arg, ctx) + '</h' + level + '>';
        i = ni; continue;
      }
      if (name === 'begin') {
        flush();
        const [envArg, ni] = readGroup(nodes, i + 1);
        const env = nodesToText(envArg).trim();
        let j = ni;
        if (env === 'tabular' || env === 'tabularx' || env === 'array' || env === 'longtable') {
          const [spec, nj] = readGroup(nodes, j);
          j = nj;
        }
        if (env === 'minipage') {
          const [width, nj] = readGroup(nodes, j);
          j = nj;
        }
        const [content, after] = takeEnvironment(nodes, j, env, ctx);
        out += renderEnvironment(env, content, ctx);
        i = after; continue;
      }
      if (name === 'end') {
        flush();
        const [envArg, ni] = readGroup(nodes, i + 1);
        addWarning(ctx, 'Unmatched \\end{' + nodesToText(envArg).trim() + '} was ignored.');
        i = ni; continue;
      }
      if (name === 'vspace' || name === 'vspace*' || name === 'vskip') {
        flush();
        const [arg, ni] = readGroup(nodes, i + 1);
        const pt = parseLengthToPt(nodesToText(arg), 36);
        if (pt != null && pt > 0) out += '<div class="latex-vspace" style="height:' + pt + 'pt"></div>';
        i = ni; continue;
      }
      if (name === 'smallskip' || name === 'medskip' || name === 'bigskip') {
        flush();
        const pts = name === 'smallskip' ? 3 : (name === 'medskip' ? 6 : 12);
        out += '<div class="latex-vspace" style="height:' + pts + 'pt"></div>';
        i++; continue;
      }
      if (name === 'hrule' || name === 'hline') {
        flush(); out += '<hr class="latex-rule">'; i++; continue;
      }
      if (name === 'rule') {
        flush();
        const [, ni] = readGroup(nodes, i + 1);
        const [, nj] = readGroup(nodes, ni);
        out += '<hr class="latex-rule">'; i = nj; continue;
      }
      if (name === 'newcommand' || name === 'renewcommand' || name === 'providecommand' || name === 'def' || name === 'gdef' || name === 'edef' || name === 'xdef') {
        addWarning(ctx, 'Custom macro definitions in the document body are not executed by the built-in renderer.');
        i = skipDefinition(nodes, i + 1); continue;
      }
      if (BLOCK_IGNORE_WITH_ARG.has(name)) {
        const [, ni] = readGroup(nodes, i + 1);
        i = ni; continue;
      }
      if (name === 'newpage' || name === 'pagebreak' || name === 'clearpage') {
        flush();
        out += '<div class="latex-page-break"></div>';
        i++; continue;
      }
      if (name === 'maketitle' || name === 'tableofcontents' || name === 'centering' || name === 'raggedright' || name === 'raggedleft' || name === 'noindent' || name === 'vfill' || name === 'bigskipbreak') {
        i++; continue;
      }
      if (name === 'newgeometry' || name === 'restoregeometry' || name === 'geometry' || name === 'pagestyle' || name === 'thispagestyle' || name === 'setlength' || name === 'addtolength' || name === 'setcounter') {
        const [, ni] = readGroup(nodes, i + 1);
        i = ni; continue;
      }
      if (name === 'title' || name === 'author' || name === 'date') {
        // Fed to \maketitle in classic documents, which we do not render.
        const [, ni] = readGroup(nodes, i + 1);
        i = ni; continue;
      }
      buf.push(n); i++;
    }
    flush();
    return out;
  }

  function extractDocument(src) {
    const clean = stripComments(String(src == null ? '' : src).replace(/\r\n?/g, '\n'));
    const beginMatch = /\\begin\s*\{\s*document\s*\}/.exec(clean);
    let preamble = '';
    let body = clean;
    if (beginMatch) {
      preamble = clean.slice(0, beginMatch.index);
      const bodyStart = beginMatch.index + beginMatch[0].length;
      const endRe = /\\end\s*\{\s*document\s*\}/g;
      let lastEnd = null;
      let m;
      while ((m = endRe.exec(clean)) !== null) { if (m.index >= bodyStart) lastEnd = m; }
      body = clean.slice(bodyStart, lastEnd ? lastEnd.index : clean.length);
    }
    return { preamble: preamble, body: body };
  }

  function renderLatex(source, options) {
    const opts = options || {};
    const doc = extractDocument(source);
    const warnings = new Set();
    const ctx = { warnings: warnings };

    let paper = opts.paper || 'letter';
    let fontSize = 10;
    const margin = doc.preamble.match(/\bmargin\s*=\s*(\d*\.?\d+)\s*(in|cm|mm|pt)\b/i);
    const marginPt = margin ? Math.max(24, Math.min(80, Number(margin[1]) *
      ({ in: 72, cm: 72/2.54, mm: 72/25.4, pt: 1 }[margin[2].toLowerCase()]))) : null;
    let bodyFound = false;
    let hasPreamble = doc.preamble.trim().length > 0;

    const classMatch = /\\documentclass\s*(?:\[([^\]]*)\])?\s*\{([^}]*)\}/.exec(doc.preamble);
    if (classMatch) {
      const clsOpts = classMatch[1] || '';
      if (/\b(a4paper)\b/i.test(clsOpts)) paper = 'a4';
      else if (/\b(letterpaper|legalpaper)\b/i.test(clsOpts)) paper = 'letter';
      const sizeMatch = clsOpts.match(/\b(10|11|12)pt\b/);
      if (sizeMatch) fontSize = parseInt(sizeMatch[1], 10);
      bodyFound = true;
    }
    if (!opts.paper && /\\documentclass/.test(doc.preamble) === false) {
      paper = opts.paper || paper;
    }
    if (/\\begin\s*\{\s*document\s*\}/.test(stripComments(String(source || '')))) bodyFound = true;

    if (/\\newcommand|\\renewcommand|\\providecommand|\\def\b|\\DeclareMathOperator/.test(doc.preamble)) {
      addWarning(ctx, 'The preamble defines custom macros. The built-in renderer does not execute them; complex LaTeX needs a local TeX engine (e.g. TeX Live or MiKTeX).');
    }
    if (/\\(input|include|import|subfile)\s*\{/.test(doc.preamble + '\n' + doc.body)) {
      addWarning(ctx, 'External \\input/\\include files are not loaded by the built-in renderer.');
    }
    if (/\\begin\s*\{(tikzpicture|picture)\}/.test(doc.body)) {
      addWarning(ctx, 'Picture/TikZ diagrams are not rendered by the built-in renderer.');
    }

    const tokens = tokenize(doc.body);
    let html = renderBlocks(tokens, ctx);
    if (!html.trim()) {
      addWarning(ctx, 'No renderable text was found in the LaTeX source.');
      html = '';
    }
    return {
      html: html,
      warnings: Array.from(warnings),
      meta: {
        paper: paper === 'a4' ? 'a4' : 'letter',
        fontSize: fontSize,
        marginPt,
        hasPreamble: hasPreamble,
        documentEnvironmentFound: bodyFound
      }
    };
  }

  /* ------------------------- Text helpers / import ------------------------- */

  function htmlToText(html) {
    return decodeEntities(String(html || '')
      .replace(/<li[^>]*>/gi, '\n• ')
      .replace(/<\/(li|div|ul|ol|h[1-6]|p|tr|pre)>/gi, '\n')
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<[^>]*>/g, ''))
      .replace(/\u00a0/g, ' ');
  }

  function htmlToLines(html) {
    return htmlToText(html).split('\n').map(function (l) { return l.replace(/\s+/g, ' ').trim(); }).filter(Boolean);
  }

  /**
   * Heuristic, deliberately conservative import of a pasted LaTeX resume.
   * It fills only contact details, summary, and skills. Experience/education
   * remain a manual review step because arbitrary resume LaTeX layouts cannot
   * be mapped to facts reliably.
   */
  function importProfileFacts(source) {
    const doc = extractDocument(source);
    const tokens = tokenize(doc.body);
    const ctx = { warnings: new Set() };
    const sections = [];
    let pre = [];
    let current = null;
    let i = 0;

    function pushSection(title, nodes) {
      current = { title: title, nodes: nodes };
      sections.push(current);
    }

    while (i < tokens.length) {
      const n = tokens[i];
      if (n.type === 'cmd' && (n.name === 'section' || n.name === 'subsection')) {
        const [arg, ni] = readGroup(tokens, i + 1);
        pushSection(nodesToText(arg).trim(), []);
        i = ni; continue;
      }
      if (current) current.nodes.push(n); else pre.push(n);
      i++;
    }

    const preLines = htmlToLines(renderBlocks(pre, ctx));
    const preText = preLines.join('\n');
    const allText = htmlToLines(renderBlocks(tokens, ctx)).join('\n');

    const emailMatch = (preText + '\n' + allText).match(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/i);
    let phone = '';
    const phoneCandidates = (preText + '\n' + allText).match(/\+?\d[\d().\-\s]{7,}\d/g) || [];
    for (const c of phoneCandidates) {
      const digits = c.replace(/\D/g, '');
      if (digits.length >= 10 && digits.length <= 15) { phone = c.replace(/\s+/g, ' ').trim(); break; }
    }

    function findUrl(re) {
      const m = (preText + '\n' + allText).match(re);
      return m ? m[0].replace(/[).,;]+$/, '') : '';
    }
    const linkedin = findUrl(/https?:\/\/(?:[a-z]{2,3}\.)?linkedin\.com\/[^\s,;|)]+/i);
    const github = findUrl(/https?:\/\/(?:[a-z]{2,3}\.)?github\.com\/[^\s,;|)]+/i);
    let website = '';
    const urls = (preText.match(/https?:\/\/[^\s,;|)]+/gi) || []).map(function (u) { return u.replace(/[).,;]+$/, ''); });
    for (const u of urls) {
      if (!/linkedin\.com|github\.com/i.test(u)) { website = u; break; }
    }

    let fullName = '';
    const nameLines = preLines.filter(function (l) {
      if (!l || l.length > 80) return false;
      if (/@|https?:\/\/|www\.|\d{3}/.test(l)) return false;
      if (/^(resume|curriculum vitae|cv)$/i.test(l)) return false;
      return true;
    });
    if (nameLines.length) fullName = nameLines[0];

    let headline = '';
    const nonContactLines = preLines.filter(function (l) {
      return l && !/@|https?:\/\/|www\.|\+?\d[\d().\-\s]{7,}\d/.test(l) && l !== fullName;
    });
    if (nonContactLines.length && nonContactLines[0].length <= 110) headline = nonContactLines[0];
    if (/^(summary|profile|objective|about)$/i.test(headline)) headline = '';

    let summary = '';
    const skills = [];
    const notes = [];
    for (const sec of sections) {
      const title = sec.title;
      const secHtml = renderBlocks(sec.nodes, Object.assign({}, ctx, { warnings: new Set() }));
      const lines = htmlToLines(secHtml);
      if (/^(summary|professional summary|profile|objective|about( me)?)$/i.test(title)) {
        const text = lines.join(' ').replace(/^•\s*/, '').replace(/\s+/g, ' ').trim();
        if (text) summary = text.slice(0, 1500);
      } else if (/^(skills|technical skills|core skills|core competencies|technologies|tech stack)$/i.test(title)) {
        for (const rawLine of lines) {
          let line = rawLine.replace(/^•\s*/, '').replace(/^[-–—]\s*/, '').trim();
          if (!line) continue;
          let category = 'Skills';
          let rest = line;
          const colon = line.indexOf(':');
          if (colon > 0 && colon <= 32) {
            category = line.slice(0, colon).trim();
            rest = line.slice(colon + 1).trim();
          }
          const items = rest.split(/[,;|•·]/).map(function (s) { return s.replace(/\.$/, '').trim(); }).filter(function (s) { return s && s.length <= 60; });
          if (!items.length) continue;
          let existing = skills.find(function (s) { return s.category.toLowerCase() === category.toLowerCase(); });
          if (!existing) { existing = { category: category, items: [] }; skills.push(existing); }
          for (const item of items) if (!existing.items.includes(item)) existing.items.push(item);
        }
      } else if (/^(experience|work experience|employment|projects|education|certifications?)$/i.test(title)) {
        notes.push('“' + title + '” was not imported automatically. Review and copy those details into the structured facts.');
      }
    }

    const contact = {};
    if (fullName) contact.fullName = fullName;
    if (headline) contact.headline = headline;
    if (emailMatch) contact.email = emailMatch[0];
    if (phone) contact.phone = phone;
    if (linkedin) contact.linkedin = linkedin;
    if (github) contact.github = github;
    if (website) contact.website = website;

    return {
      contact: contact,
      summary: summary,
      skills: skills,
      notes: notes,
      warnings: Array.from(ctx.warnings)
    };
  }

  return {
    renderLatex: renderLatex,
    importProfileFacts: importProfileFacts,
    escapeLatex: escapeLatex,
    escapeLatexUrl: escapeLatexUrl,
    escapeHtml: escapeHtml,
    htmlToText: htmlToText,
    sanitizeHttpUrl: sanitizeHttpUrl,
    _tokenize: tokenize,
    _extractDocument: extractDocument
  };
});
