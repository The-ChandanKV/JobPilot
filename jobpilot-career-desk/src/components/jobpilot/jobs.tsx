import { useState, type FormEvent } from "react";
import { ArrowRight, Plus, RefreshCw } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { useJobPilot } from "./provider";
import { PortalConnection } from "./portals";
import { EmptyState, Notice, PageHeader, Pill, SectionTitle } from "./shared";
import { automaticMatch, qualifyingJob, isBangaloreJob, payLabel, payStatus, safeHttpsUrl } from "@/lib/jobpilot-policy";
import { compensationNote, experienceNote } from "@/lib/experience";
import type { JobListing } from "@/lib/jobpilot-types";


function field(data: FormData, name: string) {
  const value = data.get(name);
  return typeof value === "string" ? value.trim() : "";
}

export function PayBadge({ job }: { job: JobListing }) {
  const status = payStatus(job);
  return <Pill tone={status === "eligible" ? "success" : status === "ineligible" ? "danger" : "warn"}>{payLabel(job)}</Pill>;
}

function Matches() {
  const { discover, searchState, searchMessage, searchMeta } = useJobPilot();
  const busy = searchState === "searching";
  const count = searchMeta?.sources.reduce((total, source) => total + source.count, 0) ?? 0;
  return <div className="space-y-3">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <p className="max-w-xl text-slate-600">Fresher openings appear first. Jobs with unclear experience requirements are listed separately.</p>
      <Button variant="outline" onClick={() => discover()} disabled={busy}><RefreshCw className={busy ? "animate-spin" : ""} /> Refresh listings</Button>
    </div>
    <PortalConnection />
    {searchMessage && <Notice tone={searchState === "error" ? "danger" : "info"}>{searchMessage}</Notice>}
    {searchMeta && <details className="text-xs text-slate-600">
      <summary className="cursor-pointer">{count} listings checked · {searchMeta.sources.filter(source => source.ok).length} of {searchMeta.sources.length} feeds available</summary>
      <div className="mt-2 flex flex-wrap gap-3">{searchMeta.sources.map(source =>
          <span key={source.id}>{source.label} · {source.ok ? source.count : "Unavailable"}{source.partial ? " (partial)" : ""}</span>)}</div>
    </details>}
  </div>;
}

function ManualForm() {
  const { manualJob, setActiveView } = useJobPilot();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (busy) return;
    const data = new FormData(event.currentTarget);
    const url = field(data, "url");
    if (url && !safeHttpsUrl(url)) {
      setError("Use a public HTTPS posting link without credentials or a custom port.");
      return;
    }
    setBusy(true);
    const problem = await manualJob({
      title: field(data, "title"), company: field(data, "company"), description: field(data, "description"),
      salary: field(data, "salary"), skills: field(data, "skills"), location: field(data, "location"), url,
    });
    setBusy(false);
    if (problem) setError(problem);
    else setActiveView("application");
  }

  return <form autoComplete="off" spellCheck={false} onSubmit={submit} className="space-y-4">
    <p className="text-sm text-slate-600">Paste the posting. The local server checks the text without visiting the link.</p>
    <div className="grid gap-3 sm:grid-cols-2">
      <label>Job title<Input required name="title" maxLength={180} /></label>
      <label>Company<Input required name="company" maxLength={140} /></label>
      <label>Posted job location<Input required name="location" maxLength={140} placeholder="Bangalore or Bengaluru" /></label>
      <label>Posted pay<Input name="salary" maxLength={120} placeholder="Exact wording and period, or leave blank" /></label>
      <label>Employer URL<Input type="url" name="url" maxLength={2048} placeholder="https://…" /></label>
      <label>Required skills<Input name="skills" maxLength={1000} placeholder="Comma separated" /></label>
    </div>
    <label className="block">Job description<Textarea name="description" rows={6} maxLength={30000} required /></label>
    {error && <Notice tone="danger">{error}</Notice>}
    <Button disabled={busy}><Plus />Add and review job</Button>
  </form>;
}

