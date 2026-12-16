"use client";
import Link from "next/link";
import { useParams } from "next/navigation";
import { useEffect, useState } from "react";

import { api, type Project } from "@/lib/api";
import { loadPlan } from "@/lib/phase5/check";
import { fromServer, type Plan } from "@/lib/phase5/plan";
import { loadStructure, runStructure, type Structure } from "@/lib/phase7/structure";
import { useUser } from "@/lib/useUser";
import StructureSheet from "./StructureSheet";
import styles from "./sheet.module.css";

export default function SheetView() {
  const { id } = useParams<{ id: string }>();
  const user = useUser();
  const [project, setProject] = useState<Project | null>(null);
  const [s, setS] = useState<Structure | null>(null);
  const [plan, setPlan] = useState<Plan | null>(null);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!user) return;
    api<Project>(`/api/projects/${id}`).then(setProject).catch(() => {});
    loadPlan(id).then((p) => setPlan(fromServer(p.plan))).catch(() => {});
    loadStructure(id)
      .then((r) => r.structure ?? runStructure(id, { save: true }))     // nothing saved yet: work it out now
      .then(setS)
      .catch((e) => setError(e.message));
  }, [user, id]);

  if (error) return <main className={styles.screen}><p className={styles.error}>{error}</p><Link href={`/projects/${id}`}>Back</Link></main>;
  if (!s) return <main className={styles.screen}><p>Preparing the structure sheet…</p></main>;

  return (
    <main className={styles.screen}>
      <div className={styles.noPrint}>
        <Link href={`/projects/${id}`}>← Back to the project</Link>
        <button type="button" className={styles.print} onClick={() => window.print()}>Print</button>
      </div>
      <StructureSheet s={s} projectName={project?.name ?? ""} plan={plan} />
    </main>
  );
}
