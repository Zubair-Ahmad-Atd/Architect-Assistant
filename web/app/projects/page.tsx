"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";

import { api, jsonBody, logout, type Project } from "@/lib/api";
import { useUser } from "@/lib/useUser";
import styles from "./projects.module.css";

export default function MyProjectsPage() {
  const router = useRouter();
  const user = useUser();
  const [projects, setProjects] = useState<Project[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const load = useCallback(() => {
    api<Project[]>("/api/projects").then(setProjects).catch((e) => setError(e.message));
  }, []);

  useEffect(() => {
    if (user) load();
  }, [user, load]);

  async function create(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const form = e.currentTarget;
    const name = String(new FormData(form).get("name")).trim();
    if (!name) return;
    setBusy(true);
    try {
      const p = await api<Project>("/api/projects", { method: "POST", ...jsonBody({ name }) });
      router.push(`/projects/${p.id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setBusy(false);
    }
  }

  async function remove(p: Project) {
    if (!window.confirm(`Delete "${p.name}"? This cannot be undone.`)) return;
    await api(`/api/projects/${p.id}`, { method: "DELETE" }).catch((e) => setError(e.message));
    load();
  }

  async function onLogout() {
    await logout().catch(() => undefined);
    router.replace("/login");
  }

  return (
    <div className={styles.page}>
      <header className={styles.top}>
        <Link href="/projects" className={styles.brand}>Naqsha</Link>
        {user && (
          <div className={styles.who}>
            <span>{user.email}</span>
            <button className={styles.link} onClick={onLogout}>Log out</button>
          </div>
        )}
      </header>
      <main className={styles.main}>
        <h1>My projects</h1>
        <form className={styles.new} onSubmit={create}>
          <input name="name" placeholder="New project name, e.g. House on 120 sq yd plot" maxLength={200} required />
          <button className={styles.button} disabled={busy}>New project</button>
        </form>
        {error && <p className={styles.error} role="alert">{error}</p>}
        {projects === null ? (
          <p className={styles.empty}>Loading…</p>
        ) : projects.length === 0 ? (
          <p className={styles.empty}>No projects yet. Give your first one a name above.</p>
        ) : (
          <ul className={styles.list}>
            {projects.map((p) => (
              <li key={p.id} className={styles.item}>
                <Link href={`/projects/${p.id}`}>{p.name}</Link>
                <span className={styles.date}>Updated {new Date(p.updated_at).toLocaleString()}</span>
                <button className={styles.delete} onClick={() => remove(p)}>Delete</button>
              </li>
            ))}
          </ul>
        )}
      </main>
    </div>
  );
}
