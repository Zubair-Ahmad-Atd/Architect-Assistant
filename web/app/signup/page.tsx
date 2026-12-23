"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useState } from "react";

import { api, jsonBody, login } from "@/lib/api";
import { Logo } from "@/lib/ui/Icon";
import styles from "../auth.module.css";

export default function SignupPage() {
  const router = useRouter();
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  async function onSubmit(e: React.FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const f = new FormData(e.currentTarget);
    const email = String(f.get("email"));
    const password = String(f.get("password"));
    if (password !== String(f.get("confirm"))) {
      setError("The two passwords are not the same.");
      return;
    }
    setBusy(true);
    setError(null);
    try {
      await api("/api/auth/register", { method: "POST", ...jsonBody({ email, password }) });
      await login(email, password); // sign straight in after sign-up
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
        <h1>Sign up</h1>
        <p className={styles.sub}>Make an account to save your building projects.</p>
        <form className={styles.form} onSubmit={onSubmit}>
          <label>Email<input name="email" type="email" autoComplete="email" required /></label>
          <label>
            Password <span className={styles.hint}>at least 8 characters</span>
            <input name="password" type="password" autoComplete="new-password" minLength={8} required />
          </label>
          <label>Password again<input name="confirm" type="password" autoComplete="new-password" minLength={8} required /></label>
          {error && <p className={styles.error} role="alert">{error}</p>}
          <button className={styles.button} disabled={busy}>{busy ? "Creating account…" : "Sign up"}</button>
        </form>
        <p className={styles.foot}>Have an account? <Link href="/login">Log in</Link></p>
      </div>
    </main>
  );
}
