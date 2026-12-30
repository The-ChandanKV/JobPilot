import { useState, type FormEvent } from "react";
import { ArrowUpRight, Plug } from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { backendApi } from "@/lib/jobpilot-service";
import { useJobPilot } from "./provider";
import { Notice } from "./shared";

const sites = [
  { name: "LinkedIn", url: "https://www.linkedin.com/jobs/search/?keywords=Software%20Engineer&location=Bengaluru%2C%20Karnataka%2C%20India&f_WT=1%2C3&f_E=1%2C2" },
  { name: "Naukri", url: "https://www.naukri.com/software-engineer-jobs-in-bangalore?experience=0" },
  { name: "Indeed", url: "https://in.indeed.com/jobs?q=software+engineer+fresher&l=Bengaluru%2C+Karnataka" },
];

export function PortalConnection() {
  const { backendStatus, discover, searchMeta, searchState, refreshBackendStatus } = useJobPilot();
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const configured = backendStatus?.portalsConfigured === true;
  const busy = saving || searchState === "searching";
  const feeds = searchMeta?.sources.filter(source => sites.some(site => site.name === source.id)) ?? [];
  const failed = feeds.filter(source => !source.ok);
  const daily = searchMeta?.sources.filter(source => source.id.startsWith("daily-")) ?? [];
  const date = daily.find(source => source.asOf)?.asOf;

  async function update(key: string) {
    if (busy) return;
    setSaving(true);
    setError("");
    try {
      const result = await backendApi.configurePortals(key);
      if (!result.ok) {
        setError(result.message);
        return;
      }
      await refreshBackendStatus();
      await discover();
    } finally {
      setSaving(false);
    }
  }

  function connect(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const key = new FormData(event.currentTarget).get("key");
    if (typeof key !== "string" || !key.trim()) return;
    event.currentTarget.reset();
    void update(key.trim());
  }

  return <div className="space-y-3 rounded-lg border border-slate-200 bg-slate-50 px-4 py-3">
    <div className="flex flex-wrap items-center justify-between gap-2">
      <strong>Daily job listings</strong>
      <span className="text-xs font-medium text-emerald-800">Free · No API key needed</span>
    </div>
    <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
      {sites.map(site => {
        const feed = daily.find(source => source.id === "daily-" + site.name.toLowerCase());
        return <div key={site.name} className="rounded-md border bg-white px-3 py-2">
          <a href={site.url} target="_blank" rel="noopener noreferrer" className="inline-flex items-center gap-1 font-medium text-sky-800">
            {site.name}<ArrowUpRight className="size-3.5" />
          </a>
          <p className="text-xs text-slate-600">{feed?.ok ? feed.count + " checked" + (feed.partial ? " · partial" : "") :
            busy ? "Checking…" : "Feed unavailable"}</p>
        </div>;
      })}
    </div>
    <p className="text-xs leading-5 text-slate-600">
      <a className="underline" href="https://jobs.kelvanic.com/" target="_blank" rel="noopener noreferrer">Broadsheet</a>
      {date ? " · " + date + " · " : " · "}Counts include Bangalore technical listings before pay and experience checks.
      Coverage varies by day. Portal links open broader fresher searches.
    </p>
    <details>
      <summary className="cursor-pointer text-sm font-medium">
        {configured ? "Manage SearchApi" : "Extra searches with SearchApi"}
        <span className="ml-2 inline-block text-xs font-normal text-slate-600">
          {configured ? (busy ? "Checking…" : feeds.filter(source => source.ok).length + " of 3 available") : "Optional · may incur charges"}
        </span>
      </summary>
      <div className="mt-3 space-y-3">
        <p className="max-w-2xl text-slate-600">JobPilot searches these three sites through{" "}
          <a className="text-sky-800 underline" href="https://www.searchapi.io/" target="_blank" rel="noopener noreferrer">SearchApi</a>.
          Each refresh uses up to five API requests, at most once every six hours while connected. Your plan may charge for requests.</p>
        {configured
          ? <Button variant="outline" disabled={busy} onClick={() => void update("")}>Disconnect portals</Button>
          : <form onSubmit={connect} autoComplete="off" className="space-y-2">
              <div className="flex max-w-xl flex-wrap items-center gap-2">
                <Input type="password" aria-label="SearchApi key" name="key" minLength={12} maxLength={256} required
                  autoComplete="off" placeholder="SearchApi key" className="min-w-36 flex-1 bg-white" />
                <Button disabled={busy || !backendStatus}><Plug />Connect and search</Button>
              </div>
              <p className="text-xs text-slate-600">The local server keeps this key in memory until you disconnect or restart it. Your resume stays on this device.</p>
            </form>}
      </div>
    </details>
    {error && <Notice tone="danger">{error}</Notice>}
    {configured && !busy && failed.length > 0 && <p role="status" className="mt-2 text-xs text-amber-800">
      {failed.map(feed => feed.label + " · " + (feed.error || "Unavailable")).join("  •  ")}
    </p>}
  </div>;
}
