import type { MatcherJob, MatcherKeyword, MatcherProfile } from "./vendor/jobpilot-matcher.js";

// These labels are only used for scoring. They never become new resume facts.
const LEXICON: [string, string[]][] = [
  ["Python", ["python"]], ["TypeScript", ["typescript", "type script"]], ["JavaScript", ["javascript", "java script"]],
  ["SQL", ["sql"]], ["PostgreSQL", ["postgresql", "postgres"]], ["MySQL", ["mysql"]], ["MongoDB", ["mongodb", "mongo db"]],
  ["Redis", ["redis"]], ["Docker", ["docker"]], ["Kubernetes", ["kubernetes", "k8s"]], ["Terraform", ["terraform"]],
  ["AWS", ["aws", "amazon web services"]], ["Azure", ["azure", "microsoft azure"]], ["Google Cloud", ["gcp", "google cloud platform", "google cloud"]],
  ["Git", ["git"]], ["GitHub Actions", ["github actions"]], ["CI/CD", ["ci cd", "continuous integration", "continuous delivery"]],
  ["Linux", ["linux"]], ["REST APIs", ["rest api", "rest apis", "restful api", "restful apis", "restful"]], ["GraphQL", ["graphql"]],
  ["Microservices", ["microservices", "microservice"]], ["FastAPI", ["fastapi", "fast api"]], ["Django", ["django"]], ["Flask", ["flask"]],
  ["Node.js", ["nodejs"]], ["React", ["react", "reactjs", "react js"]], ["Next.js", ["nextjs"]], ["Vue.js", ["vuejs", "vue"]], ["Angular", ["angular"]],
  ["Java", ["java"]], ["Go", ["golang", "go lang", "go programming", "go developer", "go engineer"]], ["C++", ["cplusplus"]], ["C#", ["csharp"]], [".NET", ["dotnet", "asp net"]],
  ["Ruby", ["ruby"]], ["Ruby on Rails", ["ruby on rails", "rails"]], ["PHP", ["php"]], ["Laravel", ["laravel"]], ["Rust", ["rust"]],
  ["Kotlin", ["kotlin"]], ["Swift", ["swift"]], ["Spring Boot", ["spring boot", "springboot"]], ["Kafka", ["kafka", "apache kafka"]],
  ["RabbitMQ", ["rabbitmq", "rabbit mq"]], ["Apache Spark", ["apache spark", "pyspark"]], ["Apache Airflow", ["apache airflow", "airflow"]],
  ["dbt", ["dbt"]], ["Snowflake", ["snowflake"]], ["Databricks", ["databricks"]], ["BigQuery", ["bigquery", "big query"]],
  ["ETL", ["etl", "elt"]], ["Data Pipelines", ["data pipelines", "data pipeline"]], ["pandas", ["pandas"]], ["NumPy", ["numpy"]],
  ["Machine Learning", ["machine learning", "ml"]], ["Deep Learning", ["deep learning"]], ["PyTorch", ["pytorch"]], ["TensorFlow", ["tensorflow"]],
  ["scikit-learn", ["scikit learn", "sklearn"]], ["LLM", ["llm", "llms", "large language model", "large language models"]],
  ["NLP", ["nlp", "natural language processing"]], ["MLOps", ["mlops"]], ["Data Engineering", ["data engineering", "data engineer"]],
  ["Data Analysis", ["data analysis", "data analytics"]], ["Tableau", ["tableau"]], ["Power BI", ["power bi", "powerbi"]],
  ["Excel", ["excel", "microsoft excel"]], ["A/B Testing", ["a b testing", "ab testing", "split testing"]], ["Statistics", ["statistics", "statistical analysis"]],
  ["Product Management", ["product management", "product manager"]], ["Project Management", ["project management", "project manager"]],
  ["Agile", ["agile"]], ["Scrum", ["scrum"]], ["Jira", ["jira"]], ["Stakeholder Management", ["stakeholder management", "stakeholder engagement"]],
  ["Salesforce", ["salesforce"]], ["HubSpot", ["hubspot"]], ["SEO", ["seo", "search engine optimization"]], ["SAP", ["sap"]],
  ["Workday", ["workday"]], ["Figma", ["figma"]], ["UX", ["ux", "user experience"]], ["UI", ["ui", "user interface"]],
  ["Accessibility", ["accessibility", "wcag", "a11y"]], ["SOC 2", ["soc 2", "soc2"]], ["Observability", ["observability"]],
  ["Prometheus", ["prometheus"]], ["Grafana", ["grafana"]], ["Testing", ["testing", "test", "unit tests", "unit testing", "automated tests", "test automation"]],
  ["pytest", ["pytest"]], ["Selenium", ["selenium"]], ["Playwright", ["playwright"]], ["TDD", ["tdd", "test driven development"]],
  ["Serverless", ["serverless", "aws lambda", "lambda functions"]], ["Customer Success", ["customer success"]],
  ["Account Management", ["account management"]], ["Negotiation", ["negotiation"]], ["Forecasting", ["forecasting"]], ["Budgeting", ["budgeting"]],
  ["Financial Modeling", ["financial modeling", "financial modelling"]], ["Recruiting", ["recruiting", "talent acquisition"]],
  ["Onboarding", ["onboarding"]], ["Compliance", ["compliance"]], ["Clinical Research", ["clinical research"]], ["Patient Care", ["patient care"]],
  ["AI", ["ai", "artificial intelligence"]],
  ["AI agents", ["ai agent", "ai agents", "agentic ai", "agentic workflows", "llm agents", "llm agent", "agentic systems"]],
  ["AI-assisted development", ["ai coding tools", "ai assisted development", "ai assisted coding", "ai coding assistants"]],
  ["Automation", ["automation", "automate", "automating", "automated"]],
  ["Frontend", ["frontend", "front end", "full stack", "fullstack"]],
  ["Backend", ["backend", "back end", "full stack", "fullstack"]],
  ["APIs", ["api", "apis", "application programming interfaces", "application programming interface"]],
  ["Integrations", ["integration", "integrations", "integrating", "integrated"]],
  ["Databases", ["database", "databases", "relational databases", "database design"]],
  ["SQLite", ["sqlite"]], ["Express.js", ["express js", "expressjs"]],
  ["Data modeling", ["data modeling", "data modelling", "data models"]],
  ["System design", ["system design", "systems design", "architecture", "architectures"]],
  ["Reliability", ["reliability", "fault tolerant", "fault tolerance", "high availability"]],
  ["Security", ["security", "cybersecurity", "secure coding", "application security"]],
  ["Authentication", ["authentication", "oauth", "oauth2"]],
  ["Debugging", ["debug", "debugged", "debugging", "troubleshooting"]],
  ["Payments", ["payment", "payments", "payment processing"]],
  ["Booking systems", ["booking engine", "booking engines", "booking flows", "booking system", "booking systems"]],
  ["Property management systems", ["property management systems", "property management system"]],
  ["Channel managers", ["channel manager", "channel managers"]],
  ["Technical leadership", ["lead engineers", "lead technology", "technical leadership", "engineering leadership", "led a team", "led the team"]],
  ["Written communication", ["written communication", "communicate clearly in writing", "technical writing"]],
  ["Code review", ["code review", "code reviews", "review code"]],
  ["RAG", ["rag", "retrieval augmented generation"]],
  ["LangChain", ["langchain"]], ["Generative AI", ["genai", "generative ai"]],
  ["Prompt engineering", ["prompt engineering"]], ["Distributed systems", ["distributed systems"]],
  ["Cloud", ["cloud", "cloud computing"]], ["Tailwind CSS", ["tailwind", "tailwind css"]],
  ["HTML", ["html", "html5"]], ["CSS", ["css", "css3"]], ["Jenkins", ["jenkins"]],
];

