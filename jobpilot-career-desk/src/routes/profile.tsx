import { createRoute } from "@tanstack/react-router";
import { Route as parent } from "./__root";

import { ProfilePage } from "@/components/jobpilot/profile";
import { pageHead } from "@/lib/page-head";

export const Route = createRoute({
  getParentRoute: () => parent,
  path: "/profile",
  head: () => pageHead("Profile", "Import your resume and LaTeX template locally."),
  component: ProfilePage,
});
