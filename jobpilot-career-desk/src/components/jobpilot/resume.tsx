import { useState } from "react";
import {
  CheckCircle2,
  Download,
  FileCheck2,
  FileText,
  RefreshCw,
  RotateCcw,
  ShieldCheck,
  Sparkles,
  TriangleAlert,
} from "lucide-react";

import { useJobPilot } from "@/components/jobpilot/provider";
import { Notice, PageHeader, Pill, SectionTitle } from "@/components/jobpilot/shared";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import {
  generateTailoredDraft, draftSourceKey, hasResumeFacts,
  renderTailoredLatex,
} from "@/lib/jobpilot-tailor";
import type { JobListing } from "@/lib/jobpilot-types";
import { cn } from "@/lib/utils";

import { verifiedPdf, isBangaloreJob, isJobPayReady } from "@/lib/jobpilot-policy";

type Paper = "letter" | "a4";

const PAPER_OPTIONS: { value: Paper; label: string }[] = [
  { value: "letter", label: "US Letter" },
  { value: "a4", label: "A4" },
];

export function pdfFileName(profileName: string, job: JobListing) {
  const raw = `${profileName || "resume"}-${job.company}-${job.title}`
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 80);
  return `jobpilot-${raw || "resume"}.pdf`;
}

export function downloadBase64Pdf(base64: string, fileName: string) {
  const binary = window.atob(base64);
  const buffer = new ArrayBuffer(binary.length);
  const bytes = new Uint8Array(buffer);
  for (let index = 0; index < binary.length; index += 1) {
    bytes[index] = binary.charCodeAt(index);
  }
  const blob = new Blob([buffer], { type: "application/pdf" });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = fileName;
  link.rel = "noopener";
  document.body.append(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 4000);
}

function FactList({ title, items, empty, tone }: { title: string; items: string[]; empty: string; tone: "ok" | "warn" }) {
  return (
    <div>
      <div className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">{title}</div>
      {items.length === 0 ? (
        <p className="mt-1 text-xs text-slate-500">{empty}</p>
      ) : (
        <ul className="mt-1.5 flex flex-wrap gap-1.5">
          {items.map((item) => (
            <li
              key={item}
              className={cn(
                "rounded-md border px-2 py-0.5 text-[11px] font-medium",
                tone === "ok" ? "border-emerald-200 bg-emerald-50 text-emerald-800" : "border-slate-200 bg-slate-50 text-slate-600",
              )}
            >
              {item}
            </li>
          ))}
        </ul>
      )}
    </div>
  );
}

