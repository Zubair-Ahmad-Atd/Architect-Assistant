"use client";
// Phase 6, step 8: budget, modern or traditional, and a photo upload with its style tags.
// Tags read from the photo are shown as chips; the user changes any that are wrong and ticks
// "these tags are right" before saving. The budget is saved now; Phase 8 ranks plan options by
// it and Phase 14 checks the cost estimate against it.

import { useEffect, useRef, useState } from "react";

import { ApiError, api } from "@/lib/api";
import {
  PHOTO_ACCEPT, applyTags, parseRupees, readPhoto, rupeesInWords, saveProblems, toggle, uploadPhoto,
  type StyleName,
} from "@/lib/phase6/brief";
import SaveBar from "./SaveBar";
import type { BriefState } from "./useBrief";
import styles from "./brief.module.css";

const SWATCH: Record<string, string> = {
  white: "#f5f5f2", cream: "#eee4c8", beige: "#d6c4a0", grey: "#8c8c8c", black: "#191919", brown: "#6e4b2d",
  terracotta: "#be643c", red: "#b42323", blue: "#325aaa", green: "#46823c", yellow: "#e6c832",
};

export default function BudgetStyleStep({ state, projectId }: { state: BriefState; projectId: string }) {
  const { answer, brief, update } = state;
  const [budgetText, setBudgetText] = useState("");
  const [preview, setPreview] = useState<string | null>(null);
  const [photoMsg, setPhotoMsg] = useState<string | null>(null);
  const [reading, setReading] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (brief && budgetText === "" && brief.budget_pkr) setBudgetText(String(brief.budget_pkr));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [brief?.budget_pkr]);
  useEffect(() => () => { if (preview) URL.revokeObjectURL(preview); }, [preview]);

  if (!brief || !answer) return <p className={styles.muted}>{state.error ?? "Loading…"}</p>;
  const s = brief.style;
  const setStyle = (patch: Partial<typeof s>) => update((b) => ({ ...b, style: { ...b.style, ...patch } }));
  // Changing a tag that came from the photo means the user is checking it; they still tick confirm.
  const setTag = (patch: Partial<typeof s>) => setStyle({ ...patch, tags_confirmed: false });
  const typed = parseRupees(budgetText);

  async function onPhoto(f: File | undefined) {
    if (!f) return;
    setReading(true);
    setPhotoMsg(null);
    state.setError(null);
    try {
      const up = await uploadPhoto(projectId, f);
      setPreview(URL.createObjectURL(f));
      const r = await readPhoto(projectId, up.id);
      update((b) => ({ ...b, style: applyTags(b.style, up.id, r.tags) }));
      setPhotoMsg(r.message);
    } catch (e) {
      state.setError(e instanceof ApiError ? e.message : String(e));
    } finally {
      setReading(false);
      if (input.current) input.current.value = "";
    }
  }

  async function openSaved() {
    if (!s.photo_file_id) return;
    try {
      const { url } = await api<{ url: string }>(`/api/files/${s.photo_file_id}/link`);
      window.open(url, "_blank", "noopener");
    } catch (e) {
      state.setError(e instanceof ApiError ? e.message : String(e));
    }
  }

  return (
    <div className={styles.wrap}>
      <section className={styles.card} aria-labelledby="budget-h">
        <h3 id="budget-h">Budget</h3>
        <label className={styles.field}>Total budget in rupees (you can type “3 crore” or “75 lakh”)
          <input inputMode="decimal" value={budgetText} placeholder="e.g. 3 crore"
            onChange={(e) => {
              setBudgetText(e.target.value);
              const v = parseRupees(e.target.value);
              update((b) => ({ ...b, budget_pkr: e.target.value.trim() === "" ? null : v }));
            }} />
        </label>
        {budgetText.trim() !== "" && typed == null && <p className={styles.warn}>Type a number, for example 30000000 or 3 crore.</p>}
        {brief.budget_pkr != null && (
          <p className={styles.notice}>Rs {brief.budget_pkr.toLocaleString("en-PK")} ({rupeesInWords(brief.budget_pkr)})</p>
        )}
        <p className={styles.muted}>Saved now. Later it is used to rank plan options (Phase 8) and to check the cost estimate (Phase 14).</p>
      </section>

      <section className={styles.card} aria-labelledby="style-h">
        <h3 id="style-h">Style</h3>
        <div className={styles.choice} role="radiogroup" aria-label="Style">
          {(Object.keys(answer.options.styles) as StyleName[]).map((k) => (
            <button key={k} type="button" role="radio" aria-checked={s.style === k}
              className={`${styles.tab} ${s.style === k ? styles.tabOn : ""}`}
              onClick={() => setTag({ style: k })}>{answer.options.styles[k]}</button>
          ))}
        </div>

        <div className={styles.drop}
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => { e.preventDefault(); onPhoto(e.dataTransfer.files[0]); }}>
          <p style={{ margin: "0 0 8px" }}>A photo of a house front you like (optional)</p>
          <button type="button" className={styles.btn} disabled={reading} onClick={() => input.current?.click()}>
            {reading ? "Reading the photo…" : "Choose a photo"}
          </button>
          <input ref={input} type="file" accept={PHOTO_ACCEPT} hidden onChange={(e) => onPhoto(e.target.files?.[0])} />
          <p className={styles.muted} style={{ margin: "8px 0 0" }}>JPG or PNG, up to 10 MB. Kept private.</p>
        </div>
        {preview && <img src={preview} alt="Your style photo" className={styles.photo} />}
        {!preview && s.photo_file_id && (
          <div className={styles.row}>
            <span>Photo saved.</span>
            <button type="button" className={styles.btn} onClick={openSaved}>Open</button>
          </div>
        )}
        {photoMsg && <p className={styles.notice} role="status">{photoMsg}</p>}

        <div>
          <span className={styles.counterLabel}>Materials</span>
          <div className={styles.chips}>
            {answer.options.materials.map((m) => (
              <button key={m} type="button" aria-pressed={s.materials.includes(m)}
                className={`${styles.chip} ${s.materials.includes(m) ? styles.chipOn : ""}`}
                onClick={() => setTag({ materials: toggle(s.materials, m) })}>{m}</button>
            ))}
          </div>
        </div>
        <div>
          <span className={styles.counterLabel}>Colours</span>
          <div className={styles.chips}>
            {answer.options.colours.map((c) => (
              <button key={c} type="button" aria-pressed={s.colours.includes(c)}
                className={`${styles.chip} ${s.colours.includes(c) ? styles.chipOn : ""}`}
                onClick={() => setTag({ colours: toggle(s.colours, c) })}>
                <span className={styles.swatch} style={{ background: SWATCH[c] }} aria-hidden /> {c}
              </button>
            ))}
          </div>
        </div>
        {s.tags_from_photo && (
          <label className={`${styles.check} ${styles.confirm}`}>
            <input type="checkbox" checked={s.tags_confirmed} onChange={(e) => setStyle({ tags_confirmed: e.target.checked })} />
            These style tags are right
          </label>
        )}
      </section>

      <SaveBar state={state} problems={saveProblems(brief, answer.floor_limit)} />
    </div>
  );
}
