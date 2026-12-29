/*
 * Synthetic demo + test fixture data for JobPilot.
 * Every name, employer, metric, phone number, and link here is fictional.
 * Loaded as a plain browser script (window.JobPilotDemo) and by Node tests
 * (module.exports), so tests and the demo share one source of truth.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) module.exports = factory();
  else root.JobPilotDemo = factory();
})(typeof globalThis !== 'undefined' ? globalThis : this, function () {
  'use strict';

  const profile = {
    _synthetic: 'All names, employers, metrics, contact details and links are fictional demo data.',
    contact: {
      fullName: 'Jordan Avery',
      headline: 'Backend engineer building reliable Python services and data pipelines',
      email: 'jordan.avery@example.test',
      phone: '+1 (555) 010-0042',
      location: 'Portland, OR',
      linkedin: 'https://www.linkedin.com/in/jordan-avery-example',
      github: 'https://github.com/jordan-avery-example',
      website: 'https://example.test/jordan'
    },
    summary: 'Backend engineer with 6+ years of experience building Python services and batch data pipelines. Owns systems from PostgreSQL schema design through containerized deployment and production support.',
    skills: [
      { category: 'Languages', items: ['Python', 'TypeScript', 'SQL'] },
      { category: 'Backend', items: ['FastAPI', 'PostgreSQL', 'Redis', 'REST APIs', 'Docker'] },
      { category: 'Data', items: ['Apache Airflow', 'dbt', 'pandas', 'Data Pipelines'] },
      { category: 'Practices', items: ['Testing', 'CI/CD', 'Git', 'Observability', 'Agile'] }
    ],
    experience: [
      {
        title: 'Senior Backend Engineer',
        company: 'Northwind Analytics (Synthetic)',
        location: 'Portland, OR',
        start: '2022',
        end: 'Present',
        bullets: [
          'Led a team of four engineers to rebuild the billing API in Python and FastAPI, reducing p95 latency from 900 ms to 240 ms.',
          'Designed PostgreSQL schemas and Redis caching for a multi-tenant ledger handling 2.5 million monthly transactions.',
          'Built Apache Airflow data pipelines and dbt models that cut daily reporting delays from six hours to forty minutes.',
          'Introduced pytest suites and CI/CD checks, raising test coverage from 48% to 86% and reducing rollback incidents.',
          'Mentored three engineers and ran weekly code reviews and incident retrospectives.'
        ]
      },
      {
        title: 'Software Engineer',
        company: 'Contoso Cloud Labs (Synthetic)',
        location: 'Seattle, WA',
        start: '2019',
        end: '2022',
        bullets: [
          'Developed internal REST APIs in Python and Flask for order orchestration, serving 120 requests per second.',
          'Automated container builds with Docker and Git, shortening release handoffs from two days to four hours.',
          'Wrote SQL transformations in PostgreSQL and Tableau dashboards for operations teams.',
          'Partnered with product managers to scope features and document rollout plans.'
        ]
      }
    ],
    projects: [
      {
        name: 'OpenLedger (Synthetic)',
        link: 'https://github.com/jordan-avery-example/openledger',
        description: 'Open-source FastAPI and PostgreSQL service that imports CSV statements and produces monthly spending summaries; containerized with Docker and tested with pytest.'
      },
      {
        name: 'PipelineNotes (Synthetic)',
        link: '',
        description: 'Apache Airflow DAG collection that loads public transit feeds into dbt models and publishes data quality reports.'
      },
      {
        name: 'Portfolio Site (Synthetic)',
        link: 'https://example.test/jordan',
        description: 'Static personal site generated from Markdown with a small TypeScript build script.'
      }
    ],
    education: [
      {
        degree: 'B.S. Computer Science',
        institution: 'State Technical University (Synthetic)',
        location: 'Portland, OR',
        dates: '2015 – 2019',
        details: 'Coursework: databases, distributed systems, statistics.'
      }
    ],
    certifications: [
      { name: 'Certified ScrumMaster (Synthetic)', issuer: 'Scrum Alliance (Synthetic)', year: '2021' },
      { name: 'Tableau Desktop Specialist (Synthetic)', issuer: 'Tableau (Synthetic)', year: '2020' }
    ],
    answers: {
      legallyAuthorizedToWork: 'Yes',
      requiresSponsorship: 'No',
      willingToRelocate: 'Yes',
      noticePeriod: '4 weeks',
      desiredSalary: 'USD 125,000',
      availableStartDate: '2026-02-02',
      addressLine1: '',
      addressLine2: '',
      city: 'Portland',
      region: 'OR',
      postalCode: '97205',
      country: 'United States'
    },
    sourceLatex: ''
  };

  const job = {
    _synthetic: 'Fictional sample job for tests and the in-app demo.',
    id: 'sample-synthetic-python-platform',
    title: 'Senior Python Platform Engineer',
    company: 'Acme Data Works (Synthetic)',
    location: 'Remote (US)',
    remote: true,
    employmentType: 'Full-time',
    salary: '',
    url: 'https://example.test/jobs/senior-python-platform-engineer',
    applicationUrl: 'https://example.test/jobs/senior-python-platform-engineer',
    source: 'sample',
    sourceLabel: 'Synthetic sample',
    publishedAt: '2026-01-15',
    tags: ['Python', 'FastAPI', 'PostgreSQL', 'Docker', 'Apache Airflow', 'dbt'],
    description: 'About the role\nAcme Data Works is hiring a Senior Python Platform Engineer to build and operate the backend services behind our analytics platform. You will work with product and data teammates to deliver reliable APIs, improve data pipelines, and keep production systems observable.\n\nWhat you will do\n- Design and ship Python services with FastAPI and PostgreSQL.\n- Build and maintain REST APIs used by internal and external products.\n- Develop batch data pipelines with Apache Airflow and dbt, and improve testing and CI/CD practices.\n- Containerize services with Docker and use Redis for caching where it helps.\n- Write SQL, partner with analysts on Tableau reporting, and contribute to Agile planning and code review.\n- Support production services and help the team improve observability.\n\nWhat we are looking for\n- Strong Python and SQL skills with production experience in FastAPI or Flask.\n- Experience with PostgreSQL, Docker, REST APIs, Apache Airflow, dbt, Redis, Git, and automated testing.\n- Familiarity with Kubernetes, Terraform, AWS, Kafka, and GraphQL is a plus.\n- Clear written communication and comfort working with distributed teams.'
  };

  // A sample LaTeX resume for the synthetic demo so “Extract facts from LaTeX”
  // and previews can be tried without any real personal data. Built lazily by
  // the caller when the matcher is available (browser script order handles it).
  let sampleLatex = '';
  try {
    if (root && root.JobPilotMatcher && typeof root.JobPilotMatcher.buildTailoredResume === 'function') {
      const model = root.JobPilotMatcher.buildTailoredResume(profile, {});
      sampleLatex = root.JobPilotMatcher.resumeToLatex(model, { paper: 'letter' });
    }
  } catch (_) { sampleLatex = ''; }

  return { profile: profile, job: job, sampleLatex: sampleLatex };
});
