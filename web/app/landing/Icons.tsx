const strokes = {
  arrow: "M3 12h17m-6-6 6 6-6 6",
  northeast: "M5 19 19 5M6 5h13v13",
  menu: "M3 7h18M3 17h18",
  close: "M5 5l14 14M5 19 19 5",
  plus: "M4 12h16M12 4v16",
  minus: "M4 12h16",
  pin: "M19.5 10c0 5-7.5 12-7.5 12S4.5 15 4.5 10a7.5 7.5 0 1 1 15 0Zm-5 0a2.5 2.5 0 1 0-5 0 2.5 2.5 0 1 0 5 0Z",
  drag: "M8 12V5a1.5 1.5 0 0 1 3 0v6-8a1.5 1.5 0 0 1 3 0v8-6a1.5 1.5 0 0 1 3 0v7-4a1.5 1.5 0 0 1 3 0v6q0 8-7 8c-3 0-4.6-1.1-6-3.3L3.3 13a1.65 1.65 0 0 1 2.6-2L8 14Z",
  left: "M5 3v6h6M5 9a8 8 0 1 1-.35 6",
  right: "M19 3v6h-6m6 0a8 8 0 1 0 .35 6",
  reset: "M3 8V3m0 5h5m13 8v5m0-5h-5M3 8a10 10 0 0 1 18 1M3 15a10 10 0 0 0 18 1",
  expand: "M3 9V3h6m6 0h6v6m0 6v6h-6m-6 0H3v-6",
  shrink: "M9 3v6H3m18 0h-6V3m0 18v-6h6M3 15h6v6",
  layers: "M2 8 12 3l10 5-10 5L2 8Zm0 5 10 5 10-5M2 17l10 5 10-5",
  undo: "M9 5 3 11l6 6M3 11h11c4 0 7 2 7 7",
  cube: "M12 2 2 7.5v10L12 23l10-5.5v-10L12 2ZM2 7.5l10 5.6 10-5.6M12 13v10",
  down: "M5 9l7 7 7-7",
  plot: "M4 7v10M7 4h10m3 3v10M7 20h10M2 2h4v4H2zM2 18h4v4H2zM18 2h4v4h-4zM18 18h4v4h-4zM9 15l6-6M9 9h.01M15 15h.01",
  rules: "M14 3H5v18h14V8l-5-5Zm0 0v5h5M9 13l2.5 2.5L16 11",
  plan: "M3 3h18v18H3zM10 3v5m0 4v9m0-7h5m4 0h2",
};
export function Icon({ name, size = 19 }: { name: keyof typeof strokes; size?: number }) {
  return (
    <svg
      aria-hidden="true"
      viewBox="0 0 24 24"
      width={size}
      height={size}
      stroke="currentColor"
      strokeWidth="1.8"
      fill="none"
      strokeLinecap="round"
      strokeLinejoin="round"
    >
      <path d={strokes[name]} />
    </svg>
  );
}
export function Logo() {
  return (
    <svg width="36" height="36" viewBox="0 0 36 36" aria-hidden="true">
      <path fill="#f35b2e" d="m18 1 16 8.6v16.8L18 35 2 26.4V9.6L18 1Z" />
      <path
        d="m8 23.3 10 5.4 10-5.4V12.7L18 7.3 8 12.7v10.6ZM8 12.7l10 5.5 10-5.5M18 18.2v10.5M13 10l10 5.4v5.4"
        stroke="white"
        strokeWidth="2.1"
        strokeLinejoin="round"
        fill="none"
      />
    </svg>
  );
}
