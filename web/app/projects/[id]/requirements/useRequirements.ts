"use client";
// One set of requirements shared by the three steps (Floors and uses, Spaces, People and machines).
// ProjectShell holds it, so moving between the steps keeps unsaved changes. After each change the
// server's summary is fetched again (0.4 s pause), so totals and notes always come from the server.

import { useCallback, useEffect, useRef, useState } from "react";

import { ApiError } from "@/lib/api";
import {
  loadCatalogue, loadRequirements, previewSummary, saveRequirements,
  type Answer, type Catalogue, type Requirements,
} from "@/lib/requirements/requirements";

export type ReqState = ReturnType<typeof useRequirements>;

export function useRequirements(projectId: string, active: boolean) {
  const [catalogue, setCatalogue] = useState<Catalogue | null>(null);
  const [answer, setAnswer] = useState<Answer | null>(null);
  const [req, setReq] = useState<Requirements | null>(null);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState<"" | "load" | "save">("");
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState("");
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const seq = useRef(0);

  const reload = useCallback(() => {
    setBusy("load");
    Promise.all([loadCatalogue(), loadRequirements(projectId)])
      .then(([c, a]) => { setCatalogue(c); setAnswer(a); setReq(a.requirements); setDirty(false); setError(null); })
      .catch((e) => setError(e instanceof ApiError ? e.message : String(e)))
      .finally(() => setBusy(""));
  }, [projectId]);

  useEffect(() => {
    if (active && !dirty) reload();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, reload]);

  const preview = useCallback((r: Requirements) => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      const mine = ++seq.current;
      previewSummary(projectId, r)
        .then((a) => { if (mine === seq.current) { setAnswer((cur) => ({ ...a, saved_at: cur?.saved_at ?? null })); setError(null); } })
        .catch((e) => { if (mine === seq.current) setError(e instanceof ApiError ? e.message : String(e)); });
    }, 400);
  }, [projectId]);

  const update = useCallback((next: Requirements | ((r: Requirements) => Requirements)) => {
    setReq((cur) => {
      if (!cur) return cur;
      const r = typeof next === "function" ? next(cur) : next;
      preview(r);
      return r;
    });
    setDirty(true);
    setStatus("");
  }, [preview]);

  /** Save; true when it worked (Generate saves first and stops if this fails). */
  const save = useCallback(async (): Promise<boolean> => {
    if (!req) return false;
    setBusy("save");
    setError(null);
    try {
      const a = await saveRequirements(projectId, req);
      setAnswer(a);
      setReq(a.requirements);
      setDirty(false);
      setStatus("Saved");
      return true;
    } catch (e) {
      setError(e instanceof ApiError ? e.message : String(e));
      return false;
    } finally {
      setBusy("");
    }
  }, [req, projectId]);

  return { catalogue, answer, req, dirty, busy, error, status, update, save, reload, setStatus };
}
