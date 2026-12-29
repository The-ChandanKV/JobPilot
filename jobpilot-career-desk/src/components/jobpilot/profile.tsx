import { useEffect, useState, type ReactNode } from "react";
import { Save, ShieldCheck } from "lucide-react";

import { ResumeImports } from "./imports";
import { useJobPilot } from "@/components/jobpilot/provider";
import { Notice, PageHeader, SectionTitle } from "@/components/jobpilot/shared";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import type { ProfileData } from "@/lib/jobpilot-types";
import { splitCommaList } from "@/lib/jobpilot-utils";

const links: ("linkedin" | "github" | "website")[] = ["linkedin", "github", "website"];
const other: ("projects" | "certifications" | "additional")[] = ["projects", "certifications", "additional"];

function Field({ id, label, hint, children }: { id: string; label: string; hint?: string; children: ReactNode }) {
  return (
    <div className="space-y-1.5">
      <label htmlFor={id} className="block text-xs font-semibold text-slate-700">
        {label}
      </label>
      {children}
      {hint ? <p className="text-[11px] leading-relaxed text-slate-500">{hint}</p> : null}
    </div>
  );
}

export function ProfilePage() {
  const { workspace, updateProfile, storageAvailable } = useJobPilot();
  const [draft, setDraft] = useState<ProfileData>(() => workspace.profile);
  const [skillsText, setSkillsText] = useState(() => workspace.profile.skills.join(", "));
  const [saved, setSaved] = useState(false);

  useEffect(() => {
    setDraft(workspace.profile);
    setSkillsText(workspace.profile.skills.join(", "));
  }, [workspace.profile]);

  function setField<K extends keyof ProfileData>(key: K, value: ProfileData[K]) {
    setDraft((previous) => ({ ...previous, [key]: value }));
    setSaved(false);
  }

  function saveProfile(event: React.FormEvent<HTMLFormElement>) {
    event.preventDefault();
    updateProfile({ ...draft, skills: splitCommaList(skillsText) });
    setSaved(true);
  }

  return (
    <div>
      <PageHeader
        eyebrow="Profile"
        title="Build your profile from your resume"
        description="Upload once and check the details below. You can correct anything the importer missed."
      />
      <ResumeImports />

      {saved && storageAvailable ? (
        <Notice tone="success" className="mb-5">
          Profile saved in this browser. Existing job matches were recalculated locally from the updated skills and experience.
        </Notice>
      ) : null}

      <details open={!!draft.resumeName || !!workspace.profile.name}>
      <summary className="mb-4 cursor-pointer text-sm font-semibold text-slate-700">{draft.resumeName ? "Review or correct imported details" : "Edit profile details manually"}</summary>
      <form spellCheck={false} autoComplete="off" id="profile-form" onSubmit={saveProfile} className="space-y-6">
        <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <SectionTitle title="Contact details" hint="Stored in this browser" />
          <div className="grid gap-4 sm:grid-cols-2">
            <Field id="profile-name" label="Full name">
              <Input id="profile-name" value={draft.name} onChange={(event) => setField("name", event.target.value)} autoComplete="off" placeholder="e.g. Jordan Avery" />
            </Field>
            <Field id="profile-headline" label="Professional headline">
              <Input id="profile-headline" value={draft.headline ?? ""} onChange={e => setField("headline", e.target.value)} />
            </Field>
            <Field id="profile-email" label="Email">
              <Input id="profile-email" type="email" value={draft.email} onChange={(event) => setField("email", event.target.value)} autoComplete="off" placeholder="you@example.test" />
            </Field>
            <Field id="profile-phone" label="Phone">
              <Input id="profile-phone" value={draft.phone} onChange={(event) => setField("phone", event.target.value)} autoComplete="off" placeholder="+91 …" />
            </Field>
            <Field id="profile-city" label="City / base location">
              <Input id="profile-city" value={draft.city} onChange={(event) => setField("city", event.target.value)} autoComplete="off" placeholder="Bengaluru" />
            </Field>
            {links.map(key => (
              <Field key={key} id={"profile-" + key} label={{ linkedin: "LinkedIn", github: "GitHub", website: "Website" }[key]}>
                <Input id={"profile-" + key} value={draft[key] ?? ""} onChange={e => setField(key, e.target.value)} />
              </Field>
            ))}
          </div>
        </section>

        <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <SectionTitle title="Work details" hint="Used for local context only" />
          <div className="grid gap-4 sm:grid-cols-2">
            <Field id="profile-eligibility" label="Work eligibility" hint="Only included when explicitly stated.">
              <Input id="profile-eligibility" value={draft.workEligibility} onChange={(event) => setField("workEligibility", event.target.value)} autoComplete="off" />
            </Field>
            <Field id="profile-years" label="Experience summary" hint="A short factual phrase such as “4 years in data analytics”.">
              <Input id="profile-years" value={draft.experienceYears} onChange={(event) => setField("experienceYears", event.target.value)} autoComplete="off" />
            </Field>
          </div>
        </section>

        <section className="rounded-xl border border-slate-200 bg-white p-5 shadow-sm">
          <SectionTitle title="Skills, summary, and experience" hint="The matcher only selects and reorders these facts" />
          <div className="space-y-4">
            <Field id="profile-summary" label="Professional summary" hint="Drafts can highlight relevant skills from your resume.">
              <Textarea id="profile-summary" rows={3} value={draft.summary} onChange={(event) => setField("summary", event.target.value)} placeholder="Short factual summary in your own words" />
            </Field>
            <Field id="profile-skills" label="Skills" hint="Comma-separated. Only list skills you can truthfully support with experience or projects.">
              <Textarea id="profile-skills" rows={3} value={skillsText} onChange={(event) => { setSkillsText(event.target.value); setSaved(false); }} placeholder="SQL, Product analytics, A/B testing" />
            </Field>
            <Field
              id="profile-experience"
              label="Experience"
              hint="Use one role per block. Start achievements with a dash so JobPilot can rank them by relevance."
            >
              <Textarea id="profile-experience" rows={9} value={draft.experience} onChange={(event) => setField("experience", event.target.value)} className="font-mono text-xs leading-relaxed" placeholder={"Analyst | Company | City | 2021 – Present\n- Verified achievement with a concrete outcome\n- Another verified responsibility"} />
            </Field>
            <Field id="profile-education" label="Education" hint="One qualification per line: Degree | Institution | Location | Dates.">
              <Textarea id="profile-education" rows={3} value={draft.education} onChange={(event) => setField("education", event.target.value)} className="font-mono text-xs leading-relaxed" placeholder="B.A. Economics | University | City | 2021" />
            </Field>
            {other.map(key => (
              <Field key={key} id={"profile-" + key} label={{ projects: "Projects", certifications: "Certifications", additional: "Additional information" }[key]}>
                <Textarea id={"profile-" + key} rows={4} value={draft[key] ?? ""} onChange={e => setField(key, e.target.value)} />
              </Field>
            ))}
          </div>
        </section>

        <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
          <div className="flex items-start gap-2 text-xs leading-relaxed text-slate-600">
            <ShieldCheck className="mt-0.5 h-4 w-4 shrink-0 text-sky-700" aria-hidden="true" />
            <span>Changes are stored in this browser. Clearing site data removes your profile.</span>
          </div>
          <Button type="submit">
            <Save className="h-4 w-4" aria-hidden="true" />
            Save locally
          </Button>
        </div>
      </form>
      </details>
    </div>
  );
}
