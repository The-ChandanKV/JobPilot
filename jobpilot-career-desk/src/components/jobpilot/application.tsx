import { useEffect, useState } from "react";
import { ExternalLink, FileText } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { useJobPilot } from "./provider";
import { EmptyState, Notice, PageHeader, SectionTitle } from "./shared";
import { PayBadge } from "./jobs";
import type { CompileOutcome, JobListing } from "@/lib/jobpilot-types";
import { automaticMatch, qualifyingJob, employerDestination, isJobPayReady, payStatus, safeHttpsUrl, verifiedPdf } from "@/lib/jobpilot-policy";
import { compensationNote, experienceNote } from "@/lib/experience";
import { checkHelper, stageApplication } from "@/lib/browser-helper";
import { hasResumeFacts, draftSourceKey } from "@/lib/jobpilot-tailor";
import { downloadBase64Pdf, pdfFileName } from "./resume";

function PayReview({ job }: { job: JobListing }) {
  const { markPayReviewed } = useJobPilot();
  const pay = job.pay;
  if (job.unavailable) return <Notice tone="warn">This role was missing from the latest qualifying listings. Refresh the feeds or import its current employer posting to recheck the pay.</Notice>;
  const blocked = payStatus(job) === "ineligible";
  return <section className="space-y-3 rounded-xl border bg-white p-5 shadow-sm">
    <SectionTitle title="Pay evidence" hint="Strictly above ₹15 LPA" />
    <PayBadge job={job} />
    {compensationNote(job) && <Notice tone="warn">{compensationNote(job)}</Notice>}
    <p>{pay?.summary || "Pay analysis unavailable. Add this job again to check the evidence."}</p>
    {pay && <>
      {pay.evidence.map(item => <p key={item.label + item.detail}><strong>{item.label}</strong> · {item.detail}</p>)}
      {!!(pay.assumptions.length || pay.ambiguities.length) &&
        <details><summary className="cursor-pointer font-medium">Assumptions and uncertainty</summary>
          <ul className="ml-5 list-disc space-y-1 py-2 text-slate-600">
            {[...new Set([...pay.ambiguities, ...pay.assumptions])].map(item => <li key={item}>{item}</li>)}
          </ul>
        </details>}
    </>}
    {blocked ? <Notice tone="danger">Known pay at or below the cutoff blocks preparation and employer links. Review cannot override it.</Notice> :
      pay && !isJobPayReady(job) ? <Notice tone="warn">
        <p>Check the employer’s terms. Choose whether to continue despite the uncertainty. Pay will remain unverified.</p>
        <div className="mt-3 flex flex-wrap gap-2">
          <Button className="h-auto whitespace-normal" onClick={() => markPayReviewed(job.id)}>I reviewed the evidence. Continue with unverified pay</Button>
        </div>
      </Notice> : null}
  </section>;
}

function HelperConnection() {
  const { backendStatus } = useJobPilot();
  const extension = backendStatus?.extension;
  const [version, setVersion] = useState<string | null>(null);
  useEffect(() => {
    let active = true;
    void checkHelper(extension).then(result => { if (active) setVersion(result); });
    return () => { active = false; };
  }, [extension]);
  return <>
    <p className="font-medium" role="status">{version === null ? "Checking browser helper…" :
      version ? "JobPilot helper connected · v" + version : "Browser helper not detected"}</p>
    {version === "" && <div className="space-y-2 text-xs leading-5">
      <p>In Edge, open <code>edge://extensions</code>. Turn on Developer mode and select <strong>Load unpacked</strong>. Choose the <strong>extension</strong> folder inside JobPilot, then refresh this page. In Chrome, use <code>chrome://extensions</code>.</p>
      <Button type="button" variant="outline" size="sm" onClick={() => window.location.reload()}>Refresh and check connection</Button>
    </div>}
  </>;
}

