// Rules review page: read-only list of every rule in the Karachi pack, for the architect.
// Server component: fetches from the FastAPI backend on the server, so no CORS setup is needed.
import RulesTable, { type RulePack } from "./RulesTable";

export const dynamic = "force-dynamic"; // always show the current YAML

const API_URL = process.env.API_URL ?? "http://127.0.0.1:8000";

export const metadata = { title: "Rules · Plotwise" };

export default async function RulesPage() {
  let pack: RulePack | null = null;
  let error: string | null = null;
  try {
    const res = await fetch(`${API_URL}/api/rules/karachi_sbca`, { cache: "no-store" });
    if (!res.ok) throw new Error(`API answered ${res.status}`);
    pack = (await res.json()) as RulePack;
  } catch (e) {
    error = e instanceof Error ? e.message : String(e);
  }

  if (!pack) {
    return (
      <main style={{ padding: 24, fontFamily: "system-ui, sans-serif" }}>
        <h1>Rules</h1>
        <p style={{ color: "#b42318" }}>
          Could not load rules from {API_URL}: {error}. Is the backend running on port 8000?
        </p>
      </main>
    );
  }
  return <RulesTable pack={pack} />;
}
