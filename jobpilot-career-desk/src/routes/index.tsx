import { createRoute } from "@tanstack/react-router";
import { Route as parent } from "./__root";

import { OverviewPage } from "@/components/jobpilot/overview";
import { pageHead } from "@/lib/page-head";

export const Route = createRoute({
  getParentRoute: () => parent,
  path: "/",
  head: () => pageHead("Overview", "A clear, local-first view of your job search workspace."),
  component: OverviewPage,
});