// One-way supporting evidence. A framework can support a broader requirement,
// but "frontend" cannot establish React experience. Only direct matches get full credit.
const related: Record<string, string[]> = {
  Frontend: ["React", "Next.js", "Vue.js", "Angular", "Tailwind CSS"],
  Backend: ["Node.js", "Express.js", "Flask", "Django", "FastAPI", "Spring Boot"],
  APIs: ["GraphQL", "FastAPI"],
  Databases: ["SQL", "PostgreSQL", "MySQL", "SQLite", "MongoDB", "Redis"],
  AI: ["Machine Learning", "LLM", "Deep Learning", "LangChain"],
  Security: ["Authentication", "OAuth", "authorization", "encryption"],
  Reliability: ["error handling", "retries", "failover", "observability"],
  Testing: ["pytest", "Selenium", "Playwright"],
  Cloud: ["AWS", "Azure", "Google Cloud"],
  Automation: ["agentic workflows", "CI/CD"],
};

export function canonicalize(value = "") {
  return (value ?? "").replace(/^Go$|(?<=\b(?:using|in|with|and|or) )Go\b/g, "golang").toLowerCase()
    .replace(/\bc\+\+/g, " cplusplus ")
    .replace(/\bc#/g, " csharp ").replace(/\.net\b/g, " dotnet ")
    .replace(/\b(node|next|vue|react|express)\.?js\b/g, "$1js")
    .replace(/\bgo(?=\s*[,/|+]|\s+or\s+(?:python|rust|java)\b)/g, "golang")
    .replace(/[^a-z0-9]+/g, " ").trim();
}

const entries = LEXICON.map(([term, variants]) => ({
  term, forms: Array.from(new Set(variants.map(canonicalize))),
}));
const aliases = new Map<string, typeof entries[number]>();
for (const entry of entries) for (const form of entry.forms) aliases.set(form, entry);

export function isSkillPhrase(value: string) {
  return aliases.has(canonicalize(value));
}

interface Requirement extends MatcherKeyword {
  forms: string[];
  related: { label: string; forms: string[] }[];
}

function contains(text: string, forms: string[]) {
  return forms.some(form => text.includes(" " + form + " "));
}

// Feeds often flatten all headings into a single paragraph. Reset the section
// when another heading appears, so requirements after a benefits block survive.
const headings = /\b(what you(?:['’]ll| will) do|responsibilities|your role|what we(?:['’]re| are)? look(?:ing)? for|(?:minimum|required|basic|preferred) qualifications|qualifications|requirements|required skills|must[- ]haves?|nice[- ]to[- ]haves?|preferred skills|bonus points|tech stack|about (?:us|the company)|how (?:we hire|to apply|the role can grow)|what we offer|compensation(?: and benefits)?|perks and benefits|benefits|hiring process|interview process|equal opportunity|where and when you(?:['’]ll| will) work)\b/gi;
const skip = /^(?:about |how |what we offer|compensation|perks|benefits|hiring|interview|equal |where )/i;
const bonus = /^(?:preferred|nice|bonus)/i;
const optional = /\b(?:is a plus|are a plus|nice[- ]to[- ]have|bonus|preferred|optional|good to have|would be a plus)\b/i;

function sections(raw: string) {
  const blocks = raw.split(headings);
  const required: string[] = [];
  const preferred: string[] = [];
  for (let i = 0; i < blocks.length; i += 2) {
    const heading = blocks[i - 1] ?? "";
    if (skip.test(heading)) continue;
    for (const line of (blocks[i] ?? "").split(/[\n;•]|[.!?]\s+/)) {
      if (/\b(?:not required|no .{0,60} (?:required|requirement|necessary)|no experience (?:in|with)|not necessary)\b/i.test(line)) continue;
      const cleaned = line.replace(/\b(?:sales and )?customer success (?:team|to)\b/gi, " ")
        .replace(/\bautomated (?:tests|testing)\b/gi, "testing")
        .replace(/\bcontinuous integration\b/gi, "ci/cd")
        .replace(/\bai coding tools,\s*agents\b/gi, "AI coding tools, AI agents")
        .replace(/\b(?:rest(?:ful)? apis?|graphql apis?)\b/gi, value => /^rest/i.test(value) ? "restful" : "graphql")
        .replace(/\bgoogle cloud(?: platform)?\b/gi, "gcp");
      (bonus.test(heading) || optional.test(line) ? preferred : required).push(cleaned);
    }
  }
  return { required: padded(required.join(" | ")), preferred: padded(preferred.join(" | ")) };
}

function padded(value: string) {
  return " " + canonicalize(value) + " ";
}

export function extractKeywords(job: MatcherJob): Requirement[] {
  const title = padded(job.title ?? "");
  const { required, preferred } = sections(job.description ?? "");
  const found = new Map<string, Requirement>();
  function add(term: string, forms: string[], weight: number, source: string) {
    const key = canonicalize(term);
    if (found.has(key)) return;
    const support = Object.hasOwn(related, term) ? related[term] ?? [] : [];
    found.set(key, {
      term, forms, weight, source, inTitle: contains(title, forms),
      related: support.map(label => {
        const form = canonicalize(label);
        return { label, forms: aliases.get(form)?.forms ?? [form] };
      }),
    });
  }
  for (const { term, forms } of entries) {
    if (contains(title, forms)) add(term, forms, 3, "title");
    else if (contains(required, forms)) add(term, forms, 2, "posting");
    else if (contains(preferred, forms)) add(term, forms, 1, "preferred");
  }
  for (const tag of job.tags ?? []) {
    const form = canonicalize(tag);
    if (!form || form.length > 60 || form === canonicalize(job.company) ||
      /^(?:remote|full time|hybrid|onsite|fresher|bangalore|bengaluru|software engineer|engineering|founding engineer|india)$/.test(form)) continue;
    const entry = aliases.get(form);
    if (entry) add(entry.term, entry.forms, 2, "tag");
    else if (form === "go") add("Go", ["golang"], 2, "tag");
    else add(tag.trim(), [form], 2, "tag");
  }
  return Array.from(found.values()).toSorted((a, b) => b.weight - a.weight || a.term.localeCompare(b.term));
}

function profileEvidence(profile: MatcherProfile) {
  const parts = [profile.contact?.headline, profile.summary, profile.additional,
    ...(profile.skills ?? []).flatMap(group => group.items ?? []),
    ...(profile.experience ?? []).flatMap(role => [role.title, ...role.bullets ?? []]),
    ...(profile.projects ?? []).flatMap(project => [project.name, project.description]),
    ...(profile.education ?? []).flatMap(item => [item.degree, item.details]),
    ...(profile.certifications ?? []).map(item => item.name),
  ];
  // Keep field boundaries so that adjacent unrelated terms cannot form a phrase.
  return parts.filter(Boolean).map(part => padded((part ?? "").replace(/https?:\/\/\S+/g, " "))).join("\n");
}

function credit(kw: Requirement, evidence: string) {
  if (contains(evidence, kw.forms)) return { fraction: 1 };
  const support = kw.related.find(item => contains(evidence, item.forms));
  return support ? { fraction: 0.5, via: support.label } : { fraction: 0 };
}

export function scoreTextWithMatches(text: string, keywords: Requirement[]) {
  const evidence = padded(text);
  const terms: string[] = [];
  let score = 0;
  for (const kw of keywords) {
    const { fraction } = credit(kw, evidence);
    if (fraction) terms.push(kw.term);
    score += kw.weight * fraction;
  }
  return { score, terms };
}

export function analyzeRequirements(keywords: Requirement[], profile: MatcherProfile) {
  const evidence = profileEvidence(profile);
  const matched: MatcherKeyword[] = [];
  const missing: MatcherKeyword[] = [];
  let total = 0;
  let earned = 0;
  for (const kw of keywords) {
    const { term, weight, source, inTitle } = kw;
    const { fraction, via } = credit(kw, evidence);
    total += weight;
    earned += weight * fraction;
    const item = { term, weight, source, inTitle };
    if (fraction) matched.push(via ? { ...item, via } : item);
    else missing.push(item);
  }
  const score = total ? Math.round(100 * earned / total) : 0;
  return {
    score, matched, missing, keywordCount: keywords.length,
    band: !total ? "No identifiable requirements" : score >= 72 ? "Strong overlap" :
      score >= 52 ? "Good overlap" : score >= 32 ? "Partial overlap" : "Low overlap",
    method: "Title skills count for 3 points, core skills for 2 and preferences for 1. Related tools earn half credit. No profile data leaves this device.",
  };
}
