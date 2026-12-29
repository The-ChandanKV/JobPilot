import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { JobPilotProvider } from "@/components/jobpilot/provider";
import { ApplicationPage } from "@/components/jobpilot/application";
import { ResumeStudioPage } from "@/components/jobpilot/resume";
import { TrackerPage } from "@/components/jobpilot/tracker";
import { localJobPilotService } from "@/lib/jobpilot-service";
import { sampleWorkspace } from "@/lib/jobpilot-mock";
import type { JobListing, PayStatus } from "@/lib/jobpilot-types";

vi.mock("@tanstack/react-router", () => ({
  useNavigate: () => vi.fn(),
  useRouterState: () => "/resume",
}));

function role(status: PayStatus): JobListing {
  const sample = sampleWorkspace.jobs[0];
  if (!sample) throw new Error("Missing synthetic role");
  return {
    ...sample, id: status, isSample: false, applicationUrl: "https://employer.example.test/jobs/42",
    pay: {
      status, thresholdLpa: 15, thresholdInr: 1500000, reviewed: false,
      canProceed: status === "eligible", decision: "auto", confidence: "high",
      label: "Test", tone: "test", summary: "Synthetic pay evidence", excludedByRule: status === "ineligible",
      reviewRequired: status !== "eligible", assumptions: [], evidence: [], ambiguities: [],
      posted: { text: status === "eligible" ? "18 LPA" : "", source: "test", sourceLabel: "Fixture" },
      converted: status === "eligible" ? { currency: "INR", rate: 1, lowLpa: 18, highLpa: 18, centralLowLpa: 18, centralHighLpa: 18 } : null,
    },
  };
}

const pdf = { ok: true, pageCountKnown: true, pages: 1, onePage: true, downloadAllowed: true, pdfBase64: "JVBERi0xLjcK" };

function setup(status: PayStatus, compile: () => Promise<Response> = async () => Response.json(pdf)) {
  // Node 26 may expose an unavailable host localStorage in the jsdom global.
  const store = new Map<string, string>();
  vi.stubGlobal("localStorage", {
    getItem: (key: string) => store.get(key) ?? null,
    setItem: (key: string, value: string) => store.set(key, value),
  });
  localJobPilotService.save({ ...sampleWorkspace, applications: [], selectedJobId: status,
    jobs: [role(status), role("unknown")], resumeTex: "Synthetic original" });
  vi.stubGlobal("fetch", async (path: string) => {
    if (path === "/api/status") return Response.json({ ok: true, pdf: {}, frontend: {}, extension: {}, payRule: {}, limits: {} });
    if (path === "/api/resume/compile") return compile();
    throw new Error("Unexpected network request");
  });
  return render(<JobPilotProvider><ResumeStudioPage /><ApplicationPage /><TrackerPage /></JobPilotProvider>);
}

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const button = (name: string) => screen.getByRole("button", { name });
const review = () => fireEvent.click(screen.getByLabelText(/I reviewed this source/));
const compile = async () => {
  await waitFor(() => expect(button("Compile & verify page count")).toBeEnabled());
  fireEvent.click(button("Compile & verify page count"));
};

it("blocks known low pay, including direct visits to the resume and application views", async () => {
  setup("ineligible");
  expect(button("Generate tailored draft")).toBeDisabled();
  expect(button("Save to tracker")).toBeDisabled();
  expect(screen.queryByText(/Continue with unverified/)).toBeNull();
  expect(screen.queryByRole("link")).toBeNull();
  await waitFor(() => expect(screen.queryByText(/compilation is unavailable/)).toBeNull());
});

it("keeps ambiguous pay unverified, preserves the original and records application only on confirmation", async () => {
  setup("uncertain");
  fireEvent.click(screen.getByText(/Continue with unverified pay/));
  expect(screen.getByText(/Unverified · reviewed/)).toBeVisible();
  fireEvent.click(button("Generate tailored draft"));
  expect(localJobPilotService.load().resumeTex).toBe("Synthetic original");
  expect(button("Compile & verify page count")).toBeDisabled();
  review();
  await compile();
  await screen.findByText("Download verified one-page PDF");
  expect(screen.queryByRole("link")).toBeNull();
  fireEvent.click(screen.getByLabelText(/I checked my downloaded PDF/));
  const link = screen.getByRole("link", { name: "Open posting" });
  expect(link).toHaveAttribute("href", "https://employer.example.test/jobs/42");
  expect(link).toHaveAttribute("rel", "noopener noreferrer");
  fireEvent.click(button("Save to tracker"));
  expect(localJobPilotService.load().applications[0]?.stage).toBe("saved");
  fireEvent.click(button("Mark applied manually"));
  expect(localJobPilotService.load().applications[0]?.stage).toBe("saved");
  fireEvent.click(button("I submitted on the employer site"));
  expect(localJobPilotService.load().applications[0]?.stage).toBe("applied");
  fireEvent.click(button("Return to original"));
  expect(screen.getByLabelText("Resume LaTeX source")).toHaveValue("Synthetic original");
  expect(screen.queryByRole("link")).toBeNull();
});

it("discards a late compile after edits and resets approval on paper and job changes", async () => {
  let finish: (response: Response) => void;
  const pending = new Promise<Response>(resolve => { finish = resolve; });
  setup("eligible", () => pending);
  review();
  await compile();
  fireEvent.change(screen.getByLabelText("Resume LaTeX source"), { target: { value: "Revised source" } });
  await act(async () => { finish(Response.json(pdf)); await pending; });
  expect(screen.queryByText("Download verified one-page PDF")).toBeNull();
  expect(screen.getByLabelText(/I reviewed this source/)).not.toBeChecked();
  review();
  fireEvent.change(screen.getByLabelText("Paper size"), { target: { value: "a4" } });
  expect(screen.getByLabelText(/I reviewed this source/)).not.toBeChecked();
  review();
  fireEvent.change(screen.getByLabelText("Job to tailor for"), { target: { value: "unknown" } });
  expect(button("Generate tailored draft")).toBeDisabled();
  expect(screen.queryByRole("link")).toBeNull();
});
