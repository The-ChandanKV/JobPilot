import { ArrowRight, CheckCircle2, CircleAlert, RefreshCw, ShieldCheck, Sparkles } from "lucide-react";

import { ResumeImports } from "./imports";
import { useJobPilot } from "@/components/jobpilot/provider";
import { PageHeader, Pill, SectionTitle, StatCard, type Tone } from "@/components/jobpilot/shared";
import { Button } from "@/components/ui/button";
import { verifiedPdf, automaticMatch, isBangaloreJob } from "@/lib/jobpilot-policy";
import type { ActiveView } from "@/lib/jobpilot-types";
import {
  formatDate,
  payLabel,
  payStatus,
  stageLabel,
} from "@/lib/jobpilot-utils";

interface NextAction {
  title: string;
  detail: string;
  view: ActiveView;
  jobId?: string;
  label: string;
}

function nextActions(
  workspace: ReturnType<typeof useJobPilot>["workspace"],
  backendState: string,
  backendMessage: string,
  resumeVerified: boolean,
): NextAction[] {
  const actions: NextAction[] = [];
  const profile = workspace.profile;
  if (backendState === "unavailable") {
    actions.push({
      title: "Connect the local JobPilot API",
      detail: backendMessage || "Start the local server on port 8765 and reload this page.",
      view: "jobs",
      label: "Check connection",
    });
  }
  if (!profile.name.trim() || !profile.email.trim() || profile.skills.length === 0) {
    actions.push({
      title: "Review your imported profile",
      detail: "Upload a resume or check the details extracted from your last upload.",
      view: "profile",
      label: "Open profile",
    });
  }
  const realJobs = workspace.jobs.filter(automaticMatch);
  if (realJobs.length === 0) {
    actions.push({
      title: "Find technical openings",
      detail: "JobPilot checks Bangalore listings for clear pay above ₹15 LPA.",
      view: "jobs",
      label: "Discover jobs",
    });
  }
  if (!resumeVerified && realJobs.length) {
    actions.push({
      title: "Prepare an application",
      detail: "Open any technical match for a tailored, one-page PDF. Check the details before you submit.",
      view: "jobs",
      label: "View matches",
    });
  }
  const saved = workspace.applications.find(application => application.stage === "saved" &&
    workspace.jobs.some(job => job.id === application.jobId && isBangaloreJob(job)));
  if (saved) {
    const job = workspace.jobs.find((candidate) => candidate.id === saved.jobId);
    actions.push({
      title: `Continue ${job?.title ?? "a saved application"}`,
      detail: "Review your PDF, then submit yourself on the employer site and mark it applied manually.",
      view: "application",
      label: "Open workspace", jobId: saved.jobId,
    });
  }
  return actions.slice(0, 4);
}

function payTone(status: ReturnType<typeof payStatus>): Tone {
  if (status === "eligible") return "success";
  if (status === "ineligible") return "danger";
  if (status === "uncertain") return "warn";
  return "neutral";
}