function Destination({ job, proof }: { job: JobListing; proof: CompileOutcome }) {
  const { updateJob, ensureApplication, backendStatus, workspace } = useJobPilot();
  const [helper, setHelper] = useState("");
  const [staged, setStaged] = useState(false);
  const [confirmedFor, setConfirmedFor] = useState<CompileOutcome | null>(null);
  const [link, setLink] = useState("");
  const url = safeHttpsUrl(job.applicationUrl);
  const replacement = safeHttpsUrl(link.trim());
  const destination = employerDestination(job, proof, confirmedFor === proof);
  const filename = pdfFileName(workspace.profile.name, job);

  return <section className="space-y-3 rounded-xl border bg-white p-5 shadow-sm">
    <SectionTitle title="Review and submit yourself" />
    <Button variant="outline" onClick={() => {
      if (verifiedPdf(proof)) downloadBase64Pdf(proof.pdfBase64, filename);
    }}>Download one-page PDF</Button>
    <p>Check the PDF and the employer address. If this is a board listing, use the direct application form URL for autofill.</p>
    {url && <p className="rounded-lg bg-slate-50 p-3 font-mono text-xs">{url}</p>}
    <details open={!url}>
      <summary className="cursor-pointer">Set an employer link</summary>
      <label>Public HTTPS application URL<Input type="url" maxLength={2048} value={link} onChange={e => setLink(e.target.value)} /></label>
      <p className="mt-2 text-xs">Changing the destination clears the current draft and PDF. Check the replacement before sharing.</p>
      <Button className="mt-2" variant="outline" disabled={!replacement} onClick={() => {
        if (replacement) updateJob(job.id, { applicationUrl: replacement });
      }}>Save address</Button>
    </details>
    {url && <label className="flex items-start gap-2">
      <input type="checkbox" className="mt-1" checked={confirmedFor === proof}
        onChange={e => { setConfirmedFor(e.target.checked ? proof : null); setHelper(""); setStaged(false); }} />
      I checked my downloaded PDF, the role and this destination.
    </label>}
    {destination && automaticMatch(job) && <div className="space-y-2 rounded-lg bg-sky-50 p-3">
      <HelperConnection />
      <p>Optional autofill sends your contact details and PDF to the JobPilot browser helper for 15 minutes. It fills supported fields only when you confirm in the popup.</p>
      <Button variant="outline" disabled={staged || helper === "Connecting…"} onClick={async () => {
        setHelper("Connecting…");
        const problem = await stageApplication(backendStatus?.extension, workspace.profile, job, proof, filename);
        setStaged(!problem);
        setHelper(problem || "Open the posting, then click the JobPilot toolbar icon. Check the fields and attachment before pressing Submit yourself.");
      }}>{staged ? "Ready in helper" : "Prepare autofill"}</Button>
      {helper && <p role="status">{helper}</p>}
    </div>}
    {destination ? (
      <Button asChild><a href={destination} target="_blank" rel="noopener noreferrer" referrerPolicy="no-referrer"
        onClick={() => ensureApplication(job.id)}>Open posting <ExternalLink /></a></Button>
    ) : <Button disabled>Open posting <ExternalLink /></Button>}
  </section>;
}