export function JobsPage() {
  const { workspace, selectJob, setActiveView, extractJob, extracting, extractMessage } = useJobPilot();
  const [mode, setMode] = useState("Matches");
  const [url, setUrl] = useState("");
  const submitted = new Set(workspace.applications.filter(item => item.stage !== "saved").map(item => item.jobId));
  const higher = workspace.jobs.filter(job => job.experienceGap && qualifyingJob(job) && !submitted.has(job.id));
  const uncertain = workspace.jobs.filter(job => job.checkExperience && qualifyingJob(job) && !submitted.has(job.id));
  const check = mode === "Check experience";
  const review = mode === "More experience";
  const jobs = check ? uncertain : review ? higher : workspace.jobs.filter(job => mode === "Matches" ? automaticMatch(job) && !submitted.has(job.id)
    : job.id.startsWith("local-role-") && isBangaloreJob(job));
  const freshers = mode === "Matches" && jobs.length > 0 && jobs.every(job => job.minimumYears === 0);
  const selectedUrl = safeHttpsUrl(url.trim());

  return <>
    <PageHeader eyebrow="Discover jobs" title="Bangalore technical jobs above ₹15 LPA" description="Only roles based in Bangalore (Bengaluru) qualify. Remote, multi-city and unspecified locations are excluded. Open a match to prepare a one-page resume. You submit on the employer site." />
    <section className="mb-6 space-y-4 rounded-xl border bg-white p-5 text-sm shadow-sm">
      <div className="flex flex-wrap gap-2">
        {["Matches", ...(uncertain.length || check ? ["Check experience"] : []), ...(higher.length || review ? ["More experience"] : []), "Manual entry", "Import URL"].map(label =>
          <Button key={label} variant={mode === label ? "default" : "outline"} aria-pressed={mode === label} onClick={() => setMode(label)}>
            {label}{label === "More experience" && " (" + higher.length + ")"}{label === "Check experience" && " (" + uncertain.length + ")"}
          </Button>)}
      </div>
      <div hidden={mode !== "Matches"}><Matches /></div>
      {check && <Notice tone="info">These postings meet the pay and city filters. Check whether the employer accepts freshers before preparing a resume.</Notice>}
      {review && <Notice tone="warn">These roles ask for more experience than your resume shows. Review the requirements before preparing a PDF.</Notice>}
      <div hidden={mode !== "Manual entry"}><ManualForm /></div>
      <div hidden={mode !== "Import URL"} className="space-y-3">
        <label>Public posting URL<Input type="url" value={url} maxLength={2048} onChange={e => setUrl(e.target.value)} placeholder="https://…" /></label>
        <p>Import requests the public page and its redirects without cookies or profile data. Never paste a private or signed URL.</p>
        <Button disabled={extracting || !selectedUrl} onClick={() => { if (selectedUrl) void extractJob(selectedUrl); }}>Fetch public posting</Button>
        {extractMessage && <p role="status">{extractMessage}</p>}
      </div>
    </section>
    <div className="mb-2 flex flex-wrap justify-between gap-2">
      <SectionTitle title={check ? "Experience needs review" : review ? "Roles requiring more experience" : freshers ? "Open to freshers" : mode === "Matches" ? "Ready to prepare" : "Your added roles"} hint={jobs.length === 1 ? "1 role" : jobs.length + " roles"} />
    </div>
    {!jobs.length && <EmptyState title={mode === "Matches" && higher.length ? "No matches at your experience level yet" : "No matching roles"} description="New matches appear here as listings refresh. You can also import a posting." />}
    <div className="grid gap-4 md:grid-cols-2">
      {jobs.map(job => (
        <article key={job.id} className="flex min-w-0 flex-col gap-3 rounded-xl border bg-white p-5 text-sm shadow-sm [overflow-wrap:anywhere]">
          <div className="flex flex-wrap items-center justify-between gap-2"><PayBadge job={job} />
            <span className="text-xs text-slate-500">{job.sourceLabel}
              {job.publishedAt && Number.isFinite(Date.parse(job.publishedAt)) &&
                " · " + new Date(job.publishedAt).toLocaleDateString("en-IN", { day: "numeric", month: "short", year: "numeric" })}</span>
          </div>
          <div><h2 className="text-lg font-semibold">{job.title}</h2><p>{job.company} · {job.location}</p></div>
          {job.minimumYears === 0 ? <div><Pill tone="success">Open to freshers</Pill></div> :
            job.minimumYears !== undefined && <p className={job.experienceGap ? "text-amber-800" : "text-slate-600"}>{experienceNote(job)}</p>}
          <p className="line-clamp-3 flex-1 text-slate-600">{job.summary}</p>
            {workspace.profile.resumeName && <p className="text-xs font-medium text-sky-900">
              {job.matchedSkills.length || job.missingSkills.length ? job.match + "% skill match" : "No identifiable skills in posting"}
            </p>}
          <p className="text-xs">{job.dailyListing && job.pay?.converted
            ? "Advertised pay · ₹" + job.pay.converted.lowLpa + (job.pay.converted.highLpa !== job.pay.converted.lowLpa ? "–" + job.pay.converted.highLpa : "") + " LPA"
            : job.pay?.posted.text || "No posted pay found"}
            {!job.dailyListing && qualifyingJob(job) && job.pay?.converted && <span className="ml-2 text-slate-500">· ₹{job.pay.converted.lowLpa} LPA advertised minimum</span>}
          </p>
          {compensationNote(job) && <p className="text-xs leading-5 text-amber-800">{compensationNote(job)}</p>}
          {job.dailyListing && job.sourceUrl && <a className="font-medium text-sky-800 underline" target="_blank" rel="noopener noreferrer" href={job.sourceUrl}>View original on {job.source}</a>}
          <Button variant="outline" onClick={() => { selectJob(job.id); setActiveView("application"); }}>{mode === "Matches" ? "Prepare application" : "Review role"} <ArrowRight /></Button>
        </article>
      ))}
    </div>
  </>;
}
