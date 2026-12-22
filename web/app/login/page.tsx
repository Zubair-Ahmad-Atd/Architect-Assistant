"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { login } from "@/lib/api";
import { Logo } from "@/lib/ui/Icon";
import styles from "../auth.module.css";

export default function LoginPage() {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    setBusy(true);
    setError(null);
    try {
      await login(String(f.get("email")), String(f.get("password")));
      router.push("/projects");
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setBusy(false);
    }
  }

  return (
    <main className={styles.page}>
      <div className={styles.card}>
        <div className={styles.brand}><Logo size={24} /> Plotwise</div>
        <h1>Log in</h1>
        <p className={styles.sub}>From plot to plan, in minutes.</p>
        <form className={styles.form} onSubmit={onSubmit}>
          <label>Email<input name="email" type="email" autoComplete="email" required /></label>
          <label>Password<input name="password" type="password" autoComplete="current-password" required /></label>
          {error && <p className={styles.error} role="alert">{error}</p>}
          <button className={styles.button} disabled={busy}>{busy ? "Logging in…" : "Log in"}</button>
        </form>
        <p className={styles.foot}>No account? <Link href="/signup">Sign up</Link></p>
      </div>
    </main>
  );
}
