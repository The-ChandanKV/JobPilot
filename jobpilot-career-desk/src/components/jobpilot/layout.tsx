import type { ReactNode } from "react";
import {
  BriefcaseBusiness,
  ClipboardList,
  FileText,
  LayoutDashboard,
  Search,
  ShieldCheck,
  UserRound,
  type LucideIcon,
} from "lucide-react";

import { useJobPilot } from "@/components/jobpilot/provider";
import type { ActiveView } from "@/lib/jobpilot-types";
import { cn } from "@/lib/utils";

interface NavItem {
  view: ActiveView;
  label: string;
  icon: LucideIcon;
}

const NAV_ITEMS: NavItem[] = [
  { view: "overview", label: "Overview", icon: LayoutDashboard },
  { view: "profile", label: "Profile", icon: UserRound },
  { view: "resume", label: "Resume studio", icon: FileText },
  { view: "jobs", label: "Discover jobs", icon: Search },
  { view: "application", label: "Application workspace", icon: BriefcaseBusiness },
  { view: "tracker", label: "Progress tracker", icon: ClipboardList },
];

const BACKEND_LABEL: Record<string, string> = {
  checking: "Checking local API…",
  connected: "Local API connected",
  unavailable: "Local API not connected",
};

export function AppLayout({ children }: { children: ReactNode }) {
  const { activeView, setActiveView, backendState, storageAvailable } = useJobPilot();
  const current = NAV_ITEMS.find((item) => item.view === activeView) ?? NAV_ITEMS[0];
  const dotClass =
    backendState === "connected" ? "bg-emerald-500" : backendState === "checking" ? "bg-amber-400" : "bg-rose-500";

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      <aside className="fixed inset-y-0 left-0 z-30 hidden w-64 flex-col border-r border-slate-200 bg-white lg:flex">
        <div className="flex items-center gap-3 px-5 py-5">
          <div className="flex h-9 w-9 items-center justify-center rounded-lg bg-sky-800 text-white shadow-sm">
            <BriefcaseBusiness className="h-5 w-5" aria-hidden="true" />
          </div>
          <div>
            <div className="text-[15px] font-semibold tracking-tight">JobPilot</div>
            <div className="text-[11px] text-slate-500">Local career desk</div>
          </div>
        </div>

        <nav className="flex-1 space-y-1 overflow-y-auto px-3 py-2" aria-label="Workspace sections">
          {NAV_ITEMS.map((item) => {
            const Icon = item.icon;
            const active = activeView === item.view;
            return (
              <button
                key={item.view}
                type="button"
                onClick={() => setActiveView(item.view)}
                aria-current={active ? "page" : undefined}
                className={cn(
                  "flex w-full items-center gap-2.5 rounded-lg px-3 py-2 text-left text-sm font-medium transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-sky-600",
                  active ? "bg-sky-50 text-sky-900" : "text-slate-600 hover:bg-slate-50 hover:text-slate-900",
                )}
              >
                <Icon className={cn("h-4 w-4 shrink-0", active ? "text-sky-700" : "text-slate-400")} aria-hidden="true" />
                {item.label}
              </button>
            );
          })}
        </nav>

        <div className="space-y-3 border-t border-slate-200 px-4 py-4">
          <div className="flex items-center gap-2 text-xs text-slate-600">
            <span className={`h-2 w-2 rounded-full ${dotClass}`} aria-hidden="true" />
            {BACKEND_LABEL[backendState] ?? BACKEND_LABEL["unavailable"]}
          </div>
          <div className="flex gap-2 rounded-lg bg-slate-50 p-3 text-[11px] leading-relaxed text-slate-600">
            <ShieldCheck className="mt-0.5 h-3.5 w-3.5 shrink-0 text-sky-700" aria-hidden="true" />
            <span>Resume parsing stays local. Public feeds receive no profile data. Only you press Submit.</span>
          </div>
          {!storageAvailable ? (
            <p className="text-[11px] text-amber-800">Browser storage is unavailable; edits will last only until this tab closes.</p>
          ) : null}
        </div>
      </aside>

      <div className="lg:pl-64">
        <header className="sticky top-0 z-20 border-b border-slate-200 bg-white/95 backdrop-blur lg:hidden">
          <div className="flex items-center justify-between px-4 py-3">
            <div className="flex items-center gap-2">
              <div className="flex h-7 w-7 items-center justify-center rounded-md bg-sky-800 text-white">
                <BriefcaseBusiness className="h-4 w-4" aria-hidden="true" />
              </div>
              <span className="text-sm font-semibold">JobPilot</span>
            </div>
            <span className="flex items-center gap-1.5 text-[11px] text-slate-600">
              <span className={`h-2 w-2 rounded-full ${dotClass}`} aria-hidden="true" />
              {current?.label}
            </span>
          </div>
          <nav className="flex gap-1 overflow-x-auto px-2 pb-2" aria-label="Workspace sections">
            {NAV_ITEMS.map((item) => {
              const Icon = item.icon;
              const active = activeView === item.view;
              return (
                <button
                  key={item.view}
                  type="button"
                  onClick={() => setActiveView(item.view)}
                  aria-current={active ? "page" : undefined}
                  className={cn(
                    "flex shrink-0 items-center gap-1.5 rounded-md px-2.5 py-1.5 text-xs font-medium",
                    active ? "bg-sky-50 text-sky-900" : "text-slate-600 hover:bg-slate-50",
                  )}
                >
                  <Icon className="h-3.5 w-3.5" aria-hidden="true" />
                  {item.label}
                </button>
              );
            })}
          </nav>
        </header>

        <main className="mx-auto w-full max-w-6xl px-4 py-6 sm:px-6 lg:px-8 lg:py-8">
          {!storageAvailable && <p role="alert" className="mb-4 rounded-lg bg-amber-50 p-3 text-sm text-amber-900">
            Local storage is full or unavailable. Changes may be lost when this tab closes.
          </p>}
          {children}
        </main>
      </div>
    </div>
  );
}
