// Colours and font for the drawing board, in one place so the canvas matches the Plotwise look
// (app/plotwise.css). Konva draws on a <canvas>, so it cannot read CSS variables itself.

export const CANVAS_BG = "#f7f6f2";   // warm paper
export const GRID_MINOR = "#efeee9";
export const GRID_MAJOR = "#e3e1da";
export const PAPER = "rgba(255,255,255,0.78)";   // inside the plot
export const INK = "#23252e";          // plot outline, text
export const MUTED = "#767b93";        // side lengths
export const ACCENT = "#2b66e0";       // selection, live lengths, buildable line
export const GAP = "#c2410c";          // distances from the plot wall

/** The page font (Inter via next/font), read once from the page so canvas text matches it. */
export const FONT: string = typeof window === "undefined"
  ? "Inter, 'Segoe UI', system-ui, sans-serif"
  : getComputedStyle(document.body).fontFamily || "Inter, 'Segoe UI', system-ui, sans-serif";
