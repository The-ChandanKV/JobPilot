import { createRoute } from "@tanstack/react-router";
import { Route as parent } from "./__root";

import { ResumeStudioPage } from "@/components/jobpilot/resume";
import { pageHead } from "@/lib/page-head";

export const Route = createRoute({
  getParentRoute: () => parent,
  path: "/resume",
  head: () => pageHead("Resume studio", "Review LaTeX and verify the PDF page count."),
  component: ResumeStudioPage,
});
