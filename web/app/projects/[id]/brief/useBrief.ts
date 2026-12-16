"use client";
// One brief shared by the Needs, Floors and Budget-and-style steps (Phase 6). ProjectShell holds
// it, so moving between the three steps keeps unsaved changes. After each change the server's
// room list is fetched again (0.3 s pause), so the page always shows the server's answer.

import { useCallback, useEffect, useRef, useState } from "react";

import { ApiError } from "@/lib/api";
import {
  loadBrief, previewRooms, readText, saveBrief,
  type Brief, type BriefAnswer, type Question,
} from "@/lib/phase6/brief";

export type BriefState = ReturnType<typeof useBrief>;

export function useBrief(projectId: string, active: boolean) {
  const [answer, setAnswer] = useState<BriefAnswer | null>(null);
  const [brief, setBrief] = useState<Brief | null>(null);
  const [dirty, setDirty] = useState(false);
  const [busy, setBusy] = useState<"" | "load" | "save" | "read">("");
  const [error, setError] = useState<string | null>(null);
  const [status, setStatus] = useState("");
  const [questions, setQuestions] = useState<Question[]>([]);
  const [warnings, setWarnings] = useState<string[]>([]);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const seq = useRef(0);

  const reload = useCallback(() => {
    setBusy("load");
    loadBrief(projectId)
      .then((a) => { setAnswer(a); setBrief(a.brief); setDirty(false); setError(null); })
      .catch((e) => setError(e.message))
      .finally(() => setBusy(""));
  }, [projectId]);

  // Load when a brief step is opened, unless there are unsaved changes (the plot may have changed).
  useEffect(() => {
    if (active && !dirty) reload();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [active, reload]);

  const preview = useCallback((b: Brief) => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = setTimeout(() => {
      const mine = ++seq.current;
      previewRooms(projectId, b)
        .then((a) => { if (mine === seq.current) { setAnswer(a); setError(null); } })
        .catch((e) => { if (mine === seq.current) setError(e instanceof ApiError ? e.message : String(e)); });
    }, 300);
  }, [projectId]);

  const update = useCallback((next: Brief | ((b: Brief) => Brief)) => {
    setBrief((cur) => {
      if (!cur) return cur;
      const b = typeof next === "function" ? next(cur) : next;
      preview(b);
      return b;
    });
    setDirty(true);
    setStatus("");
  }, [preview]);

  const save = useCallback(async () => {
    if (!brief) return;
    setBusy("save");
    setError(null);
    try {
      const a = await saveBrief(projectId, brief);
      setAnswer(a);
      setBrief(a.brief);
      setDirty(false);
      setStatus("Saved");
    } catch (e) {
      setError(e instanceof ApiError ? e.message : String(e));
    } finally {
      setBusy("");
    }
  }, [brief, projectId]);

  const fillFromText = useCallback(async (text: string) => {
    setBusy("read");
    setError(null);
    try {
      const a = await readText(projectId, text, brief);
      setAnswer(a);
      setBrief(a.brief);
      setQuestions(a.questions);
      setWarnings(a.warnings);
      setDirty(true);
      setStatus(a.method === "llm" ? "Filled by the AI reader. Check every field, then save." : "Filled from your text. Check every field, then save.");
    } catch (e) {
      setError(e instanceof ApiError ? e.message : String(e));
    } finally {
      setBusy("");
    }
  }, [brief, projectId]);

  return { answer, brief, dirty, busy, error, status, questions, warnings, update, save, reload, fillFromText, setError };
}
