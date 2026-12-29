/*
 * JobPilot deterministic matcher + truthful tailoring.
 *
 * Everything here runs locally (browser or Node tests). No model, no network,
 * no hidden facts. Tailoring only reorders, selects, and reformats facts that
 * already exist in the user's structured profile. It never adds a skill,
 * employer, date, metric, or claim from a job description.
 */
const __jobPilotMatcher = (() => {
  'use strict';

  const STOPWORDS = new Set(('a about above across after again against all also am an and any are as at be because been before being below between both but by can could did do does doing down during each either else etc every few for from further had has have having he her here hers herself him himself his how however i if in into is it its itself just me might more most must my myself no nor not now of off on once only or other ought our ours ourselves out over own plus preferred required requirements responsibilities same she should so some such than that the their theirs them themselves then there these they this those through to too under until up very was we were what when where which while who whom why will with within without would you your yours yourself yourselves able ability across including include includes strong excellent good great new role roles position team teams work working works experience experienced years year candidate candidates company companies job jobs opportunity benefits salary apply application looking join help build building develop developing design designing support supporting manage managing using used tools technologies technology solutions solution product products customer customers business skills knowledge understanding related field degree equivalent nice have has had will can may must our your you we they this that with from into than more most other others via per day days time full part remote hybrid onsite level senior junior lead principal staff associate manager director years' +
    ' Overview Responsibilities Qualifications Requirements Benefits About Us Equal Opportunity Employer offer offers offers compensation pay range base bonus equity insurance health dental vision paid leave please submit resume today join us make impact mission culture values people world class high performing fast paced improve collaborate deliver maintain partner ensure drive contribute').split(/\s+/));

  const SENIORITY = new Set(['senior', 'junior', 'lead', 'principal', 'staff', 'associate', 'mid', 'remote', 'hybrid', 'onsite', 'fulltime', 'parttime', 'full', 'part', 'time']);

  // Curated, transparent keyword lexicon. These are matching labels only.
  // Tailoring never inserts a label unless it already exists in the profile.
  const LEXICON = [
    ['Python', ['python']], ['TypeScript', ['typescript', 'type script']], ['JavaScript', ['javascript', 'java script']],
    ['SQL', ['sql']], ['PostgreSQL', ['postgresql', 'postgres']], ['MySQL', ['mysql']], ['MongoDB', ['mongodb', 'mongo db']],
    ['Redis', ['redis']], ['Docker', ['docker']], ['Kubernetes', ['kubernetes', 'k8s']], ['Terraform', ['terraform']],
    ['AWS', ['aws', 'amazon web services']], ['Azure', ['azure', 'microsoft azure']], ['Google Cloud', ['gcp', 'google cloud platform', 'google cloud']],
    ['Git', ['git']], ['GitHub Actions', ['github actions']], ['CI/CD', ['ci cd', 'continuous integration', 'continuous delivery']],
    ['Linux', ['linux']], ['REST APIs', ['rest api', 'rest apis', 'restful api', 'restful apis']], ['GraphQL', ['graphql']],
    ['Microservices', ['microservices', 'microservice']], ['FastAPI', ['fastapi', 'fast api']], ['Django', ['django']], ['Flask', ['flask']],
    ['Node.js', ['nodejs']], ['React', ['react']], ['Next.js', ['nextjs']], ['Vue.js', ['vuejs', 'vue']], ['Angular', ['angular']],
    ['Java', ['java']], ['Go', ['golang', 'go lang', 'go']], ['C++', ['cplusplus']], ['C#', ['csharp']], ['.NET', ['dotnet', 'asp net']],
    ['Ruby', ['ruby']], ['Ruby on Rails', ['ruby on rails', 'rails']], ['PHP', ['php']], ['Laravel', ['laravel']], ['Rust', ['rust']],
    ['Kotlin', ['kotlin']], ['Swift', ['swift']], ['Spring Boot', ['spring boot', 'springboot']], ['Kafka', ['kafka', 'apache kafka']],
    ['RabbitMQ', ['rabbitmq', 'rabbit mq']], ['Apache Spark', ['apache spark', 'pyspark']], ['Apache Airflow', ['apache airflow', 'airflow']],
    ['dbt', ['dbt']], ['Snowflake', ['snowflake']], ['Databricks', ['databricks']], ['BigQuery', ['bigquery', 'big query']],
    ['ETL', ['etl', 'elt']], ['Data Pipelines', ['data pipelines', 'data pipeline']], ['pandas', ['pandas']], ['NumPy', ['numpy']],
    ['Machine Learning', ['machine learning']], ['Deep Learning', ['deep learning']], ['PyTorch', ['pytorch']], ['TensorFlow', ['tensorflow']],
    ['scikit-learn', ['scikit learn', 'sklearn']], ['LLM', ['llm', 'llms', 'large language model', 'large language models']],
    ['NLP', ['nlp', 'natural language processing']], ['MLOps', ['mlops']], ['Data Engineering', ['data engineering', 'data engineer']],
    ['Data Analysis', ['data analysis', 'data analytics']], ['Tableau', ['tableau']], ['Power BI', ['power bi', 'powerbi']],
    ['Excel', ['excel', 'microsoft excel']], ['A/B Testing', ['a b testing', 'ab testing', 'split testing']], ['Statistics', ['statistics', 'statistical analysis']],
    ['Product Management', ['product management', 'product manager']], ['Project Management', ['project management', 'project manager']],
    ['Agile', ['agile']], ['Scrum', ['scrum']], ['Jira', ['jira']], ['Stakeholder Management', ['stakeholder management', 'stakeholder engagement']],
    ['Salesforce', ['salesforce']], ['HubSpot', ['hubspot']], ['SEO', ['seo', 'search engine optimization']], ['SAP', ['sap']],
    ['Workday', ['workday']], ['Figma', ['figma']], ['UX', ['ux', 'user experience']], ['UI', ['ui', 'user interface']],
    ['Accessibility', ['accessibility', 'wcag', 'a11y']], ['SOC 2', ['soc 2', 'soc2']], ['Observability', ['observability']],
    ['Prometheus', ['prometheus']], ['Grafana', ['grafana']], ['Testing', ['testing', 'unit tests', 'unit testing', 'automated tests', 'test automation']],
    ['pytest', ['pytest']], ['Selenium', ['selenium']], ['Playwright', ['playwright']], ['TDD', ['tdd', 'test driven development']],
    ['Serverless', ['serverless', 'aws lambda', 'lambda functions']], ['Customer Success', ['customer success']],
    ['Account Management', ['account management']], ['Negotiation', ['negotiation']], ['Forecasting', ['forecasting']], ['Budgeting', ['budgeting']],
    ['Financial Modeling', ['financial modeling', 'financial modelling']], ['Recruiting', ['recruiting', 'talent acquisition']],
    ['Onboarding', ['onboarding']], ['Compliance', ['compliance']], ['Clinical Research', ['clinical research']], ['Patient Care', ['patient care']]
  ];

  function canonicalize(value) {
    let s = String(value == null ? '' : value).toLowerCase();
    s = s.replace(/\bc\+\+/g, ' cplusplus ')
      .replace(/\bc#/g, ' csharp ')
      .replace(/\.net\b/g, ' dotnet ')
      .replace(/\bnode\.?js\b/g, ' nodejs ')
      .replace(/\bnext\.?js\b/g, ' nextjs ')
      .replace(/\breact\.?js\b/g, ' reactjs ')
      .replace(/\bvue\.?js\b/g, ' vuejs ')
      .replace(/\bci\s*\/\s*cd\b/g, ' ci cd ')
      .replace(/\ba\s*\/\s*b\b/g, ' a b ');
    s = s.replace(/[^a-z0-9]+/g, ' ').trim();
    return s;
  }

  const CANON_LEXICON = LEXICON.map(function (pair) {
    const label = pair[0];
    const forms = Array.from(new Set(pair[1].map(canonicalize).filter(Boolean)));
    return { label: label, forms: forms, labelCanon: canonicalize(label) };
  }).filter(function (entry) { return entry.forms.length > 0; });

  function countForm(haystackPadded, form) {
    const needle = ' ' + form + ' ';
    let count = 0;
    let pos = 0;
    while (true) {
      const at = haystackPadded.indexOf(needle, pos);
      if (at === -1) break;
      count++;
      pos = at + needle.length - 1;
    }
    return count;
  }

  function keywordInCanon(kw, canon) {
    const hay = ' ' + canon + ' ';
    const forms = kw.forms || [canonicalize(kw.term)];
    for (const f of forms) if (hay.indexOf(' ' + f + ' ') !== -1) return true;
    return false;
  }

  /* ---------------------------- Profile facts ---------------------------- */

  function splitSkills(skills) {
    return (Array.isArray(skills) ? skills : []).filter(Boolean).map(function (s) {
      return { category: s.category || 'Skills', items: (Array.isArray(s.items) ? s.items : []).filter(Boolean) };
    });
  }

  /** Text that counts as evidence of a fact in the candidate's background. */
  function profileEvidence(profile) {
    const p = profile || {};
    const c = p.contact || {};
    const parts = [c.headline || '', p.summary || ''];
    for (const s of splitSkills(p.skills)) parts.push(s.category + ' ' + s.items.join(', '));
    for (const e of Array.isArray(p.experience) ? p.experience : []) {
      parts.push(e.title || '');
      parts.push(...(Array.isArray(e.bullets) ? e.bullets : []));
    }
    for (const pr of Array.isArray(p.projects) ? p.projects : []) parts.push((pr.name || '') + ' ' + (pr.description || ''));
    for (const ed of Array.isArray(p.education) ? p.education : []) parts.push((ed.degree || '') + ' ' + (ed.institution || '') + ' ' + (ed.details || ''));
    for (const cert of Array.isArray(p.certifications) ? p.certifications : []) parts.push((cert.name || '') + ' ' + (cert.issuer || ''));
    return canonicalize(parts.join('\n'));
  }

  function skillEvidenceCanon(profile) {
    const s = splitSkills(profile && profile.skills).map(function (g) { return g.items.join(' '); }).join(' ');
    return canonicalize(s);
  }

  /* ------------------------------- Keywords ------------------------------ */

  function extractKeywords(job) {
    const j = job || {};
    const title = String(j.title || '');
    const raw = [title, Array.isArray(j.tags) ? j.tags.join(' ') : '', String(j.description || '')].join('\n');
    const canon = canonicalize(raw);
    const hay = ' ' + canon + ' ';
    const titleHay = ' ' + canonicalize(title) + ' ';
    const found = [];
    const coveredTokens = new Set();

    for (const entry of CANON_LEXICON) {
      let bestCount = 0;
      let inTitle = false;
      for (const f of entry.forms) {
        const c = countForm(hay, f);
        if (c > bestCount) bestCount = c;
        if (titleHay.indexOf(' ' + f + ' ') !== -1) inTitle = true;
      }
      if (bestCount > 0) {
        found.push({
          term: entry.label, forms: entry.forms, source: 'lexicon', inTitle: inTitle, count: bestCount,
          weight: Math.round((1 + Math.log(1 + bestCount) + (inTitle ? 1.5 : 0)) * 100) / 100
        });
        for (const f of entry.forms) for (const t of f.split(' ')) coveredTokens.add(t);
      }
    }

    // General fallback for domains not covered by the lexicon (nursing, trades,
    // operations, etc.): frequent meaningful tokens and title words.
    const freq = new Map();
    const titleTokens = new Set();
    for (const t of canonicalize(title).split(' ')) if (t) titleTokens.add(t);
    for (const t of canon.split(' ')) {
      if (!t || t.length < 3 || /^\d+$/.test(t)) continue;
      if (STOPWORDS.has(t) || SENIORITY.has(t) || coveredTokens.has(t)) continue;
      freq.set(t, (freq.get(t) || 0) + 1);
    }
    const extras = [];
    for (const [tok, count] of freq.entries()) {
      const inTitle = titleTokens.has(tok);
      if (count < 2 && !inTitle) continue;
      extras.push({
        term: tok, forms: [tok], source: 'term', inTitle: inTitle, count: count,
        weight: Math.round((1 + Math.log(1 + count) * 0.8 + (inTitle ? 1.0 : 0)) * 100) / 100
      });
    }
    extras.sort(function (a, b) { return b.weight - a.weight || b.count - a.count || a.term.localeCompare(b.term); });
    for (const e of extras.slice(0, 8)) found.push(e);

    found.sort(function (a, b) { return b.weight - a.weight || Number(b.inTitle) - Number(a.inTitle) || a.term.localeCompare(b.term); });
    // De-duplicate by display term (case-insensitive) just in case.
    const seen = new Set();
    return found.filter(function (k) {
      const key = k.term.toLowerCase();
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    }).slice(0, 28);
  }

  function publicKeyword(k) {
    return { term: k.term, weight: k.weight, inTitle: k.inTitle, source: k.source };
  }

  function bandFor(score) {
    if (score >= 72) return 'Strong overlap';
    if (score >= 52) return 'Good overlap';
    if (score >= 32) return 'Partial overlap';
    return 'Low overlap';
  }

  /**
   * Deterministic keyword-overlap score. It is not a prediction of hiring
   * outcomes and does not use an LLM or send anything off-device.
   */
  function matchJob(job, profile) {
    const keywords = extractKeywords(job);
    const evidence = profileEvidence(profile);
    const matched = [];
    const missing = [];
    let total = 0;
    let matchedWeight = 0;
    let titleTotal = 0;
    let titleMatched = 0;
    for (const kw of keywords) {
      const hit = keywordInCanon(kw, evidence);
      total += kw.weight;
      if (kw.inTitle) titleTotal += kw.weight;
      if (hit) {
        matchedWeight += kw.weight;
        if (kw.inTitle) titleMatched += kw.weight;
        matched.push(publicKeyword(kw));
      } else {
        missing.push(publicKeyword(kw));
      }
    }
    const coverage = total > 0 ? matchedWeight / total : 0;
    const titleCoverage = titleTotal > 0 ? titleMatched / titleTotal : 0;
    const score = total > 0 ? Math.round(100 * (0.78 * coverage + 0.22 * titleCoverage)) : 0;
    return {
      score: Math.max(0, Math.min(100, score)),
      band: bandFor(score),
      matched: matched,
      missing: missing,
      keywordCount: keywords.length,
      method: 'Local keyword overlap (78% weighted coverage + 22% job-title overlap). No profile data leaves this device.'
    };
  }

  /* ------------------------- Truthful tailoring model -------------------- */

  function cloneJson(value) { return JSON.parse(JSON.stringify(value == null ? null : value)); }

  function scoreText(text, keywords) {
    const canon = canonicalize(text || '');
    let score = 0;
    for (const kw of keywords) if (keywordInCanon(kw, canon)) score += kw.weight;
    return Math.round(score * 100) / 100;
  }

  function scoreTextWithMatches(text, keywords) {
    const canon = canonicalize(text || '');
    const hits = [];
    let score = 0;
    for (const kw of keywords) if (keywordInCanon(kw, canon)) { score += kw.weight; hits.push(kw.term); }
    return { score: Math.round(score * 100) / 100, terms: hits };
  }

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
    const keywords = extractKeywords(job || {});
    const analysis = matchJob(job || {}, profile || {});
    const c = p.contact || {};
    const skillsCanon = skillEvidenceCanon(profile);

    const selectedSkills = [];
    for (const kw of keywords) {
      if (keywordInCanon(kw, skillsCanon) && kw.source === 'lexicon') selectedSkills.push(kw);
    }
    const skillsRawHay = ' ' + canonicalize(splitSkills(p.skills).map(function (g) { return g.items.join(' '); }).join(' ')) + ' ';
    function firstSkillPosition(kw) {
      let best = Infinity;
      for (const f of kw.forms) {
        const at = skillsRawHay.indexOf(' ' + f + ' ');
        if (at !== -1 && at < best) best = at;
      }
      return best;
    }
    selectedSkills.sort(function (a, b) {
      return b.weight - a.weight || firstSkillPosition(a) - firstSkillPosition(b) || a.term.localeCompare(b.term);
    });
    const titleMatched = [];
    for (const m of analysis.matched) {
      const kw = keywords.find(function (k) { return k.term === m.term; });
      if (kw && (selectedSkills.indexOf(kw) === -1) && skillsCanon.indexOf(' ' + canonicalize(kw.term) + ' ') !== -1) titleMatched.push(kw);
    }
    const addonTerms = selectedSkills.concat(titleMatched)
      .map(function (k) { return k.term; })
      .filter(function (v, i, a) { return a.indexOf(v) === i; })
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
    canonicalize: canonicalize,
    extractKeywords: extractKeywords,
    matchJob: matchJob,
    buildTailoredResume: buildTailoredResume,
    dropCandidates: dropCandidates,
    resumeToLatex: resumeToLatex,
    buildAutofillPack: buildAutofillPack,
    profileEvidence: profileEvidence,
    bandFor: bandFor,
    _lexicon: CANON_LEXICON
  };
})();

export const buildTailoredResume = __jobPilotMatcher.buildTailoredResume;
export const matchJob = __jobPilotMatcher.matchJob;
export const resumeToLatex = __jobPilotMatcher.resumeToLatex;
export const dropCandidates = __jobPilotMatcher.dropCandidates;
export const buildAutofillPack = __jobPilotMatcher.buildAutofillPack;
export const extractKeywords = __jobPilotMatcher.extractKeywords;
