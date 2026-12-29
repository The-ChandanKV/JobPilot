import { createRoute } from "@tanstack/react-router";
import { Route as parent } from "./__root";

import { TrackerPage } from "@/components/jobpilot/tracker";
import { pageHead } from "@/lib/page-head";

export const Route = createRoute({
  getParentRoute: () => parent,
  path: "/tracker",
  head: () => pageHead("Progress tracker", "Track your own application updates locally."),
  component: TrackerPage,
});
