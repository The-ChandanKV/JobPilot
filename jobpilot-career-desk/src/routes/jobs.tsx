import { createRoute } from "@tanstack/react-router";
import { Route as parent } from "./__root";

import { JobsPage } from "@/components/jobpilot/jobs";
import { pageHead } from "@/lib/page-head";

export const Route = createRoute({
  getParentRoute: () => parent,
  path: "/jobs",
  head: () => pageHead("Discover jobs", "Bangalore technical roles with posted pay above ₹15 LPA."),
  component: JobsPage,
});
