// Phase 7: the printable structure sheet. /projects/<id>/structure-sheet shows the last saved
// structure (the Structure step saves it when you press "Open structure sheet").
import SheetView from "./SheetView";

export const metadata = { title: "Structure sheet · Plotwise" };

export default function StructureSheetPage() {
  return <SheetView />;
}
