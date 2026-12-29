import { Route as root } from "./routes/__root";
import { Route as overview } from "./routes/index";
import { Route as profile } from "./routes/profile";
import { Route as resume } from "./routes/resume";
import { Route as jobs } from "./routes/jobs";
import { Route as application } from "./routes/application";
import { Route as tracker } from "./routes/tracker";

// Keep all six route modules available to Vite and to the test router
// without relying on the scaffold's generated Start server manifest.
export const routeTree = root.addChildren([overview, profile, resume, jobs, application, tracker]);
