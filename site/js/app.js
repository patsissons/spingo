// Shared by every page: talking to the API, knowing who is playing, and a
// few DOM helpers. Text always goes in through textContent, never innerHTML.

import lgtm from "https://apps.lgtm.page/lgtm.js";

export { lgtm };

export class ApiError extends Error {
  constructor(status, code, message) {
    super(message);
    this.status = status;
    this.code = code;
  }
}

export async function api(path, { method = "GET", body } = {}) {
  let res;
  try {
    res = await fetch(`/api${path}`, {
      method,
      headers: body === undefined ? {} : { "content-type": "application/json" },
      body: body === undefined ? undefined : JSON.stringify(body),
    });
  } catch {
    throw new ApiError(0, "offline", "Could not reach the server");
  }
  if (res.status === 204) return null;
  const data = await res.json().catch(() => null);
  if (!res.ok) {
    throw new ApiError(
      res.status,
      data?.error?.code ?? "error",
      data?.error?.message ?? "Something went wrong",
    );
  }
  return data;
}

export const post = (path, body = {}) => api(path, { method: "POST", body });

/** h("div", { class: "x", onclick }, "text", child) */
export function h(tag, props, ...children) {
  const node = document.createElement(tag);
  for (const [key, value] of Object.entries(props ?? {})) {
    if (value === false || value === null || value === undefined) continue;
    if (key.startsWith("on")) node.addEventListener(key.slice(2), value);
    else if (key === "class") node.className = value;
    else if (key === "dataset") Object.assign(node.dataset, value);
    else if (key in node && key !== "list") node[key] = value;
    else node.setAttribute(key, value === true ? "" : value);
  }
  node.append(...children.flat().filter((c) => c !== null && c !== undefined && c !== false));
  return node;
}

export const $ = (selector, root = document) => root.querySelector(selector);

// Dauber colours. None is close to the gold of the free square.
export const COLOURS = ["#e5383b", "#2f6fed", "#1f8f52", "#e07b00", "#8b3fd9", "#0e8a9a", "#d6338f", "#7a5230", "#4f5bd5", "#5a9a12", "#b8324f", "#5b6472"];
const assigned = new Map();

/**
 * Gives each of these players their own colour, in order. A room calls it
 * with its players in the order they joined, so a colour never changes.
 */
export function assignColours(playerIds) {
  playerIds.forEach((playerId, i) => assigned.set(playerId, COLOURS[i % COLOURS.length]));
}

export function colourOf(playerId) {
  if (assigned.has(playerId)) return assigned.get(playerId);
  let sum = 0;
  for (const ch of String(playerId)) sum = (sum * 31 + ch.charCodeAt(0)) >>> 0;
  return COLOURS[sum % COLOURS.length];
}

export function avatar(player, extra = "") {
  const title = player?.name ?? "Someone";
  if (player?.picture) {
    return h("img", { class: `avatar ${extra}`, src: player.picture, alt: "", title, referrerPolicy: "no-referrer" });
  }
  const node = h("span", { class: `avatar ${extra}`, title }, title.trim().slice(0, 1).toUpperCase() || "?");
  node.style.setProperty("--c", colourOf(player?.id ?? title));
  return node;
}

export function toast(message, action) {
  let box = $("#toasts");
  if (!box) document.body.append((box = h("div", { id: "toasts", role: "status" })));
  const node = h("div", { class: "toast" }, h("span", null, message));
  const close = () => node.remove();
  if (action) {
    node.append(h("button", { onclick: () => { close(); action.run(); } }, action.label));
  }
  // Only the newest undo offer is kept, and never more than three toasts.
  if (action) for (const old of box.querySelectorAll(".toast.action")) old.remove();
  node.classList.toggle("action", Boolean(action));
  box.append(node);
  while (box.children.length > 3) box.firstElementChild.remove();
  setTimeout(close, action?.ms ?? 3500);
  return close;
}

/** Shows a failure the player can act on; returns undefined so it chains. */
export function report(err) {
  if (err instanceof Cancelled) return;
  console.error(err);
  toast(err instanceof ApiError ? err.message : "Something went wrong");
}

let player = null;
const waiting = [];

/** The current player, or null. */
export async function getPlayer() {
  await lgtm.ready;
  if (!player) player = (await api("/session")).player;
  return player;
}