export function OverviewPage() {
  const {
    workspace,
    setActiveView,
    selectJob,
    backendState,
    backendStatus,
    backendMessage,
    refreshBackendStatus,
    latestCompile,
  } = useJobPilot();

  const applications = workspace.applications;
  const activeStages = new Set(["applied", "screening", "interview", "offer"]);
  const activeCount = applications.filter((application) => activeStages.has(application.stage)).length;
  const interviewCount = applications.filter((application) => application.stage === "interview").length;
  const offerCount = applications.filter((application) => application.stage === "offer").length;
  const realJobs = workspace.jobs.filter(automaticMatch);
  const payReadyCount = realJobs.filter(job => payStatus(job) === "eligible").length;
  const resumeVerified = verifiedPdf(latestCompile);
  const actions = nextActions(workspace, backendState, backendMessage, resumeVerified);
  const parser = backendStatus?.pdf.pageCountParser;
  const jobsById = new Map(workspace.jobs.map((job) => [job.id, job]));

  return (
    <div>
      <PageHeader
        eyebrow="Overview"
        title="Bangalore technical jobs above ₹15 LPA"
        description="Upload your resume once. JobPilot finds matching roles and prepares a one-page PDF for each role you open. You always submit the application yourself."
        actions={
          <Button type="button" onClick={() => setActiveView("jobs")}>
            Discover jobs
            <ArrowRight className="h-4 w-4" aria-hidden="true" />
          </Button>
        }
      />

      <ResumeImports />

      <section aria-label="Application metrics" className="grid gap-3 sm:grid-cols-2 xl:grid-cols-4">
        <StatCard label="Active applications" value={String(activeCount)} hint="Applied or later" tone="info" />
        <StatCard label="Interviews" value={String(interviewCount)} hint="In progress" tone={interviewCount > 0 ? "success" : "neutral"} />
        <StatCard label="Offers" value={String(offerCount)} hint="Manual records" tone={offerCount > 0 ? "success" : "neutral"} />
        <StatCard label="Above ₹15 LPA" value={String(payReadyCount)} hint={`${realJobs.length} roles`} tone={payReadyCount > 0 ? "success" : "neutral"} />
      </section>

      <div className="mt-6 grid gap-6 xl:grid-cols-[1.25fr_1fr]">
        <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <SectionTitle title="Next actions" />
          {actions.length === 0 ? (
            <div className="flex items-start gap-3 rounded-lg bg-emerald-50 p-4 text-sm text-emerald-900">
              <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" aria-hidden="true" />
              <p>Everything on the local checklist looks ready. Review the employer form and submit it yourself when you are prepared.</p>
            </div>
          ) : (
            <ol className="space-y-2.5">
              {actions.map((action, index) => (
                <li key={action.title} className="flex flex-col gap-3 rounded-lg border border-slate-200 p-3 sm:flex-row sm:items-center sm:justify-between">
                  <div className="flex gap-3">
                    <span className="mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full bg-slate-100 text-xs font-semibold text-slate-600">
                      {index + 1}
                    </span>
                    <div>
                      <div className="text-sm font-semibold text-slate-900">{action.title}</div>
                      <p className="mt-0.5 text-xs leading-relaxed text-slate-600">{action.detail}</p>
                    </div>
                  </div>
                  <Button type="button" variant="outline" size="sm" className="shrink-0" onClick={() => { if (action.jobId) selectJob(action.jobId); setActiveView(action.view); }}>
                    {action.label}
                  </Button>
                </li>
              ))}
            </ol>
          )}
        </section>

        <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <SectionTitle title="Local services" />
          <div className="space-y-3 text-sm">
            <div className="flex items-start justify-between gap-3">
              <div>
                <div className="font-medium text-slate-900">Local JobPilot API</div>
                <p className="mt-0.5 text-xs leading-relaxed text-slate-600">
                  {backendState === "connected"
                    ? `${backendStatus?.name ?? "JobPilot"} ${backendStatus?.version ?? ""} at ${backendStatus?.origin ?? "this origin"}. Used same-origin for search, job import, and resume compilation.`
                    : backendMessage || "Checking /api/status…"}
                </p>
              </div>
              <Pill tone={backendState === "connected" ? "success" : backendState === "checking" ? "warn" : "danger"}>
                {backendState === "connected" ? "Connected" : backendState === "checking" ? "Checking" : "Offline"}
              </Pill>
            </div>
            <div className="flex items-start justify-between gap-3 border-t border-slate-100 pt-3">
              <div>
                <div className="font-medium text-slate-900">PDF one-page parser</div>
                <p className="mt-0.5 text-xs leading-relaxed text-slate-600">
                  {parser?.available
                    ? `${parser.name} is available. Downloads unlock only when it parses exactly one page.`
                    : "No parser is available yet. Compiled PDFs stay blocked with no bytes returned until a supported parser is available."}
                </p>
              </div>
              <Pill tone={parser?.available ? "success" : "warn"}>{parser?.available ? "Verified parser" : "Fail closed"}</Pill>
            </div>
            <div className="flex items-start justify-between gap-3 border-t border-slate-100 pt-3">
              <div>
                <div className="font-medium text-slate-900">Browser helper</div>
                <p className="mt-0.5 text-xs leading-relaxed text-slate-600">
                  The optional JobPilot extension fills supported fields and attaches a verified PDF after your approval.
                </p>
              </div>
              <Pill tone="neutral">Optional</Pill>
            </div>
            <div className="border-t border-slate-100 pt-3">
              <Button type="button" variant="outline" size="sm" onClick={() => void refreshBackendStatus()}>
                <RefreshCw className="h-3.5 w-3.5" aria-hidden="true" />
                Recheck connection
              </Button>
            </div>
          </div>
        </section>
      </div>

      <div className="mt-6 grid gap-6 xl:grid-cols-[1.25fr_1fr]">
        <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <SectionTitle title="Roles on your desk" hint={`${realJobs.length} roles`} />
          {realJobs.length === 0 ? (
            <div className="rounded-lg border border-dashed border-slate-300 p-6 text-center text-sm text-slate-600">
              Technical matches will appear here after a feed check.
            </div>
          ) : (
            <ul className="divide-y divide-slate-100">
              {realJobs.slice(0, 5).map((job) => (
                <li key={job.id} className="flex flex-col gap-2 py-3 first:pt-0 last:pb-0 sm:flex-row sm:items-center sm:justify-between">
                  <div className="min-w-0">
                    <div className="flex flex-wrap items-center gap-2">
                      <button
                        type="button"
                        className="truncate text-left text-sm font-semibold text-slate-900 hover:text-sky-800 hover:underline"
                        onClick={() => {
                          selectJob(job.id);
                          setActiveView("application");
                        }}
                      >
                        {job.title}
                      </button>
                      {job.isSample ? <Pill tone="neutral">Sample</Pill> : null}
                    </div>
                    <div className="mt-0.5 text-xs text-slate-600">
                      {job.company} · {job.location} · {job.workMode}
                    </div>
                  </div>
                  <div className="flex shrink-0 flex-wrap items-center gap-2">
                    <Pill tone={payTone(payStatus(job))}>{payLabel(job)}</Pill>
                    <span className="text-xs text-slate-500">{job.pay?.posted.text}</span>
                  </div>
                </li>
              ))}
            </ul>
          )}
          {realJobs.length > 5 ? (
            <button type="button" onClick={() => setActiveView("jobs")} className="mt-3 text-xs font-semibold text-sky-800 hover:underline">
              View all {realJobs.length} roles
            </button>
          ) : null}
        </section>

        <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <SectionTitle title="Application pipeline" hint="Editable in the tracker" />
          {applications.length === 0 ? (
            <div className="rounded-lg border border-dashed border-slate-300 p-5 text-sm text-slate-600">
              No tracked applications yet. Open a role and add it to the tracker.
            </div>
          ) : (
            <ul className="space-y-2.5">
              {applications.slice(0, 5).map((application) => {
                const job = jobsById.get(application.jobId);
                return (
                  <li key={application.id} className="flex items-start justify-between gap-3 rounded-lg border border-slate-100 bg-slate-50/60 p-3">
                    <div className="min-w-0">
                      <div className="truncate text-sm font-medium text-slate-900">{job?.title ?? "Removed role"}</div>
                      <div className="mt-0.5 truncate text-xs text-slate-600">
                        {job?.company ?? application.jobId} · {formatDate(application.stageDate)}
                      </div>
                    </div>
                    <Pill tone={application.stage === "offer" ? "success" : application.stage === "closed" ? "neutral" : "info"}>
                      {stageLabel(application.stage)}
                    </Pill>
                  </li>
                );
              })}
            </ul>
          )}
          <div className="mt-4 flex items-start gap-2 rounded-lg bg-slate-50 p-3 text-[11px] leading-relaxed text-slate-600">
            <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-sky-700" aria-hidden="true" />
            <span>Only clear annual minimum pay above ₹15 lakh qualifies for automatic matching.</span>
          </div>
          {!resumeVerified ? (
            <div className="mt-3 flex items-start gap-2 text-xs text-slate-600">
              {latestCompile?.blockedReason ? (
                <CircleAlert className="mt-0.5 h-4 w-4 shrink-0 text-amber-600" aria-hidden="true" />
              ) : (
                <Sparkles className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" aria-hidden="true" />
              )}
              <span>{latestCompile?.blockedReason ?? "No verified one-page resume has been compiled in this session yet."}</span>
            </div>
          ) : null}
        </section>
      </div>
    </div>
  );
}
