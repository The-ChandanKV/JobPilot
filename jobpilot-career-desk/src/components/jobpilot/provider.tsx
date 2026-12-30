import {
  createContext,
  useCallback,
  useContext,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";

import {
  backendApi,
  localJobPilotService,
} from "@/lib/jobpilot-service";
import {
  type ActiveView,
  type ApplicationRecord,
  type BackendStatus,
  type CompileInput,
  type CompileOutcome,
  type ManualInput,
  type JobListing,
  type ProfileData,
  type SourceDiagnostic,
  type WorkspaceState,
} from "@/lib/jobpilot-types";
import { useNavigate, useRouterState } from "@tanstack/react-router";
import { qualifyingJob, automaticMatch, isBangaloreJob, mergeJobs, reviewPay, isJobPayReady } from "@/lib/jobpilot-policy";
import { draftSourceKey, generateTailoredDraft, hasResumeFacts, type TailoredDraft } from "@/lib/jobpilot-tailor";
import { fitOnePage } from "@/lib/fit-resume";
import { templateLayout } from "@/lib/resume-template";
import { todayIso, withLocalMatch } from "@/lib/jobpilot-utils";

export type BackendState = "checking" | "connected" | "unavailable";
export type SearchState = "idle" | "searching" | "done" | "error";

export interface SearchMeta {
  query: string;
  location: string;
  sources: SourceDiagnostic[];
  networkReceiptNote: string;
  excludedCount: number;
}

const paths = {
  overview: "/", jobs: "/jobs", profile: "/profile", application: "/application", tracker: "/tracker", resume: "/resume",
} satisfies Record<ActiveView, `/${string}`>;

export interface GeneratedDraft {
  draft: TailoredDraft;
  sourceKey: string;
  dropped: string[];
  edited: boolean;
}

interface Studio {
  prepared?: boolean;
  generated: GeneratedDraft | null;
  paper: "letter" | "a4";
  reviewed: boolean;
}
const initialStudio: Studio = { generated: null, paper: "letter", reviewed: false };

export interface JobPilotContextValue {
  studio: Studio;
  changeStudio: (studio: Studio) => void;
  manualJob: (input: ManualInput) => Promise<string | null>;
  workspace: WorkspaceState;
  storageAvailable: boolean;
  activeView: ActiveView;
  setActiveView: (view: ActiveView) => void;
  updateProfile: (profile: ProfileData) => void;
  updateResume: (resumeTex: string, templateName?: string) => void;
  discover: () => Promise<void>;
  prepareJob: (job: JobListing) => Promise<void>;
  selectJob: (jobId: string) => void;
  addJob: (job: Omit<JobListing, "id">) => string;
  updateJob: (jobId: string, changes: Pick<JobListing, "applicationUrl">) => void;
  ensureApplication: (jobId: string) => void;
  updateApplication: (jobId: string, changes: Partial<Omit<ApplicationRecord, "id" | "jobId">>) => void;
  markPayReviewed: (jobId: string) => void;
  markAppliedByUser: (jobId: string) => void;
  backendState: BackendState;
  backendStatus: BackendStatus | null;
  backendMessage: string;
  refreshBackendStatus: () => Promise<void>;
  searchState: SearchState;
  searchMessage: string;
  searchMeta: SearchMeta | null;
  extracting: boolean;
  extractMessage: string;
  extractJob: (url: string) => Promise<JobListing | null>;
  latestCompile: CompileOutcome | null;
  compiling: boolean;
  compileResume: (input: CompileInput) => Promise<CompileOutcome>;
}

const JobPilotContext = createContext<JobPilotContextValue | null>(null);
let localIdCounter = 0;

function nextLocalId(prefix: string) {
  localIdCounter += 1;
  return `${prefix}-${Date.now()}-${localIdCounter}`;
}

function failedCompile(message: string, code: string): CompileOutcome {
  return {
    ok: false,
    engine: "none",
    engineLabel: "Not compiled",
    warnings: [],
    meta: { paper: "letter", fontSize: null, documentEnvironmentFound: null },
    bytes: 0,
    compileMs: 0,
    sourceChars: null,
    pages: 0,
    pageCountKnown: false,
    onePage: false,
    downloadAllowed: false,
    pageCountParser: null,
    blockedReason: null,
    pdfBase64: null,
    error: { code, message },
  };
}

export function JobPilotProvider({ children }: { children: ReactNode }) {
  const [workspace, setWorkspace] = useState<WorkspaceState>(() => localJobPilotService.load());
  const initialWorkspace = useRef(workspace);
  const [storageAvailable, setStorageAvailable] = useState(true);
  const navigate = useNavigate();
  const pathname = useRouterState({ select: state => state.location.pathname });
  const views: ActiveView[] = ["jobs", "profile", "resume", "application", "tracker"];
  const activeView = views.find(view => paths[view] === pathname) ?? "overview";
  const setActiveView = (view: ActiveView) => { void navigate({ to: paths[view] }); };
  const originalStudio = useCallback((source: string): Studio => ({
    ...initialStudio, paper: templateLayout(source).paper === "a4" ? "a4" : "letter",
  }), []);
  const [studio, setStudio] = useState<Studio>(() => originalStudio(workspace.resumeTex));

  const [backendState, setBackendState] = useState<BackendState>("checking");
  const [backendStatus, setBackendStatus] = useState<BackendStatus | null>(null);
  const [backendMessage, setBackendMessage] = useState("");

  const [searchState, setSearchState] = useState<SearchState>("idle");
  const [searchMessage, setSearchMessage] = useState("");
  const [searchMeta, setSearchMeta] = useState<SearchMeta | null>(null);

  const [extracting, setExtracting] = useState(false);
  const [extractMessage, setExtractMessage] = useState("");

  const [latestCompile, setLatestCompile] = useState<CompileOutcome | null>(null);
  const [compiling, setCompiling] = useState(false);
  const compileGeneration = useRef(0);

  const changeStudio = useCallback((next: Studio) => {
    compileGeneration.current += 1;
    setCompiling(false);
    setLatestCompile(null);
    setStudio(next);
  }, []);

  useEffect(() => {
    if (workspace === initialWorkspace.current) return;
    setStorageAvailable(localJobPilotService.save(workspace));
  }, [workspace]);

  const refreshBackendStatus = useCallback(async () => {
    setBackendState((current) => (current === "connected" ? current : "checking"));
    const result = await backendApi.getStatus();
    if (result.ok) {
      setBackendStatus(result.data);
      setBackendState("connected");
      setBackendMessage("");
    } else {
      setBackendStatus(null);
      setBackendState("unavailable");
      setBackendMessage(result.message);
    }
  }, []);

  useEffect(() => {
    void refreshBackendStatus();
  }, [refreshBackendStatus]);

  const updateProfile = useCallback((profile: ProfileData) => {
    changeStudio(originalStudio(workspace.resumeTex));
    setWorkspace((current) => ({
      ...current,
      profile,
      jobs: current.jobs.map((job) => (job.isSample ? job : withLocalMatch(job, profile))),
    }));
  }, [changeStudio, originalStudio, workspace.resumeTex]);

  const updateResume = useCallback((resumeTex: string, templateName = "") => {
    setWorkspace(current => ({ ...current, resumeTex, templateName }));
    changeStudio(originalStudio(resumeTex));
  }, [changeStudio, originalStudio]);

  const selectJob = useCallback((selectedJobId: string) => {
    if (selectedJobId === workspace.selectedJobId ||
        (selectedJobId && !workspace.jobs.some(job => job.id === selectedJobId && isBangaloreJob(job)))) return;
    changeStudio(originalStudio(workspace.resumeTex));
    setWorkspace(current => ({ ...current, selectedJobId }));
  }, [changeStudio, originalStudio, workspace.resumeTex, workspace.selectedJobId, workspace.jobs]);

  const addJob = useCallback((job: Omit<JobListing, "id">) => {
    changeStudio(originalStudio(workspace.resumeTex));
    const id = nextLocalId("local-role");
    setWorkspace((current) => ({
      ...current,
      jobs: [withLocalMatch({ ...job, id }, current.profile), ...current.jobs],
      selectedJobId: id,
    }));
    return id;
  }, [changeStudio, originalStudio, workspace.resumeTex]);

  const manualJob = useCallback(async (input: ManualInput) => {
    const result = await backendApi.manualJob(input, workspace.profile);
    if (!result.ok) return result.message;
    addJob(result.data);
    return null;
  }, [addJob, workspace.profile]);

  const updateJob = useCallback((jobId: string, changes: Pick<JobListing, "applicationUrl">) => {
    changeStudio(originalStudio(workspace.resumeTex));
    setWorkspace((current) => ({
      ...current,
      jobs: current.jobs.map((job) => (job.id === jobId ? { ...job, ...changes } : job)),
    }));
  }, [changeStudio, originalStudio, workspace.resumeTex]);

  const ensureApplication = useCallback((jobId: string) => {
    setWorkspace((current) => {
      if (current.applications.some((application) => application.jobId === jobId)) {
        return current;
      }
      const job = current.jobs.find((candidate) => candidate.id === jobId);
      if (!job || !isJobPayReady(job)) return current;
      const newApplication: ApplicationRecord = {
        id: nextLocalId("local-application"),
        jobId,
        stage: "saved",
        stageDate: todayIso(),
        notes: "",
        checklist: [],
        resumeChangeNotes: "",
        isSample: job.isSample,
      };
      return {
        ...current,
        applications: [newApplication, ...current.applications],
      };
    });
  }, []);

  const updateApplication = useCallback(
    (jobId: string, changes: Partial<Omit<ApplicationRecord, "id" | "jobId">>) => {
      setWorkspace((current) => ({
        ...current,
        applications: current.applications.map((application) =>
          application.jobId === jobId && changes.stage !== "applied" ? { ...application, ...changes } : application,
        ),
      }));
    },
    [],
  );

  const markPayReviewed = useCallback((jobId: string) => {
    setWorkspace((current) => ({
      ...current,
      jobs: current.jobs.map(job => job.id === jobId ? reviewPay(job) : job),
    }));
  }, []);

  const markAppliedByUser = useCallback((jobId: string) => {
    setWorkspace((current) => {
      const job = current.jobs.find((candidate) => candidate.id === jobId);
      if (!job || !isJobPayReady(job)) return current;
      const date = todayIso();
      const note = `Manually marked as applied by you on ${date}. JobPilot did not submit anything.`;
      const existing = current.applications.find((application) => application.jobId === jobId);
      if (existing) {
        return {
          ...current,
          applications: current.applications.map((application) =>
            application.jobId === jobId
              ? {
                  ...application,
                  stage: "applied",
                  stageDate: date,
                  notes: application.notes.trim() ? `${application.notes.trim()}\n${note}` : note,
                }
              : application,
          ),
        };
      }
      const created: ApplicationRecord = {
        id: nextLocalId("local-application"),
        jobId,
        stage: "applied",
        stageDate: date,
        notes: note,
        checklist: [],
        resumeChangeNotes: "",
        isSample: job.isSample,
      };
      return { ...current, applications: [created, ...current.applications] };
    });
  }, []);

  const searching = useRef(false);
  const discover = useCallback(async () => {
    if (searching.current) return;
    searching.current = true;
    setSearchState("searching");
    setSearchMessage("Checking Bangalore listings for technical roles above ₹15 LPA…");
    const result = await backendApi.discover(workspace.profile);
    searching.current = false;
    if (!result.ok) {
      setSearchState("error");
      setSearchMessage(result.message);
      return;
    }
    const { jobs: matches, sources } = result.data;
    setWorkspace(current => {
      const keep = current.applications.map(item => item.jobId);
      if (current.selectedJobId) keep.push(current.selectedJobId);
      const refreshed = new Set(matches.map(job => job.id));
      const now = Date.now();
      const jobs = mergeJobs(current.jobs.filter(job => !job.expiresAt || job.expiresAt > now), keep, matches, []).map(job => {
        if (!job.id.startsWith("local-role-") && !refreshed.has(job.id)) return { ...job, unavailable: true };
        return withLocalMatch(job, current.profile);
      });
      const available = jobs.filter(job => !job.unavailable && isBangaloreJob(job));
      return { ...current, jobs, selectedJobId: available.some(job => job.id === current.selectedJobId) ? current.selectedJobId : available.find(automaticMatch)?.id || "" };
    });
    setSearchMeta({ query: "", location: "Bangalore", sources, networkReceiptNote: "", excludedCount: 0 });
    const count = matches.filter(automaticMatch).length;
    const higher = matches.filter(job => job.experienceGap).length;
    const review = matches.length - count - higher;
    setSearchMessage(matches.length ? count + (count === 1 ? " Bangalore match found." : " Bangalore matches found.") +
      (review ? " Check experience for " + review + (review === 1 ? " role." : " roles.") : "") +
      (higher ? " " + higher + (higher === 1 ? " role requires" : " roles require") + " more experience." : "")
      : "No Bangalore technical roles with a verified minimum above ₹15 LPA in the available feeds.");
    setSearchState("done");
  }, [workspace.profile]);

  const loaded = useRef(false);
  const shouldDiscover = !!workspace.profile.resumeName || activeView === "jobs";
  useEffect(() => {
    if (!shouldDiscover) return;
    if (!loaded.current) {
      loaded.current = true;
      void discover();
    }
    const timer = window.setInterval(() => { void discover(); }, 3600000);
    return () => window.clearInterval(timer);
  }, [discover, shouldDiscover]);

  const selected = workspace.jobs.find(job => job.id === workspace.selectedJobId);
  useEffect(() => {
    if (studio.generated && (!selected || draftSourceKey(workspace.profile, selected) !== studio.generated.sourceKey)) {
      changeStudio(originalStudio(workspace.resumeTex));
    }
  }, [selected, studio.generated, workspace.profile, workspace.resumeTex, changeStudio, originalStudio]);

  const extractJob = useCallback(
    async (url: string) => {
      setExtracting(true);
      setExtractMessage("Asking the local server to read that job page…");
      const result = await backendApi.extractJob(url, workspace.profile);
      setExtracting(false);
      if (!result.ok) {
        setExtractMessage(result.message);
        return null;
      }
      const id = addJob(result.data);
      const saved: JobListing = { ...result.data, id };
      setExtractMessage(
        result.data.pay
          ? `Imported “${result.data.title}” at ${result.data.company}. Pay status: ${result.data.pay.label}.`
          : `Imported “${result.data.title}” at ${result.data.company}. Review the pay details before proceeding.`,
      );
      return saved;
    },
    [addJob, workspace.profile],
  );

  const compileResume = useCallback(async (input: CompileInput) => {
    const job = workspace.jobs.find(item => item.id === workspace.selectedJobId);
    if (!studio.reviewed || !job || !isJobPayReady(job) || input.paper !== studio.paper ||
        input.source !== (studio.generated?.draft.latex ?? workspace.resumeTex) ||
        (studio.generated && studio.generated.draft.jobId !== job.id)) {
      return failedCompile("Review the selected job and current source first.", "REVIEW_REQUIRED");
    }
    compileGeneration.current += 1;
    const generation = compileGeneration.current;
    setCompiling(true);
    setLatestCompile(null);
    const compile = async (source: string) => {
      if (compileGeneration.current !== generation) return failedCompile("The source changed.", "STALE_COMPILE");
      const result = await backendApi.compileResume({ ...input, source });
      return result.ok ? result.data : failedCompile(result.message, result.code ?? "COMPILE_UNAVAILABLE");
    };
    const generated = studio.generated;
    const fitted = generated && !generated.edited
      ? await fitOnePage(generated.draft, compile, generated.dropped)
      : { source: input.source, proof: await compile(input.source), dropped: [] };
    if (compileGeneration.current !== generation) return failedCompile("The reviewed source changed.", "STALE_COMPILE");
    setCompiling(false);
    if (generated && fitted.source !== input.source) {
      setStudio({ ...studio, reviewed: false, prepared: true, generated: {
        ...generated, dropped: fitted.dropped, draft: { ...generated.draft, latex: fitted.source },
      } });
    }
    setLatestCompile(fitted.proof);
    return fitted.proof;
  }, [studio, workspace]);

  const prepareJob = useCallback(async (job: JobListing) => {
    if (!qualifyingJob(job) || !hasResumeFacts(workspace.profile) || workspace.selectedJobId !== job.id) return;
    const paper = originalStudio(workspace.resumeTex).paper;
    const draft = generateTailoredDraft(workspace.profile, job, paper, workspace.resumeTex);
    const generated = { draft, sourceKey: draftSourceKey(workspace.profile, job), dropped: [], edited: false };
    changeStudio({ paper, generated, reviewed: false, prepared: true });
    const generation = compileGeneration.current;
    setCompiling(true);
    const fitted = await fitOnePage(draft, async source => {
      if (compileGeneration.current !== generation) return failedCompile("The source changed.", "STALE_COMPILE");
      const result = await backendApi.compileResume({ source, paper, engine: "html" });
      return result.ok ? result.data : failedCompile(result.message, result.code ?? "COMPILE_UNAVAILABLE");
    });
    if (compileGeneration.current !== generation) return;
    setCompiling(false);
    setStudio({ paper, reviewed: false, prepared: true, generated: {
      ...generated, dropped: fitted.dropped, draft: { ...draft, latex: fitted.source },
    } });
    setLatestCompile(fitted.proof);
  }, [changeStudio, originalStudio, workspace.profile, workspace.resumeTex, workspace.selectedJobId]);

  const value: JobPilotContextValue = {
    studio, changeStudio, manualJob, discover, prepareJob,
    workspace,
    storageAvailable,
    activeView,
    setActiveView,
    updateProfile,
    updateResume,
    selectJob,
    addJob,
    updateJob,
    ensureApplication,
    updateApplication,
    markPayReviewed,
    markAppliedByUser,
    backendState,
    backendStatus,
    backendMessage,
    refreshBackendStatus,
    searchState,
    searchMessage,
    searchMeta,
    extracting,
    extractMessage,
    extractJob,
    latestCompile,
    compiling,
    compileResume,
  };

  return <JobPilotContext.Provider value={value}>{children}</JobPilotContext.Provider>;
}

export function useJobPilot() {
  const context = useContext(JobPilotContext);
  if (!context) throw new Error("useJobPilot must be used inside JobPilotProvider");
  return context;
}
