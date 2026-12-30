/*
 * JobPilot deterministic matcher + truthful tailoring.
 *
 * Everything here runs locally (browser or Node tests). No model, no network,
 * no hidden facts. Tailoring only reorders, selects, and reformats facts that
 * already exist in the user's structured profile. It never adds a skill,
 * employer, date, metric, or claim from a job description.
 */
import { analyzeRequirements, extractKeywords as requirements, scoreTextWithMatches } from "../requirements.ts";

const __jobPilotMatcher = (() => {
  'use strict';

  function splitSkills(skills) {
    return (Array.isArray(skills) ? skills : []).filter(Boolean).map(function (s) {
      return { category: s.category || 'Skills', items: (Array.isArray(s.items) ? s.items : []).filter(Boolean) };
    });
  }

  function matchJob(job, profile) {
    return analyzeRequirements(requirements(job || {}), profile || {});
  }

  function scoreText(text, keywords) {
    return scoreTextWithMatches(text, keywords).score;
  }

  function cloneJson(value) { return JSON.parse(JSON.stringify(value == null ? null : value)); }

  function stableSortByScoreDescending(items) {
    return items.map(function (item, i) { return { item: item, i: i }; })
      .toSorted(function (a, b) { return (b.item.score || 0) - (a.item.score || 0) || a.i - b.i; })
      .map(function (x) { return x.item; });
  }

  /**
   * Build a tailored *view* of the user's facts. Only reordering and selection
   * happen here. A single derived line (summaryAddon) lists matched skills that
   * already appear in the user's Skills facts, and it can be dropped by autofit.
   */
  function buildTailoredResume(profile, job) {
    const p = cloneJson(profile || {});
    const keywords = requirements(job || {});
    const analysis = analyzeRequirements(keywords, p);
    const c = p.contact || {};
    const listed = splitSkills(p.skills).flatMap(group => group.items);
    const addonTerms = analysis.matched
      .filter(item => !item.via)
      .map(item => listed.find(skill => skill.toLowerCase() === item.term.toLowerCase()))
      .filter(Boolean)
      .slice(0, 4);
    const baseSummary = String(p.summary || '').replace(/\s+/g, ' ').trim();
    const summaryAddon = baseSummary && addonTerms.length >= 2
      ? 'Best-matched skills for this role: ' + addonTerms.join(', ') + '.'
      : '';

    const skillGroups = [];
    for (const group of splitSkills(p.skills)) {
      const items = group.items.map(function (text, i) {
        return { text: text, score: scoreText(text, keywords), originalIndex: i };
      });
      if (!items.length) continue;
      items.sort(function (a, b) { return b.score - a.score || a.originalIndex - b.originalIndex; });
      const categoryScore = scoreText(group.category, keywords) + items.reduce(function (n, it) { return n + it.score; }, 0);
      skillGroups.push({ category: group.category, score: Math.round(categoryScore * 100) / 100, items: items, originalIndex: skillGroups.length });
    }
    skillGroups.sort(function (a, b) { return b.score - a.score || a.originalIndex - b.originalIndex; });

    const experience = (Array.isArray(p.experience) ? p.experience : []).map(function (e, ei) {
      const bullets = (Array.isArray(e.bullets) ? e.bullets : []).map(function (text, bi) {
        const s = scoreTextWithMatches(text, keywords);
        return { id: 'e' + ei + 'b' + bi, text: text, score: s.score, matchedTerms: s.terms, originalIndex: bi };
      });
      bullets.sort(function (a, b) { return b.score - a.score || a.originalIndex - b.originalIndex; });
      return {
        title: e.title || '', company: e.company || '', location: e.location || '', start: e.start || '', end: e.end || '',
        bullets: bullets
      };
    });

    const projects = (Array.isArray(p.projects) ? p.projects : []).map(function (pr, pi) {
      const s = scoreTextWithMatches((pr.name || '') + ' ' + (pr.description || ''), keywords);
      return { id: 'p' + pi, name: pr.name || '', link: pr.link || '', description: pr.description || '', score: s.score, matchedTerms: s.terms, originalIndex: pi };
    });

    const certifications = (Array.isArray(p.certifications) ? p.certifications : []).map(function (cert, ci) {
      const s = scoreTextWithMatches((cert.name || '') + ' ' + (cert.issuer || ''), keywords);
      return { id: 'c' + ci, name: cert.name || '', issuer: cert.issuer || '', year: cert.year || '', score: s.score, matchedTerms: s.terms, originalIndex: ci };
    });

    return {
      contact: c,
      additional: p.additional || '',
      summaryBase: baseSummary,
      summaryAddon: summaryAddon,
      skills: skillGroups,
      experience: experience,
      projects: stableSortByScoreDescending(projects),
      education: Array.isArray(p.education) ? p.education.map(function (ed) { return cloneJson(ed); }) : [],
      certifications: stableSortByScoreDescending(certifications),
      analysis: analysis,
      addedFacts: [] // Tailoring never adds facts. Kept explicit for UI/tests.
    };
  }

  /**
   * Optional-content removal order for fitting one page. Bullets that are the
   * top-scoring bullet of a role are mandatory; only extra bullets are removable.
   * The app can offer additional omissions, such as an entire older role.
   */
  function dropCandidates(model) {
    const out = [];
    if (model.summaryAddon) {
      out.push({ id: 'summaryAddon', type: 'summaryAddon', score: 0, label: 'Auto-generated matched-skills line (base summary is kept)' });
    }
    const certs = model.certifications.toSorted(function (a, b) { return a.score - b.score || b.originalIndex - a.originalIndex; });
    for (const c of certs) out.push({ id: c.id, type: 'certification', score: c.score, label: 'Certification: ' + (c.name || 'Untitled') });

    const projects = model.projects.toSorted(function (a, b) { return a.score - b.score || b.originalIndex - a.originalIndex; });
    for (const p of projects) out.push({ id: p.id, type: 'project', score: p.score, label: 'Project: ' + (p.name || 'Untitled') });

    const bullets = [];
    for (const e of model.experience) {
      // bullets are already sorted best-first; keep the first, extra bullets are optional.
      for (let i = 1; i < e.bullets.length; i++) {
        const b = e.bullets[i];
        bullets.push({ id: b.id, type: 'bullet', score: b.score, label: 'Bullet (' + (e.title || 'Experience') + '): ' + shorten(b.text, 70), _order: i });
      }
    }
    bullets.sort(function (a, b) { return a.score - b.score || b._order - a._order; });
    for (const b of bullets) out.push({ id: b.id, type: b.type, score: b.score, label: b.label });
    return out;
  }

  function shorten(text, max) {
    const s = String(text || '').replace(/\s+/g, ' ').trim();
    return s.length > max ? s.slice(0, max - 1).trimEnd() + '…' : s;
  }

  function droppedSet(dropped) {
    if (dropped instanceof Set) return dropped;
    return new Set(Array.isArray(dropped) ? dropped : []);
  }

  /* --------------------------- Canonical LaTeX --------------------------- */

  const LATEX_ESCAPES = {
    '\\': '\\textbackslash{}', '{': '\\{', '}': '\\}', '$': '\\$', '&': '\\&', '#': '\\#', '%': '\\%', '_': '\\_',
    '~': '\\textasciitilde{}', '^': '\\textasciicircum{}'
  };

  function escapeLatex(value) {
    return Array.from(String(value == null ? '' : value)).map(function (ch) {
      if (Object.prototype.hasOwnProperty.call(LATEX_ESCAPES, ch)) return LATEX_ESCAPES[ch];
      if (ch === '\u00a0') return '~';
      return ch;
    }).join('');
  }

  function cleanLatexUrl(raw, allowMail) {
    const u = String(raw == null ? '' : raw).trim();
    if (allowMail && /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(u)) return 'mailto:' + u;
    if (/^https?:\/\/[^\s]+$/i.test(u)) return u;
    if (/^www\.[^\s]+$/i.test(u)) return 'https://' + u;
    return '';
  }

  function escapeLatexUrl(url) {
    return Array.from(url).map(function (ch) {
      if (ch === '\\') return '\\textbackslash{}';
      if (ch === '{') return '\\{';
      if (ch === '}') return '\\}';
      if (ch === '%') return '\\%';
      if (ch === '#') return '\\#';
      if (ch === '&') return '\\&';
      return ch;
    }).join('');
  }

  function linkLabel(url) {
    const isMail = /^mailto:/i.test(url);
    const s = isMail ? url.slice(7) : url.replace(/^https?:\/\//i, '').replace(/^www\./i, '');
    return s.replace(/\/$/, '');
  }

  function latexLink(url, label) {
    return '\\href{' + escapeLatexUrl(url) + '}{' + escapeLatex(label) + '}';
  }

  function oneLine(value) {
    return String(value == null ? '' : value).replace(/\s+/g, ' ').trim();
  }

  /**
   * Serialize a tailored model to simple, ATS-friendly single-column LaTeX.
   * Runs of dropped optional items are omitted. No custom macros are used so
   * both a local TeX engine and the built-in subset renderer can compile it.
   */
  function resumeToLatex(model, options) {
    const opts = options || {};
    const dropped = droppedSet(opts.dropped);
    const paper = opts.paper === 'a4' ? 'a4' : 'letter';
    const paperOpt = paper === 'a4' ? 'a4paper' : 'letterpaper';
    const c = model.contact || {};
    const L = [];
    const add = (...lines) => L.push(...lines);

    add('\\documentclass[10pt,' + paperOpt + ']{article}');
    add('\\usepackage[' + paperOpt + ',margin=0.55in]{geometry}');
    add('\\usepackage[T1]{fontenc}');
    add('\\usepackage[utf8]{inputenc}');
    add('\\usepackage{lmodern}');
    add('\\usepackage{enumitem}');
    add('\\usepackage{titlesec}');
    add('\\usepackage[hidelinks]{hyperref}');
    add('\\setlength{\\parindent}{0pt}');
    add('\\setlength{\\parskip}{0pt}');
    add('\\pagestyle{empty}');
    add('\\titleformat{\\section}{\\large\\bfseries}{}{0pt}{}[\\vspace{-6pt}\\rule{\\textwidth}{0.6pt}]');
    add('\\titlespacing*{\\section}{0pt}{10pt}{4pt}');
    add('\\setlist[itemize]{leftmargin=1.1em,itemsep=0pt,topsep=2pt,parsep=0pt,partopsep=0pt}');
    add('\\begin{document}');
    add('');

    // Header
    const name = oneLine(c.fullName);
    const headline = oneLine(c.headline);
    const contactBits = [];
    const email = oneLine(c.email);
    if (email) {
      const mail = cleanLatexUrl(email, true);
      contactBits.push(mail ? latexLink(mail, email) : escapeLatex(email));
    }
    if (oneLine(c.phone)) contactBits.push(escapeLatex(oneLine(c.phone)));
    if (oneLine(c.location)) contactBits.push(escapeLatex(oneLine(c.location)));
    const seenUrls = new Set();
    for (const [raw, labelOverride] of [[c.linkedin, ''], [c.github, ''], [c.website, '']]) {
      const url = cleanLatexUrl(raw, false);
      if (!url || seenUrls.has(url)) continue;
      seenUrls.add(url);
      contactBits.push(latexLink(url, labelOverride || linkLabel(url)));
    }
    add('\\begin{center}');
    add('{\\Huge \\textbf{' + escapeLatex(name) + '}}\\\\[3pt]');
    if (headline) add('{\\large ' + escapeLatex(headline) + '}\\\\[2pt]');
    if (contactBits.length) add('{\\small ' + contactBits.join(' \\textbar{} ') + '}');
    add('\\end{center}');

    // Summary
    let summary = oneLine(model.summaryBase);
    if (model.summaryAddon && !dropped.has('summaryAddon')) summary = oneLine(summary + ' ' + model.summaryAddon);
    if (summary) {
      add('\\section*{SUMMARY}');
      add(escapeLatex(summary));
    }

    // Skills
    const skillGroups = (model.skills || []).map(function (g) {
      return { category: oneLine(g.category), items: (g.items || []).map(function (it) { return oneLine(it.text); }).filter(Boolean) };
    }).filter(function (g) { return g.items.length > 0; });
    if (skillGroups.length) {
      add('\\section*{SKILLS}');
      for (const g of skillGroups) {
        add('\\textbf{' + escapeLatex(g.category) + ':} ' + g.items.map(escapeLatex).join(', ') + ' \\\\');
      }
    }

    // Experience
    const roles = (model.experience || []).filter((_, index) => !dropped.has('role' + index)).map(function (e) {
      return {
        title: oneLine(e.title), company: oneLine(e.company), location: oneLine(e.location), start: oneLine(e.start), end: oneLine(e.end),
        bullets: (e.bullets || []).filter(function (b) { return !dropped.has(b.id); }).map(function (b) { return oneLine(b.text); }).filter(Boolean)
      };
    }).filter(function (e) { return e.title || e.company || e.bullets.length; });
    if (roles.length) {
      add('\\section*{EXPERIENCE}');
      for (const e of roles) {
        const dates = [e.start, e.end].filter(Boolean).join(' -- ');
        let header = '';
        if (e.title && dates) header = '\\textbf{' + escapeLatex(e.title) + '} \\hfill ' + escapeLatex(dates);
        else if (e.title) header = '\\textbf{' + escapeLatex(e.title) + '}';
        else if (dates) header = '\\hfill ' + escapeLatex(dates);
        if (header) add(header + ' \\\\');
        const org = [];
        if (e.company) org.push('\\textit{' + escapeLatex(e.company) + '}');
        if (e.location) org.push(escapeLatex(e.location));
        if (org.length) add(org.join(' -- '));
        if (e.bullets.length) {
          add('\\begin{itemize}');
          for (const b of e.bullets) add('\\item ' + escapeLatex(b));
          add('\\end{itemize}');
        }
        add('\\vspace{3pt}');
      }
    }

    // Projects
    const projects = (model.projects || []).filter(function (p) { return !dropped.has(p.id); }).map(function (p) {
      return { name: oneLine(p.name), link: cleanLatexUrl(p.link, false), desc: oneLine(p.description) };
    }).filter(function (p) { return p.name || p.desc || p.link; });
    if (projects.length) {
      add('\\section*{PROJECTS}');
      for (const p of projects) {
        const title = p.name ? '\\textbf{' + escapeLatex(p.name) + '}' : '';
        const link = p.link ? latexLink(p.link, linkLabel(p.link)) : '';
        if (title && link) add(title + ' \\hfill ' + link + ' \\\\');
        else if (title) add(title + ' \\\\');
        else if (link) add(link + ' \\\\');
        if (p.desc) add(escapeLatex(p.desc));
        add('\\vspace{2pt}');
      }
    }

    // Education
    const education = (model.education || []).map(function (ed) {
      return { degree: oneLine(ed.degree), institution: oneLine(ed.institution), location: oneLine(ed.location), dates: oneLine(ed.dates), details: oneLine(ed.details) };
    }).filter(function (ed) { return ed.degree || ed.institution || ed.details; });
    if (education.length) {
      add('\\section*{EDUCATION}');
      for (const ed of education) {
        const left = ed.degree || ed.institution;
        const right = ed.dates;
        if (left && right) add('\\textbf{' + escapeLatex(left) + '} \\hfill ' + escapeLatex(right) + ' \\\\');
        else if (left) add('\\textbf{' + escapeLatex(left) + '} \\\\');
        else if (right) add('\\hfill ' + escapeLatex(right) + ' \\\\');
        const inst = [];
        if (ed.institution && ed.institution !== left) inst.push('\\textit{' + escapeLatex(ed.institution) + '}');
        if (ed.location) inst.push(escapeLatex(ed.location));
        if (inst.length) add(inst.join(' -- '));
        if (ed.details) add(escapeLatex(ed.details));
        add('\\vspace{2pt}');
      }
    }

    // Certifications
    const certs = (model.certifications || []).filter(function (c2) { return !dropped.has(c2.id); }).map(function (c2) {
      return { name: oneLine(c2.name), issuer: oneLine(c2.issuer), year: oneLine(c2.year) };
    }).filter(function (c2) { return c2.name; });
    if (certs.length) {
      add('\\section*{CERTIFICATIONS}');
      for (const cert of certs) {
        let line = '\\textbf{' + escapeLatex(cert.name) + '}';
        if (cert.issuer) line += ' -- ' + escapeLatex(cert.issuer);
        if (cert.year) line += ' \\hfill ' + escapeLatex(cert.year);
        add(line + ' \\\\');
      }
    }

    if (model.additional && !dropped.has('additional')) {
      add('\\section*{ADDITIONAL INFORMATION}');
      for (const line of model.additional.split('\n').filter(Boolean)) add(escapeLatex(oneLine(line)) + ' \\\\');
    }
    add('\\end{document}');
    add('');
    return L.join('\n');
  }

  /* ----------------------------- Autofill pack --------------------------- */

  function cleanString(v, max) { return String(v == null ? '' : v).replace(/\s+/g, ' ').trim().slice(0, max || 200); }

  /**
   * Facts-only payload used by the browser extension on explicit user action.
   * Sensitive categories (passwords, government IDs, demographics, salary
   * history) are intentionally never included. The local PDF is never included:
   * browsers require the user to attach files manually.
   */
  function buildAutofillPack(profile) {
    const p = profile || {};
    const c = p.contact || {};
    const a = p.answers || {};
    const fullName = cleanString(c.fullName, 120);
    const parts = fullName.split(/\s+/).filter(Boolean);
    const firstName = parts.shift() || '';
    const lastName = parts.join(' ');
    const current = Array.isArray(p.experience) && p.experience.length ? p.experience[0] : null;
    return {
      version: 1,
      generatedAt: new Date().toISOString(),
      fullName: fullName,
      firstName: firstName,
      lastName: lastName,
      email: cleanString(c.email, 160),
      phone: cleanString(c.phone, 60),
      location: cleanString(c.location, 160),
      addressLine1: cleanString(a.addressLine1, 160),
      addressLine2: cleanString(a.addressLine2, 160),
      city: cleanString(a.city, 100),
      region: cleanString(a.region, 100),
      postalCode: cleanString(a.postalCode, 30),
      country: cleanString(a.country, 100),
      linkedin: cleanString(c.linkedin, 300),
      github: cleanString(c.github, 300),
      website: cleanString(c.website, 300),
      currentCompany: current ? cleanString(current.company, 160) : '',
      answers: {
        legallyAuthorizedToWork: cleanString(a.legallyAuthorizedToWork, 10),
        requiresSponsorship: cleanString(a.requiresSponsorship, 10),
        willingToRelocate: cleanString(a.willingToRelocate, 10),
        noticePeriod: cleanString(a.noticePeriod, 120),
        desiredSalary: cleanString(a.desiredSalary, 120),
        availableStartDate: cleanString(a.availableStartDate, 60)
      }
    };
  }

  return {
    extractKeywords: requirements,
    matchJob: matchJob,
    buildTailoredResume: buildTailoredResume,
    dropCandidates: dropCandidates,
    resumeToLatex: resumeToLatex,
    buildAutofillPack: buildAutofillPack,
  };
})();

export const buildTailoredResume = __jobPilotMatcher.buildTailoredResume;
export const matchJob = __jobPilotMatcher.matchJob;
export const resumeToLatex = __jobPilotMatcher.resumeToLatex;
export const dropCandidates = __jobPilotMatcher.dropCandidates;
export const buildAutofillPack = __jobPilotMatcher.buildAutofillPack;
export const extractKeywords = __jobPilotMatcher.extractKeywords;
