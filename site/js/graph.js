// The end-of-game chart: each player's progress toward bingo over time,
// as step lines (progress only changes when a square changes).

import { h } from "./app.js";

// Eight fixed categorical colours, light and dark, assigned in order.
const SERIES = [
  ["#257de0", "#338ced"], ["#f47230", "#e76624"], ["#00b894", "#00a888"], ["#f2a600", "#d28e05"],
  ["#ee7fac", "#e24d8b"], ["#008a17", "#0aac23"], ["#6a4ce2", "#9887ef"], ["#ec4647", "#eb6263"],
];
export const MAX_SERIES = SERIES.length;

const NS = "http://www.w3.org/2000/svg";
const svg = (tag, attrs, ...children) => {
  const node = document.createElementNS(NS, tag);
  for (const [k, v] of Object.entries(attrs ?? {})) node.setAttribute(k, v);
  node.append(...children);
  return node;
};

/** Elapsed time: 0:45 in a short game, 12m or 1h05 in a long one. */
const clock = (ms, total) => {
  const m = Math.floor(ms / 60000);
  if (total < 600_000) return `${m}:${String(Math.floor(ms / 1000) % 60).padStart(2, "0")}`;
  return m >= 60 ? `${Math.floor(m / 60)}h${String(m % 60).padStart(2, "0")}` : `${m}m`;
};

/**
 * series: [{ id, name, points: [{ t, v }] }] with t in ms from the start,
 * sorted, each beginning at t = 0. `max` is the squares a bingo needs.
 */
export function drawGraph(root, series, { duration, max }) {
  const dark = matchMedia("(prefers-color-scheme: dark)").matches;
  const shown = series.slice(0, MAX_SERIES);
  const colour = (i) => SERIES[i][dark ? 1 : 0];
  const W = 640, H = 260, L = 34, R = 14, T = 12, B = 28;
  const x = (t) => L + (t / Math.max(duration, 1)) * (W - L - R);
  const y = (v) => T + (1 - v / max) * (H - T - B);
  const valueAt = (s, t) => {
    let v = 0;
    for (const p of s.points) { if (p.t > t) break; v = p.v; }
    return v;
  };

  const chart = svg("svg", { viewBox: `0 0 ${W} ${H}`, role: "img", "aria-label": "Squares toward bingo over time, one line per player", style: "width:100%;height:auto;display:block;touch-action:pan-y" });
  const grid = "var(--line)", text = "var(--muted)";
  for (let v = 0; v <= max; v += max > 8 ? Math.ceil(max / 6) : 1) {
    chart.append(
      svg("line", { x1: L, x2: W - R, y1: y(v), y2: y(v), stroke: grid, "stroke-width": 1 }),
      svg("text", { x: L - 8, y: y(v) + 4, "text-anchor": "end", "font-size": 11, fill: text }, String(v)),
    );
  }
  const ticks = 4;
  for (let i = 0; i <= ticks; i++) {
    const t = (duration * i) / ticks;
    chart.append(svg("text", { x: x(t), y: H - 8, "text-anchor": i === 0 ? "start" : i === ticks ? "end" : "middle", "font-size": 11, fill: text }, i === 0 ? "start" : clock(t, duration)));
  }
  shown.forEach((s, i) => {
    let d = "";
    let last = 0;
    for (const p of s.points) {
      d += d ? ` H${x(p.t).toFixed(1)} V${y(p.v).toFixed(1)}` : `M${x(0)} ${y(p.v).toFixed(1)}`;
      last = p.v;
    }
    d += ` H${x(duration).toFixed(1)}`;
    chart.append(
      svg("path", { d, fill: "none", stroke: colour(i), "stroke-width": 2, "stroke-linejoin": "round" }),
      svg("circle", { cx: x(duration), cy: y(last), r: 4, fill: colour(i), stroke: "var(--panel)", "stroke-width": 2 }),
    );
  });

  // Hover: a crosshair and every player's value at that moment.
  const cross = svg("line", { y1: T, y2: H - B, stroke: text, "stroke-width": 1, visibility: "hidden" });
  chart.append(cross);
  const tip = h("div", { class: "panel small", hidden: true, style: "position:absolute;top:0;padding:0.4rem 0.6rem;pointer-events:none;min-width:8rem;z-index:2" });
  const move = (event) => {
    const box = chart.getBoundingClientRect();
    const px = ((event.clientX - box.left) / box.width) * W;
    const t = Math.min(duration, Math.max(0, ((px - L) / (W - L - R)) * duration));
    cross.setAttribute("x1", x(t)); cross.setAttribute("x2", x(t)); cross.setAttribute("visibility", "visible");
    tip.replaceChildren(
      h("div", { class: "muted" }, clock(t, duration)),
      ...shown
        .map((s, i) => ({ s, i, v: valueAt(s, t) }))
        .sort((a, b) => b.v - a.v)
        .map(({ s, i, v }) => h("div", { class: "row", style: "gap:0.35rem;flex-wrap:nowrap" }, swatch(colour(i)), h("span", { class: "grow" }, s.name), h("b", null, `${v}/${max}`))),
    );
    tip.hidden = false;
    const left = event.clientX - box.left;
    tip.style.left = left > box.width / 2 ? "" : `${left + 12}px`;
    tip.style.right = left > box.width / 2 ? `${box.width - left + 12}px` : "";
  };
  chart.addEventListener("pointermove", move);
  chart.addEventListener("pointerdown", move);
  chart.addEventListener("pointerleave", () => { tip.hidden = true; cross.setAttribute("visibility", "hidden"); });

  root.replaceChildren(
    h("div", { style: "position:relative" }, chart, tip),
    h("div", { class: "row small", style: "gap:0.3rem 0.9rem;margin-top:0.4rem" }, shown.map((s, i) => h("span", { class: "row", style: "gap:0.3rem" }, swatch(colour(i)), s.name))),
  );
}

function swatch(colour) {
  const node = h("span", { "aria-hidden": "true" });
  node.style.cssText = `width:0.7rem;height:0.7rem;border-radius:3px;flex:none;display:inline-block;background:${colour}`;
  return node;
}
