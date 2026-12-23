"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";

import { api, jsonBody, logout, type Project } from "@/lib/api";
import Icon, { Logo, timeAgo, type IconName } from "@/lib/ui/Icon";
import { useUser } from "@/lib/useUser";
import styles from "./projects.module.css";

// Quick starts under the "new project" box. Clicking one fills in a name you can still change.
const STARTERS: { label: string; name: string; icon: IconName; color: string }[] = [
  { label: "House", name: "House on 120 sq yd plot", icon: "home", color: "#d9822b" },
  { label: "Clinic", name: "Clinic with flats above", icon: "clinic", color: "#12805c" },
  { label: "Office", name: "Office building", icon: "office", color: "#2457e6" },
  { label: "Flats", name: "Flats, ground plus three", icon: "flats", color: "#8b5cf6" },
  { label: "Shops", name: "Shops on ground floor", icon: "shop", color: "#0e8a9a" },
];

export default function MyProjectsPage() {
  const router = useRouter();
  const user = useUser();
  const [projects, setProjects] = useState<Project[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [name, setName] = useState("");
  const [query, setQuery] = useState("");
  const [menu, setMenu] = useState<string | null>(null); // which card's "…" menu is open, or "user"/"bell"
  const nameRef = useRef<HTMLTextAreaElement>(null);

  const load = useCallback(() => {
    api<Project[]>("/api/projects").then(setProjects).catch((e) => setError(e.message));
  }, []);

  useEffect(() => {
    if (user) load();
  }, [user, load]);

  // Close any open menu on a click elsewhere or Esc.
  useEffect(() => {
    if (!menu) return;
    const close = () => setMenu(null);
    const key = (e: KeyboardEvent) => e.key === "Escape" && close();
    window.addEventListener("click", close);
    window.addEventListener("keydown", key);
    return () => { window.removeEventListener("click", close); window.removeEventListener("keydown", key); };
  }, [menu]);

  async function create() {
    const n = name.trim();
    if (!n || busy) return;
    setBusy(true);
    try {
      const p = await api<Project>("/api/projects", { method: "POST", ...jsonBody({ name: n }) });
      router.push(`/projects/${p.id}`);
    } catch (err) {
      setError(err instanceof Error ? err.message : String(err));
      setBusy(false);
    }
  }

  async function remove(p: Project) {
    setMenu(null);
    if (!window.confirm(`Delete "${p.name}"? This cannot be undone.`)) return;
    await api(`/api/projects/${p.id}`, { method: "DELETE" }).catch((e) => setError(e.message));
    load();
  }

  async function onLogout() {
    await logout().catch(() => undefined);
    router.replace("/login");
  }

  function pick(starter: string) {
    setName(starter);
    nameRef.current?.focus();
  }

  const who = user?.email.split("@")[0].replace(/[._-]+/g, " ") ?? "";
  const shown = (projects ?? []).filter((p) => p.name.toLowerCase().includes(query.trim().toLowerCase()));

  return (
    <div className={styles.page}>
      <aside className={styles.side}>
        <div className={styles.sideTop}>
          <Link href="/projects" className={styles.brand} aria-label="Plotwise home">
            <Logo size={24} />
            <span>Plotwise</span>
          </Link>
          <div className={styles.iconRow}>
            <div className={styles.pop}>
              <button type="button" className={styles.iconBtn} aria-label="Notifications"
                onClick={(e) => { e.stopPropagation(); setMenu(menu === "bell" ? null : "bell"); }}>
                <Icon name="bell" size={19} />
              </button>
              {menu === "bell" && <div className={styles.menu} role="status">No new notifications.</div>}
            </div>
            <div className={styles.pop}>
              <button type="button" className={styles.iconBtn} aria-label="Account" aria-expanded={menu === "user"}
                onClick={(e) => { e.stopPropagation(); setMenu(menu === "user" ? null : "user"); }}>
                <Icon name="user" size={19} />
              </button>
              {menu === "user" && (
                <div className={styles.menu} role="menu">
                  <div className={styles.menuWho}>{user?.email}</div>
                  <button type="button" role="menuitem" className={styles.menuItem} onClick={onLogout}>
                    <Icon name="logout" size={18} /> Log out
                  </button>
                </div>
              )}
            </div>
          </div>
        </div>

        <label className={styles.search}>
          <Icon name="search" size={16} />
          <input type="search" placeholder="Search projects" value={query} onChange={(e) => setQuery(e.target.value)} />
        </label>

        <p className={styles.workspace}>{who ? `${who}'s workspace` : "Workspace"}</p>
        <nav className={styles.nav} aria-label="Main">
          <Link href="/projects" className={`${styles.navItem} ${styles.navOn}`} aria-current="page">
            <Icon name="home" size={18} /> Home
          </Link>
          <Link href="/rules" className={styles.navItem}>
            <Icon name="book" size={18} /> City rules <span className={styles.tag}>Karachi</span>
          </Link>
        </nav>

        <div className={styles.promo}>
          <span className={styles.tag}>KBTPR 2002</span>
          <p className={styles.promoTitle}>Every plan, checked</p>
          <p className={styles.promoText}>Setbacks, FAR, height and room sizes are checked after every change you make.</p>
          <Link href="/rules" className={styles.promoLink}>See the rules</Link>
        </div>
      </aside>

      <main className={styles.main}>
        <header className={styles.head}>
          <h1>Home</h1>
          <button type="button" className={styles.primary} onClick={() => nameRef.current?.focus()}>
            <Icon name="plus" size={16} /> New project
          </button>
        </header>

        <h2 className={styles.hero}>What would you like to plan today?</h2>

        <form className={styles.compose} onSubmit={(e) => { e.preventDefault(); create(); }}>
          <textarea
            ref={nameRef} name="name" rows={2} maxLength={200} value={name}
            placeholder="Name your project and start planning it, e.g. House on a 120 sq yd plot in Gulshan…"
            aria-label="New project name"
            onChange={(e) => setName(e.target.value)}
            onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); create(); } }}
          />
          <div className={styles.composeBar}>
            <span className={styles.composeHint}>
              <Icon name="plot" size={16} /> Next you draw the plot, then add floors and rooms
            </span>
            <button className={styles.send} disabled={!name.trim() || busy} aria-label="Create project">
              <Icon name="arrowUp" size={16} />
            </button>
          </div>
        </form>

        <div className={styles.chips}>
          {STARTERS.map((s) => (
            <button key={s.label} type="button" className={styles.chip} onClick={() => pick(s.name)}>
              <Icon name={s.icon} size={16} style={{ color: s.color }} /> {s.label}
            </button>
          ))}
        </div>

        {error && <p className={styles.error} role="alert">{error}</p>}

        <h2 className={styles.recent}>Recent projects</h2>
        {projects === null ? (
          <p className={styles.empty}>Loading…</p>
        ) : projects.length === 0 ? (
          <p className={styles.empty}>No projects yet. Give your first one a name above.</p>
        ) : shown.length === 0 ? (
          <p className={styles.empty}>No project matches “{query}”.</p>
        ) : (
          <ul className={styles.cards}>
            {shown.map((p) => (
              <li key={p.id} className={styles.card}>
                <Link href={`/projects/${p.id}`} className={styles.thumb} aria-label={`Open ${p.name}`}>
                  <svg viewBox="0 0 64 64" width="52" height="52" aria-hidden="true">
                    <path d="M14 46V18h36v28H30" fill="none" stroke="#9aa0ab" strokeWidth="3" strokeLinecap="round" strokeLinejoin="round" />
                    <path d="M30 46a16 16 0 0 1-16-16" fill="none" stroke="#9aa0ab" strokeWidth="2" strokeDasharray="3 4" strokeLinecap="round" />
                    <path d="M32 18v14h18" fill="none" stroke="#b5bac3" strokeWidth="2" strokeLinecap="round" />
                  </svg>
                </Link>
                <div className={styles.cardFoot}>
                  <Icon name="folder" className={styles.cardIcon} />
                  <Link href={`/projects/${p.id}`} className={styles.cardText}>
                    <span className={styles.cardName}>{p.name}</span>
                    <span className={styles.cardDate} title={new Date(p.updated_at).toLocaleString()}>
                      Edited {timeAgo(p.updated_at)}
                    </span>
                  </Link>
                  <div className={styles.pop}>
                    <button type="button" className={styles.iconBtn} aria-label={`More for ${p.name}`}
                      onClick={(e) => { e.stopPropagation(); setMenu(menu === p.id ? null : p.id); }}>
                      <Icon name="more" />
                    </button>
                    {menu === p.id && (
                      <div className={`${styles.menu} ${styles.menuUp}`} role="menu">
                        <button type="button" role="menuitem" className={`${styles.menuItem} ${styles.danger}`}
                          onClick={() => remove(p)}>
                          <Icon name="trash" size={18} /> Delete
                        </button>
                      </div>
                    )}
                  </div>
                </div>
              </li>
            ))}
          </ul>
        )}
      </main>
    </div>
  );
}
