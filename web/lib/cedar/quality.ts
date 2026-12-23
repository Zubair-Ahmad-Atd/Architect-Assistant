// The device hints set an initial budget only. Frame timings decide whether to
// spend it. Keep the actual layout, interaction targets and avatar in all modes.
export type Quality = "auto" | "light" | "high";

export function smallDevice(device: { hardwareConcurrency?: number; deviceMemory?: number }) {
  return (device.hardwareConcurrency || 8) <= 4 || (device.deviceMemory || 8) <= 4;
}

export function resolutionBudget(w: number, h: number, pixelRatio: number, light: boolean, software: boolean, inside: boolean) {
  const cap = software ? (inside ? 310000 : 680000) : light ? (inside ? 680000 : 1200000) : 3100000;
  const scale = Math.sqrt(cap / Math.max(w * h, 1));
  const high = Math.min(pixelRatio, inside ? 1.25 : 1.5, scale);
  return { high, low: Math.min(high, Math.max(0.32, high * 0.64)) };
}

export function frameBudget({low, high}: ReturnType<typeof resolutionBudget>) {
  let t = 0, frames = 0, current = high;
  return (dt: number) => {
    // Long gaps are normal when the canvas stops drawing between inputs.
    if (dt <= 0 || dt >= .5) { t = 0; frames = 0; return current; }
    t += dt;
    ++frames;
    if (t < .75 || frames < 4) return current;
    const mean = t / frames;
    t = frames = 0;
    if (mean > .034) current = Math.max(low, current - .12);
    else if (mean < .019) current = Math.min(high, current + .06);
    return current;
  };
}