export function ApplicationPage() {
  const { workspace, studio, latestCompile, ensureApplication, setActiveView, prepareJob, compiling, backendState } = useJobPilot();
  const job = workspace.jobs.find(item => item.id === workspace.selectedJobId);
  const auto = job && automaticMatch(job) && hasResumeFacts(workspace.profile) && !!workspace.profile.resumeName;
  useEffect(() => {
    if (auto && job && !studio.generated && !studio.reviewed && !compiling && !latestCompile && backendState === "connected") {
      void prepareJob(job);
    }
  }, [auto, job, studio, compiling, latestCompile, backendState, prepareJob]);
  if (!job) return <EmptyState title="Select a job first" description="Choose one role to review its requirements and posted pay."
    action={<Button onClick={() => setActiveView("jobs")}>Discover jobs</Button>} />;
  const ready = isJobPayReady(job);
  const tracked = workspace.applications.some(item => item.jobId === job.id);
  const prepared = studio.prepared && studio.generated?.sourceKey === draftSourceKey(workspace.profile, job);
  return <div className="[overflow-wrap:anywhere]">
    <PageHeader eyebrow="Application workspace" title={job.title} description={[job.company, job.location, job.sourceLabel].join(" · ")}
      actions={<Button variant="outline" onClick={() => setActiveView("jobs")}>Change role</Button>} />
    <div className="grid items-start gap-5 text-sm leading-relaxed lg:grid-cols-2">
      <div className="min-w-0 space-y-5">
        <PayReview job={job} />
        {job.minimumYears === 0 && <Notice tone="success">{experienceNote(job)}</Notice>}
        {job.checkExperience && <Notice tone="warn">Fresher eligibility is unconfirmed. Review the original posting first. Autofill is off.</Notice>}
        {job.experienceGap && <Notice tone="warn" title={experienceNote(job)}>
          This role asks for more experience. You can prepare a PDF manually for review. Autofill is off.
        </Notice>}
        <section className="rounded-xl border bg-white p-5 shadow-sm">
          <SectionTitle title="Posting" hint="Check facts against the original" />
          <p className="max-h-96 overflow-auto whitespace-pre-wrap">{job.description || job.summary}</p>
          {!!(job.matchedSkills.length || job.missingSkills.length) && <p className="mt-4 text-xs">
            <strong>{job.match}% skill match</strong> · Direct or related evidence · {job.matchedSkills.join(", ") || "None"}
          </p>}
          {!!job.missingSkills.length && <p className="mt-2 text-xs">No matching evidence · {job.missingSkills.join(", ")}</p>}
        </section>
      </div>
      <div className="min-w-0 space-y-5">
        <section className="space-y-3 rounded-xl border bg-white p-5 shadow-sm">
          <SectionTitle title="Prepare your application" />
          <p>{compiling ? "Tailoring your resume and verifying the page count…" :
            !ready ? "Resolve the pay review before preparing this application." :
            verifiedPdf(latestCompile) ? "One page verified · " + (studio.generated ? "Profile-based draft" : "Original LaTeX") :
            latestCompile?.error?.message || latestCompile?.blockedReason ||
            (hasResumeFacts(workspace.profile) ? "Prepare a one-page PDF for this role." : "Upload your resume to prepare a tailored PDF.")}</p>
          {prepared && studio.generated && studio.generated.dropped.length > 0 && <details>
            <summary className="cursor-pointer">{studio.generated.dropped.length} items omitted to fit one page</summary>
            {studio.generated.draft.optionalDrops.filter(item => studio.generated?.dropped.includes(item.id)).map(item => <p key={item.id}>{item.label}</p>)}
          </details>}
          <div className="flex flex-wrap gap-2">
            {!hasResumeFacts(workspace.profile) && <Button onClick={() => setActiveView("profile")}>Upload resume</Button>}
            {qualifyingJob(job) && hasResumeFacts(workspace.profile) && !verifiedPdf(latestCompile) &&
              <Button disabled={compiling} onClick={() => prepareJob(job)}>Prepare one-page PDF</Button>}
            <Button disabled={!ready} onClick={() => { ensureApplication(job.id); setActiveView("resume"); }}><FileText />Resume studio</Button>
            <Button variant="outline" disabled={!ready && !tracked} onClick={() => { ensureApplication(job.id); setActiveView("tracker"); }}>
              {tracked ? "Open tracker" : "Save to tracker"}
            </Button>
          </div>
        </section>
        {ready && (studio.reviewed || prepared) && verifiedPdf(latestCompile) ?
          <Destination key={job.id} job={job} proof={latestCompile} /> :
          <Notice tone="neutral">Only verified one-page PDFs can be shared. You always control the final submission.</Notice>}
      </div>
    </div>
  </div>;
}
