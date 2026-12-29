import { createRoute } from "@tanstack/react-router";
import { Route as parent } from "./__root";

import { ApplicationPage } from "@/components/jobpilot/application";
import { pageHead } from "@/lib/page-head";

export const Route = createRoute({
  getParentRoute: () => parent,
  path: "/application",
  head: () => pageHead("Application workspace", "Review pay evidence, your resume and the employer link."),
  component: ApplicationPage,
});