/**
 * The current player, asking for a name first if there is none yet.
 * Rejects with Cancelled if they close the dialog instead.
 */
export async function ensurePlayer() {
  if (await getPlayer()) return player;
  return new Promise((resolve, reject) => {
    waiting.push({ resolve, reject });
    if (waiting.length === 1) nameDialog();
  });
}

/** Thrown when someone closes a dialog they were asked to answer. */
export class Cancelled extends Error {}

/**
 * Opens a dialog that closes on Escape or a click outside it.
 * `build(close)` returns its children. End with actions(...) for buttons.
 */
export function modal(build, { wide = false, onClose } = {}) {
  const dialog = h("dialog", { class: wide ? "wide" : "" });
  const close = () => dialog.close();
  dialog.append(h("div", { class: "modal stack" }, build(close)));
  // The padded box inside covers the dialog, so a click that lands on the
  // dialog element itself is a click on the backdrop.
  dialog.addEventListener("click", (event) => { if (event.target === dialog) close(); });
  dialog.addEventListener("close", () => { dialog.remove(); onClose?.(); });
  document.body.append(dialog);
  dialog.showModal();
  return close;
}

/** A dialog's buttons: the main one on the right, the rest on the left. */
export const actions = (primary, ...secondary) =>
  h("div", { class: "actions" }, h("div", { class: "row" }, secondary), primary);

export function nameDialog() {
  const input = h("input", { name: "name", maxLength: 24, required: true, autocomplete: "nickname", placeholder: "Your name", value: player?.name ?? "" });
  let close = () => {};
  const form = h(
    "form",
    {
      class: "stack",
      onsubmit: async (event) => {
        event.preventDefault();
        try {
          player = (await post("/session", { name: input.value })).player;
          waiting.splice(0).forEach((w) => w.resolve(player));
          close();
          document.dispatchEvent(new CustomEvent("player", { detail: player }));
        } catch (err) {
          report(err);
        }
      },
    },
    h("h3", null, player ? "Change your name" : "Who's playing?"),
    h("label", null, "Name", input),
    !player && h("p", { class: "small muted" }, "Guests keep their scores on this device only. Sign in to keep them everywhere."),
    actions(
      h("button", { class: "primary" }, player ? "Save" : "Play as guest"),
      h("button", { type: "button", onclick: () => close() }, "Cancel"),
      !lgtm.user && h("button", { type: "button", class: "quiet", onclick: () => lgtm.auth.login() }, "Sign in instead"),
    ),
  );
  close = modal(() => form, {
    onClose: () => waiting.splice(0).forEach((w) => w.reject(new Cancelled("No name chosen"))),
  });
  input.select();
}

/** Fills the page header's identity corner and keeps it current. */
export async function mountWho() {
  const slot = $(".who");
  if (!slot) return;
  const draw = (p) => {
    slot.replaceChildren(
      ...(p
        ? [
            avatar(p),
            h("button", { class: "quiet", title: "Change name", onclick: () => nameDialog() }, p.name),
            lgtm.user
              ? h("button", { class: "quiet", onclick: () => lgtm.auth.logout().then(() => location.reload()) }, "Sign out")
              : h("button", { class: "quiet", onclick: () => lgtm.auth.login() }, "Sign in"),
          ]
        : [h("button", { class: "tiny", onclick: () => nameDialog() }, "Pick a name"), h("button", { class: "quiet", onclick: () => lgtm.auth.login() }, "Sign in")]),
    );
  };
  document.addEventListener("player", (event) => draw(event.detail));
  draw(await getPlayer().catch(() => null));
}

export const CATEGORY = {
  play: { icon: "🏟️", label: "On the field" },
  announcer: { icon: "🎙️", label: "Announcers" },
  ad: { icon: "📺", label: "Ads" },
  other: { icon: "👀", label: "Everything else" },
};

export function ago(at) {
  const days = Math.floor((Date.now() - at) / 86_400_000);
  if (days <= 0) return "today";
  if (days === 1) return "yesterday";
  return `${days} days ago`;
}

export const ordinal = (n) => `${n}${["th", "st", "nd", "rd"][n % 100 > 10 && n % 100 < 14 ? 0 : Math.min(n % 10, 4) % 4]}`;
