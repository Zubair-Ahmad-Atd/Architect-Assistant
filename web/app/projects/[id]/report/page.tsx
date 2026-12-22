// Phase 5: the printable rules report. /projects/<id>/report saves a new stamped report;
// /projects/<id>/report?check=<report id> shows one saved earlier.
import { Suspense } from "react";

import ReportView from "./ReportView";

export const metadata = { title: "Rules report · Plotwise" };

export default function ReportPage() {
  return (
    <Suspense fallback={null}>
      <ReportView />
    </Suspense>
  );
}