export function ResumeStudioPage() {
  const {
    workspace,
    updateResume, studio, changeStudio, setActiveView,
    selectJob,
    backendState,
    compiling,
    compileResume,
    latestCompile,
  } = useJobPilot();
  const selectedJob = workspace.jobs.find((job) => job.id === workspace.selectedJobId) ?? null;
  const { paper, generated, reviewed } = studio;
  const source = generated?.draft.latex ?? workspace.resumeTex;
  const ready = selectedJob !== null && isJobPayReady(selectedJob);
  const hasFacts = hasResumeFacts(workspace.profile);
  const [localMessage, setLocalMessage] = useState("");

  const currentKey = selectedJob ? draftSourceKey(workspace.profile, selectedJob) : "";
  const draftStale = generated !== null && generated.sourceKey !== currentKey;
  const canAdjustDraft = generated !== null && !generated.edited && !draftStale;
  const compiled = latestCompile;
  const verifiedOnePage = ready && (reviewed || studio.prepared) && !draftStale && verifiedPdf(compiled);
  const canCompile = ready &&
    backendState === "connected" &&
    !compiling &&
    !draftStale &&
    reviewed &&
    source.trim().length > 0;
  const dirtySinceCompile = compiled === null && source.trim().length > 0;

  function handleGenerate() {
    if (!selectedJob || !ready || !hasFacts) return;
    const draft = generateTailoredDraft(workspace.profile, selectedJob, paper, workspace.resumeTex);
    changeStudio({ paper, reviewed: false, generated: { draft, sourceKey: currentKey, dropped: [], edited: false } });
    setLocalMessage("Review every line of this separate draft. Your original source is unchanged.");
  }

  function handleManualEdit(value: string) {
    if (generated) {
      changeStudio({ paper, reviewed: false, generated: {
        ...generated, edited: true, draft: { ...generated.draft, latex: value },
      } });
    } else updateResume(value);
    setLocalMessage("Source changed. Review it again before compiling.");
  }

  function handleDropToggle(id: string) {
    if (!generated || !canAdjustDraft) return;
    const dropped = generated.dropped.includes(id)
      ? generated.dropped.filter(item => item !== id) : [...generated.dropped, id];
    const latex = renderTailoredLatex(generated.draft, dropped, paper);
    changeStudio({ paper, reviewed: false, generated: { ...generated, dropped, draft: { ...generated.draft, latex } } });
    setLocalMessage("Optional content changed. Review the new source.");
  }

  function handlePaperChange(next: Paper) {
    const adjusted = generated && canAdjustDraft ? {
      ...generated, draft: { ...generated.draft, paper: next,
        latex: renderTailoredLatex(generated.draft, generated.dropped, next) },
    } : generated;
    changeStudio({ paper: next, reviewed: false, generated: adjusted });
    setLocalMessage("Paper size changed. Check any explicit paper settings in your source.");
  }

  function handleRestore() {
    changeStudio({ paper, reviewed: false, generated: null });
    setLocalMessage("Showing your original LaTeX.");
  }

  function handleJobChange(jobId: string) {
    selectJob(jobId);
    setLocalMessage("");
  }

  async function handleCompile() {
    if (canCompile) await compileResume({ source, paper, engine: "html" });
  }

  function handleDownload() {
    if (!selectedJob || !compiled || !verifiedOnePage || !compiled.pdfBase64) return;
    downloadBase64Pdf(compiled.pdfBase64, pdfFileName(workspace.profile.name, selectedJob));
  }

  return (
    <div>
      <PageHeader
        eyebrow="Resume studio"
        title="Your one-page resume"
        description="The local JobPilot matcher selects and reorders facts from your profile for one selected job. It never invents skills, employers, dates, or metrics. A PDF download unlocks only after the server parser confirms exactly one page."
        actions={
          <Button type="button" onClick={handleGenerate} disabled={!ready || !hasFacts}>
            <Sparkles className="h-4 w-4" aria-hidden="true" />
            {generated ? "Regenerate tailored draft" : "Generate tailored draft"}
          </Button>
        }
      />

      {!ready ? (
        <Notice tone="warn" className="mb-5">
          Save your original LaTeX below. Preparing a resume requires a selected job with pay above ₹15 LPA or an explicit decision on unverified pay.
          <Button className="ml-2" variant="outline" onClick={() => setActiveView(selectedJob ? "application" : "jobs")}>
            {selectedJob ? "Check pay" : "Select a job"}
          </Button>
        </Notice>
      ) : !hasFacts ? (
        <Notice tone="info" className="mb-5">Add your name and supporting facts in Profile to generate a draft. You can still review your own LaTeX.</Notice>
      ) : null}
      <div className="grid gap-6 xl:grid-cols-[minmax(0,1.1fr)_minmax(0,0.9fr)]" spellCheck={false}>
        <div className="space-y-6">
          <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
            <SectionTitle title="Selected job and paper" hint="Tailoring only targets the selected role" />
            {selectedJob ? (
              <>
                <div className="flex flex-col gap-3 sm:flex-row sm:items-end">
                  <div className="min-w-0 flex-1 space-y-1.5">
                    <label htmlFor="resume-job" className="block text-xs font-semibold text-slate-700">
                      Job to tailor for
                    </label>
                    <select
                      id="resume-job"
                      value={selectedJob.id}
                      onChange={(event) => handleJobChange(event.target.value)}
                      className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-sm focus-visible:outline-hidden focus-visible:ring-1 focus-visible:ring-ring"
                    >
                      {workspace.jobs.filter(isBangaloreJob).map((job) => (
                        <option key={job.id} value={job.id}>
                          {job.title} — {job.company}
                          {job.isSample ? " (sample)" : ""}
                          {job.experienceGap ? " (more experience required)" : ""}
                          {job.checkExperience ? " (check experience)" : ""}
                        </option>
                      ))}
                    </select>
                  </div>
                  <div className="space-y-1.5 sm:w-40">
                    <label htmlFor="resume-paper" className="block text-xs font-semibold text-slate-700">
                      Paper size
                    </label>
                    <select
                      id="resume-paper"
                      value={paper}
                      onChange={(event) => handlePaperChange(event.target.value === "a4" ? "a4" : "letter")}
                      className="flex h-9 w-full rounded-md border border-input bg-background px-3 py-1 text-sm shadow-sm focus-visible:outline-hidden focus-visible:ring-1 focus-visible:ring-ring"
                    >
                      {PAPER_OPTIONS.map((option) => (
                        <option key={option.value} value={option.value}>
                          {option.label}
                        </option>
                      ))}
                    </select>
                  </div>
                </div>
                <div className="mt-3 flex flex-wrap items-center gap-2 text-xs text-slate-600">
                  <span className="font-medium text-slate-800">{selectedJob.title}</span>
                  <span>·</span>
                  <span>{selectedJob.company}</span>
                  <span>·</span>
                  <span>{selectedJob.location}</span>
                  {selectedJob.isSample ? <Pill tone="neutral">Synthetic sample</Pill> : <Pill tone="info">Live / imported</Pill>}
                  {selectedJob.sourceUrl || selectedJob.applicationUrl ? (
                    <span className="truncate text-slate-500">{selectedJob.sourceLabel}</span>
                  ) : null}
                </div>
              </>
            ) : (
              <Notice tone="info" title="No job selected">
                Discover or add a job first. You can edit the original LaTeX below.
              </Notice>
            )}
          </section>

          {generated ? (
            <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
              <SectionTitle
                title="Tailored draft from structured profile facts"
                hint={generated.draft.model.analysis.keywordCount ?
                  `${generated.draft.matchScore}% skill match · ${generated.draft.matchMethod}` :
                  "No identifiable requirements in this posting. Add a fuller job description to compare skills."}
              />
              {draftStale ? (
                <Notice tone="warn" title="This draft is stale" className="mb-4">
                  Your profile or selected job changed after this draft was generated. Regenerate before compiling so an old draft cannot be mistaken for current tailoring.
                </Notice>
              ) : null}
              {generated.edited ? (
                <Notice tone="info" className="mb-4">
                  You edited the source manually. The facts below describe the last matcher draft; regenerate to restore matcher-tailoring controls.
                </Notice>
              ) : null}

              <div className="space-y-4">
                <FactList
                  title="Matched from your profile"
                  items={generated.draft.model.analysis.matched.map(item => item.via ?
                    `${item.term} · half credit from ${item.via}` : item.term)}
                  empty="No matching skills identified."
                  tone="ok"
                />
                <FactList
                  title="Missing from your profile — never added"
                  items={generated.draft.model.analysis.missing.map(item => item.source === "preferred" ?
                    `${item.term} · preferred` : item.term)}
                  empty={generated.draft.model.analysis.keywordCount ? "No gaps detected among identified skills." : "No skills to compare."}
                  tone="warn"
                />
                <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-xs leading-relaxed text-slate-600">
                  <div className="font-semibold text-slate-800">Facts added by tailoring: {generated.draft.addedFacts.length}</div>
                  {generated.draft.addedFacts.length === 0 ? (
                    <p className="mt-1">
                      Zero. The matcher only reorders and selects profile content. Missing job terms stay listed above and are not written into the resume.
                    </p>
                  ) : (
                    <p className="mt-1">{generated.draft.addedFacts.join(", ")}</p>
                  )}
                  {generated.draft.summaryAddon ? (
                    <p className="mt-2">
                      <span className="font-medium text-slate-800">Derived summary line:</span> {generated.draft.summaryAddon} It lists matched skills already present in your profile and can be omitted below.
                    </p>
                  ) : (
                    <p className="mt-2">The summary uses only your profile text.</p>
                  )}
                </div>

                {generated.draft.optionalDrops.length > 0 ? (
                  <fieldset disabled={!canAdjustDraft} className="space-y-2">
                    <legend className="text-[11px] font-semibold uppercase tracking-wide text-slate-500">
                      Optional content to omit
                    </legend>
                    <p className="text-[11px] leading-relaxed text-slate-500">
                      JobPilot may omit optional items to fit one page. Checked items are left out of this draft. Your saved profile stays intact.
                    </p>
                    {generated.draft.optionalDrops.map((candidate) => (
                      <label key={candidate.id} className="flex items-start gap-2 text-xs text-slate-700">
                        <input
                          type="checkbox"
                          className="mt-0.5 h-3.5 w-3.5 rounded border-slate-300"
                          checked={generated.dropped.includes(candidate.id)}
                          onChange={() => handleDropToggle(candidate.id)}
                        />
                        <span>{candidate.label}</span>
                      </label>
                    ))}
                  </fieldset>
                ) : (
                  <p className="text-xs text-slate-500">No optional content is available to omit from this draft.</p>
                )}
              </div>
            </section>
          ) : null}

          <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
            <SectionTitle title={generated ? "Tailored draft · structured profile facts" : "Original LaTeX"} hint={generated ? "Session only" : "Saved in this browser"} />
            <p className="mb-3 text-xs text-slate-600">
              {generated ? "This draft uses your profile and the supported layout settings from your saved template, if present. The original stays separate." :
              "Paste your original source here. Only your direct edits change this copy."}
              {" "}The local renderer supports a LaTeX subset. Check the PDF for missing content.
            </p>
            {generated && <details className="mb-3 text-xs"><summary>Compare original LaTeX</summary>
              <pre className="max-h-64 overflow-auto whitespace-pre-wrap">{workspace.resumeTex || "No original saved"}</pre></details>}
            <label htmlFor="resume-source" className="sr-only">
              Resume LaTeX source
            </label>
            <Textarea
              id="resume-source"
              value={source}
              onChange={(event) => handleManualEdit(event.target.value)}
              spellCheck={false}
              rows={22}
              className="font-mono text-xs leading-relaxed"
            />
            <div className="mt-3 flex flex-col gap-3 sm:flex-row sm:items-start sm:justify-between">
              <label className="flex max-w-md items-start gap-2 text-xs leading-relaxed text-slate-700">
                <input
                  type="checkbox"
                  className="mt-0.5 h-4 w-4 rounded border-slate-300"
                  checked={reviewed}
                  disabled={draftStale || !ready || !source.trim()}
                  onChange={(event) => changeStudio({ ...studio, reviewed: event.target.checked })}
                />
                <span>I reviewed this source and confirm it contains only facts I can support. Missing job keywords were not added.</span>
              </label>
              <div className="flex shrink-0 flex-wrap gap-2">
                {generated ? (
                  <Button type="button" variant="outline" size="sm" onClick={handleRestore}>
                    <RotateCcw className="h-3.5 w-3.5" aria-hidden="true" />
                    Return to original
                  </Button>
                ) : null}
                <Button type="button" size="sm" onClick={() => { void handleCompile(); }} disabled={!canCompile}>
                  {compiling ? (
                    <RefreshCw className="h-3.5 w-3.5 animate-spin" aria-hidden="true" />
                  ) : (
                    <FileText className="h-3.5 w-3.5" aria-hidden="true" />
                  )}
                  {compiling ? "Compiling…" : "Compile & verify page count"}
                </Button>
              </div>
            </div>
            {backendState !== "connected" ? (
              <Notice tone="warn" className="mt-4">
                The local JobPilot API is not connected, so compilation is unavailable. Start the local server and open this UI from its same origin.
              </Notice>
            ) : null}
            {!reviewed && !draftStale && source.trim().length > 0 ? (
              <p className="mt-2 text-[11px] text-slate-500">{studio.prepared ? "Check the prepared PDF and any omitted items. Editing clears the page check." : "Tick the review confirmation to enable compiling."}</p>
            ) : null}
            {studio.prepared && generated && <Notice tone="info" className="mt-3">Prepared from your profile. {generated.dropped.length} optional items omitted for fit. Check the draft before sharing it.</Notice>}
            {localMessage && !studio.prepared ? (
              <p role="status" className="mt-3 text-xs leading-relaxed text-slate-600">
                {localMessage}
              </p>
            ) : null}
          </section>
        </div>

        <div className="space-y-6">
          <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
            <SectionTitle title="PDF proof and download" hint="Exactly one page required" />
            {compiled ? (
              <div className="space-y-4">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <div className="text-sm font-semibold text-slate-900">
                      {compiled.ok ? "Compiled" : "Compile failed"}
                    </div>
                    <p className="mt-0.5 text-xs text-slate-600">
                      {compiled.engineLabel}
                      {compiled.pages > 0 ? ` · ${compiled.pages} page${compiled.pages === 1 ? "" : "s"}` : ""}
                      {compiled.pageCountKnown && compiled.pageCountParser ? ` · verified by ${compiled.pageCountParser}` : ""}
                    </p>
                  </div>
                  <Pill tone={verifiedOnePage ? "success" : compiled.ok ? "warn" : "danger"}>
                    {verifiedOnePage ? "Verified one page" : compiled.ok ? "Download blocked" : "Not compiled"}
                  </Pill>
                </div>

                {verifiedOnePage ? (
                  <Notice tone="success" title="One-page PDF verified" className="text-xs">
                    {compiled.bytes.toLocaleString()} bytes · compiled in {compiled.compileMs} ms. The PDF is held only in this page's memory until you download it. Check it before sharing. Only you can submit the employer form.
                  </Notice>
                ) : null}

                {compiled.ok && compiled.blockedReason ? (
                  <Notice tone="warn" title="No PDF bytes were returned" className="text-xs">
                    {compiled.blockedReason}
                  </Notice>
                ) : null}

                {compiled.error ? (
                  <Notice tone="danger" title={compiled.error.code} className="text-xs">
                    {compiled.error.message}
                  </Notice>
                ) : null}

                {compiled.warnings.length > 0 ? (
                  <Notice tone="warn" className="text-xs">
                    <ul className="list-disc space-y-1 pl-4">
                      {compiled.warnings.map((warning) => (
                        <li key={warning}>{warning}</li>
                      ))}
                    </ul>
                  </Notice>
                ) : null}

                {compiled.ok && compiled.pages > 1 ? (
                  <Notice tone="info" className="text-xs">
                    Choose optional items to omit in the draft review or shorten your own content, then compile again. JobPilot will not clip or shrink the PDF silently.
                  </Notice>
                ) : null}

                <div className="rounded-lg border border-slate-200 bg-slate-50 p-3 text-[11px] leading-relaxed text-slate-600">
                  <div className="flex items-center gap-2 font-semibold text-slate-800">
                    <ShieldCheck className="h-3.5 w-3.5 text-sky-700" aria-hidden="true" />
                    Download gate
                  </div>
                  <p className="mt-1">
                    The download button is enabled only when the backend parsed the generated PDF, reported exactly one page, and returned PDF bytes. Unknown counts, multiple pages, parser errors, and parser unavailability all fail closed.
                  </p>
                </div>

                <Button type="button" className="w-full" onClick={handleDownload} disabled={!verifiedOnePage}>
                  <Download className="h-4 w-4" aria-hidden="true" />
                  {verifiedOnePage ? "Download verified one-page PDF" : "Download blocked"}
                </Button>
                {verifiedOnePage && <Button variant="outline" className="w-full" onClick={() => setActiveView("application")}>Review employer destination</Button>}
              </div>
            ) : (
              <div className="space-y-3">
                {dirtySinceCompile ? (
                  <div className="flex items-start gap-3 rounded-lg border border-slate-200 bg-slate-50 p-4 text-sm text-slate-700">
                    <FileCheck2 className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" aria-hidden="true" />
                    <p>
                      No verified compile yet in this session. Compile the reviewed source; PDF bytes are released only after a parser confirms exactly one page.
                    </p>
                  </div>
                ) : (
                  <div className="flex items-start gap-3 rounded-lg border border-slate-200 bg-slate-50 p-4 text-sm text-slate-700">
                    <FileCheck2 className="mt-0.5 h-4 w-4 shrink-0 text-slate-400" aria-hidden="true" />
                    <p>Paste or generate a resume source to begin.</p>
                  </div>
                )}
                {compiling ? (
                  <p className="text-xs text-slate-500">Compiling and checking the page count with the local server…</p>
                ) : null}
              </div>
            )}
          </section>

          <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
            <SectionTitle title="Truthful tailoring workflow" />
            <ol className="space-y-3 text-xs leading-relaxed text-slate-600">
              <li className="flex gap-2.5">
                <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-sky-50 text-[11px] font-semibold text-sky-800">1</span>
                <span><strong className="font-semibold text-slate-800">Facts first.</strong> Complete Profile with only verifiable details. The matcher reads that text; it does not call an external AI service.</span>
              </li>
              <li className="flex gap-2.5">
                <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-sky-50 text-[11px] font-semibold text-sky-800">2</span>
                <span><strong className="font-semibold text-slate-800">Generate for one job.</strong> The existing <code className="rounded bg-slate-100 px-1 py-0.5">buildTailoredResume</code> logic reorders bullets and skills by relevance and may add a derived summary line from skills already in your profile.</span>
              </li>
              <li className="flex gap-2.5">
                <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-sky-50 text-[11px] font-semibold text-sky-800">3</span>
                <span><strong className="font-semibold text-slate-800">Review and adjust.</strong> Read matched and missing skills, edit the LaTeX if needed, and optionally omit content. Missing skills are never inserted.</span>
              </li>
              <li className="flex gap-2.5">
                <span className="flex h-5 w-5 shrink-0 items-center justify-center rounded-full bg-sky-50 text-[11px] font-semibold text-sky-800">4</span>
                <span><strong className="font-semibold text-slate-800">Compile, then download.</strong> Any edit clears the proof. You can download only a verified one-page PDF. You always submit the application.</span>
              </li>
            </ol>
            <div className="mt-4 flex items-start gap-2 rounded-lg bg-slate-50 p-3 text-[11px] leading-relaxed text-slate-600">
              {verifiedOnePage ? (
                <CheckCircle2 className="mt-0.5 h-3.5 w-3.5 shrink-0 text-emerald-600" aria-hidden="true" />
              ) : (
                <TriangleAlert className="mt-0.5 h-3.5 w-3.5 shrink-0 text-amber-600" aria-hidden="true" />
              )}
              <span>
                {verifiedOnePage
                  ? "The current compiled PDF passed the one-page parser gate."
                  : "No downloadable PDF currently exists for this editor state."}
              </span>
            </div>
          </section>
        </div>
      </div>
    </div>
  );
}
