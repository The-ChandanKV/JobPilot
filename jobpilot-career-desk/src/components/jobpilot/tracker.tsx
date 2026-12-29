import { useState } from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { APPLICATION_STAGES, isApplicationStage, type ApplicationRecord } from "@/lib/jobpilot-types";
import { isBangaloreJob, isJobPayReady } from "@/lib/jobpilot-policy";
import { formatDate, stageLabel, todayIso } from "@/lib/jobpilot-utils";
import { useJobPilot } from "./provider";
import { EmptyState, PageHeader, Pill } from "./shared";

function RecordEditor({ record }: { record: ApplicationRecord }) {
  const { workspace, updateApplication, markAppliedByUser, selectJob, setActiveView } = useJobPilot();
  const job = workspace.jobs.find(item => item.id === record.jobId);
  const [confirming, setConfirming] = useState(false);
  const submitted = record.stage !== "saved" && record.stage !== "closed";
  const ready = job && isJobPayReady(job);
  return <article className="space-y-4 rounded-xl border bg-white p-5 text-sm shadow-sm">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <div>
        <h2 className="font-semibold">{job?.title ?? "Posting unavailable"} · {job?.company}</h2>
        <p className="mt-1 text-xs text-slate-500">{formatDate(record.stageDate)}</p>
      </div>
      <Pill tone="info">{stageLabel(record.stage)}</Pill>
      {job && (isBangaloreJob(job)
        ? <Button variant="outline" onClick={() => { selectJob(job.id); setActiveView("application"); }}>Review role</Button>
        : <Pill tone="neutral">History only · outside Bangalore filter</Pill>)}
    </div>
    <div className="grid gap-3 sm:grid-cols-2">
      <label>Stage
        <select className="mt-1 block h-9 w-full rounded-md border px-3" value={record.stage}
          onChange={e => {
            const stage = e.target.value;
            if (!isApplicationStage(stage) || stage === "applied") return;
            setConfirming(false);
            updateApplication(record.jobId, { stage, stageDate: todayIso() });
          }}>
          {APPLICATION_STAGES.filter(item => item.value === "saved" || item.value === "closed" ||
            item.value === record.stage || (submitted && item.value !== "applied")).map(item =>
            <option key={item.value} value={item.value}>{item.label}</option>)}
        </select>
      </label>
      <label>Stage date<Input type="date" value={record.stageDate} onChange={e => {
        if (e.target.value) updateApplication(record.jobId, { stageDate: e.target.value });
      }} /></label>
      <label>Notes<Textarea value={record.notes} onChange={e => updateApplication(record.jobId, { notes: e.target.value })} /></label>
      <label>Resume changes<Textarea value={record.resumeChangeNotes} onChange={e => updateApplication(record.jobId, { resumeChangeNotes: e.target.value })} /></label>
    </div>
    {record.stage === "saved" && ready && (confirming ?
      <div className="flex flex-wrap gap-2">
        <Button onClick={() => { markAppliedByUser(record.jobId); setConfirming(false); }}>I submitted on the employer site</Button>
        <Button variant="outline" onClick={() => setConfirming(false)}>Cancel</Button>
      </div> : <Button onClick={() => setConfirming(true)}>Mark applied manually</Button>)}
  </article>;
}

export function TrackerPage() {
  const { workspace, setActiveView } = useJobPilot();
  return <div spellCheck={false}>
    <PageHeader eyebrow="Progress tracker" title="Your applications" description="Changes save in this browser. Opening a posting never marks it applied. Confirm only after you submit it yourself."
      actions={<Button onClick={() => setActiveView("jobs")}>Discover jobs</Button>} />
    {!workspace.applications.length && <EmptyState title="No tracked roles yet" description="Review a posting and choose Save to tracker to start." />}
    <div className="space-y-4">{workspace.applications.map(record => <RecordEditor key={record.id} record={record} />)}</div>
  </div>;
}
