import { useState, type ChangeEvent } from "react";
import { ArrowRight, FileCode2, FileText, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Textarea } from "@/components/ui/textarea";
import { Notice } from "./shared";
import { useJobPilot } from "./provider";
import { readResume } from "@/lib/resume-import";
import { templateLayout, validateTemplate } from "@/lib/resume-template";
import { hasResumeMacros } from "@/lib/resume-format";
import type { ProfileData } from "@/lib/jobpilot-types";

function UploadCard({ template, name, busy, onFile }: {
  template: boolean;
  name: string;
  busy: boolean;
  onFile: (file: File) => Promise<void>;
}) {
  const Icon = template ? FileCode2 : FileText;
  const title = template ? "LaTeX template" : "Resume";
  const label = name ? "Replace " + (template ? title : "resume") : "Upload " + title;
  function choose(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (file) void onFile(file);
  }
  return <label className="group relative flex min-w-0 cursor-pointer flex-col items-start rounded-xl border border-dashed border-sky-300 bg-white p-5 shadow-sm transition hover:border-sky-600 hover:bg-sky-50 focus-within:ring-2 focus-within:ring-sky-600">
    <input type="file" aria-label={label} disabled={busy} onChange={choose}
      className="absolute inset-0 h-full w-full cursor-pointer opacity-0 disabled:cursor-wait"
      accept={template ? ".tex,.latex,.txt" : ".pdf,.docx,.txt"} />
    <div className="mb-3 flex items-center gap-3">
      <span className="rounded-lg bg-sky-50 p-2 text-sky-800"><Icon className="size-5" /></span>
      <span className="font-semibold">{title}</span>
      {template && <span className="text-xs text-slate-500">Optional</span>}
    </div>
    <span className="mb-4 text-sm leading-relaxed text-slate-600">
      {template ? "Use your section order, headings and page settings for each draft." : "Import your contact details, skills, work history, projects and education."}
    </span>
    {name && <span className="mb-3 w-full truncate text-sm font-medium text-emerald-800" title={name}>{name}</span>}
    <span className="mt-auto flex flex-wrap items-center gap-3">
      <span className="flex items-center gap-2 rounded-md bg-sky-800 px-3 py-2 text-sm font-medium text-white group-hover:bg-sky-900">
        <Upload className="size-4" />{label}
      </span>
      <span className="text-xs text-slate-500">{template ? "TEX or TXT" : "PDF, DOCX or TXT · 5 MB"}</span>
    </span>
  </label>;
}

export function ResumeImports() {
  const { workspace, updateProfile, updateResume, setActiveView, activeView, storageAvailable } = useJobPilot();
  const { profile, resumeTex, templateName } = workspace;
  const [previous, setPrevious] = useState<ProfileData | null>(null);
  const [busy, setBusy] = useState("");
  const [error, setError] = useState("");
  const [paste, setPaste] = useState("");
  const layout = templateLayout(resumeTex);

  async function run(message: string, action: () => Promise<void>) {
    setError("");
    setBusy(message);
    try { await action(); }
    catch (err) { setError(err instanceof Error ? err.message : "File could not be read."); }
    finally { setBusy(""); }
  }

  function saveTemplate(source: string, name: string) {
    validateTemplate(source);
    updateResume(source, name);
    setPaste("");
  }

  return <section className="mb-6 space-y-3" aria-label="Import resume and template">
    <div className="grid gap-4 md:grid-cols-2">
      <UploadCard template={false} name={profile.resumeName ?? ""} busy={!!busy}
        onFile={file => run("Reading resume…", async () => {
          const imported = await readResume(file);
          setPrevious(profile);
          updateProfile(imported);
        })} />
      <UploadCard template name={resumeTex ? templateName || "Saved LaTeX" : ""} busy={!!busy}
        onFile={file => run("Reading LaTeX…", async () => {
          if (!/\.(tex|latex|txt)$/i.test(file.name) || file.size > 480000) throw new Error("Select a .tex, .latex or .txt document up to 120,000 characters.");
          saveTemplate(await file.text(), file.name);
        })} />
    </div>
    <div className="flex flex-wrap items-start gap-2 text-xs text-slate-600">
      <p className="min-w-56 flex-1 leading-relaxed">Files are read locally. Importing replaces the profile in this browser. Check the extracted details before sharing them.</p>
      <details className="max-w-full open:w-full">
        <summary className="cursor-pointer font-semibold text-sky-800">Paste LaTeX code</summary>
        <Textarea aria-label="Paste LaTeX code" spellCheck={false} className="my-2 font-mono" value={paste}
          onChange={event => setPaste(event.target.value)} rows={7} maxLength={120000} />
        <Button size="sm" disabled={!!busy || !paste.trim()} onClick={() => run("Saving…", async () => saveTemplate(paste, "Pasted LaTeX"))}>Use template</Button>
      </details>
    </div>
    {busy && <Notice tone="info">{busy}</Notice>}
    {error && <Notice tone="danger">{error} Your saved files are unchanged.</Notice>}
    {resumeTex && <div className="flex flex-wrap items-center justify-between gap-2 rounded-lg bg-slate-100 px-4 py-2 text-xs text-slate-700">
      <span>Template · {layout.paper.toUpperCase()} · {layout.fontSize} pt · {layout.headings.size} recognized sections. {hasResumeMacros(resumeTex) ? "Resume headings, project links and bullet lists supported." : "Uses layout settings and section order."}</span>
      <Button variant="ghost" size="sm" onClick={() => setActiveView("resume")}>Resume studio</Button>
    </div>}
    {profile.resumeName && <Notice tone={profile.name && profile.email ? "success" : "warn"}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="min-w-0 [overflow-wrap:anywhere]">
          <strong>{profile.name || "Name missing"}</strong> · {profile.email || "Email missing"} · {profile.skills.length} skills
          <p className="text-xs">{storageAvailable ? "Profile saved locally." : "Available in this tab only."} {profile.name && profile.email ? "JobPilot checks for Bangalore technical roles above ₹15 LPA." : "Check the contact details below."}</p>
        </div>
        <div className="flex flex-wrap gap-2">
          {previous && <Button variant="outline" size="sm" onClick={() => { updateProfile(previous); setPrevious(null); }}>Undo import</Button>}
          <Button size="sm" onClick={() => setActiveView(activeView === "profile" ? "jobs" : "profile")}>
            {activeView === "profile" ? "View matches" : "Review profile"} <ArrowRight />
          </Button>
        </div>
      </div>
    </Notice>}
    {profile.importedText && <details className="text-xs text-slate-600">
      <summary className="cursor-pointer font-medium">View all extracted text</summary>
      <pre className="mt-2 max-h-60 overflow-auto whitespace-pre-wrap rounded-lg border bg-white p-4">{profile.importedText}</pre>
    </details>}
  </section>;
}
