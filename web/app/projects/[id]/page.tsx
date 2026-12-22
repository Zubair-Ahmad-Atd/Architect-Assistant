// Project page: the shell with the step rail. The shell is a client component; Suspense lets it
// read the project id from the URL whether or not cacheComponents is on in next.config.ts.
import { Suspense } from "react";

import ProjectShell from "./ProjectShell";

export const metadata = { title: "Project · Plotwise" };

export default function ProjectPage() {
  return (
    <Suspense fallback={null}>
      <ProjectShell />
    </Suspense>
  );
}
