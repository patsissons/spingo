// One page for a room's whole life: lobby, live game, results. The server
// owns the state; this page draws snapshots and applies the events the room
// channel sends in between.

import { $, CATEGORY, actions, api, assignColours, avatar, colourOf, ensurePlayer, getPlayer, h, lgtm, modal, mountWho, ordinal, post, report, toast } from "./app.js";
import { gameAwards, gameFacts } from "./awards.js";
import { MAX_SERIES, drawGraph } from "./graph.js";
import { FREE, MODES, findBingo, normaliseCode, progress } from "./rules.js";
import { linkParts } from "./text.js";

const REACTIONS = ["🔥", "😂", "😱", "👏", "🙄", "💀", "🎉", "🍺"];
// A room lives at /room/CODE. Older links are /room?c=CODE: they still
// work, and the address bar is corrected to the path form.
const code = normaliseCode(location.pathname.match(/^\/room\/([^/]+)/)?.[1] ?? new URLSearchParams(location.search).get("c"));
if (code && location.pathname !== `/room/${code}`) history.replaceState(null, "", `/room/${code}`);
const path = `/rooms/${code}`;

let S = null; // the latest snapshot
let skew = 0; // server clock minus this device's clock
let lists = null;
let resultsFor = null; // the player whose card the results screen shows
const chatSeen = new Set();
const resolving = new Set();
let retryBingo = 0;
// Moves shown at once, before the server answers: idx -> the mark, or idx.
const marking = new Map();
const unmarking = new Set();
// A fresh dab waits here before the room hears of it, so a slip of the
// finger can be taken back without a word: idx -> { mark, timer, closeToast }.
const HOLD_MS = 3000;
const held = new Map();
let refreshEvents = null; // redraws the "All events" dialog while it is open

const serverNow = () => Date.now() + skew;
const playerOf = (playerId) => S.players.find((p) => p.id === playerId);
const nameOf = (playerId) => playerOf(playerId)?.name ?? "Someone";
const me = () => playerOf(S.me);
const isHost = () => S.me === S.room.host;
const eventText = (idx) => S.events[idx]?.text ?? "";
/** Event indexes that count right now: a disputed square does not. */
const standing = () => S.marks.filter((m) => m.state !== "disputed").map((m) => m.idx);
const seconds = (ms) => Math.max(0, Math.ceil(ms / 1000));

// ---------------------------------------------------------------- loading

async function load() {
  S = await api(path);
  skew = S.now - Date.now();
  assignColours(S.players.map((p) => p.id));
  // The header drew your avatar before the room gave you a colour.
  if (me() && $(".who .avatar")?.style.getPropertyValue("--c") !== colourOf(S.me))
    document.dispatchEvent(new CustomEvent("player", { detail: await getPlayer() }));
  // Keep what this page has done but the server has not confirmed yet.
  S.marks = S.marks.filter((m) => !unmarking.has(m.idx));
  for (const [idx, mark] of marking) if (!S.marks.some((m) => m.idx === idx)) S.marks.push(mark);
  render();
}

let reloadTimer = 0;
function reload() {
  clearTimeout(reloadTimer);
  reloadTimer = setTimeout(() => load().catch(report), 120);
}

async function begin() {
  mountWho();
  if (!code) return void ($("#missing").hidden = false);
  try {
    await getPlayer();
    await load();
  } catch (err) {
    if (err.status === 404) return void ($("#missing").hidden = false);
    throw err;
  }
  connect();
  join().catch(report);
  setInterval(tick, 500);
  setInterval(ping, 20_000);
  ping();
  document.addEventListener("visibilitychange", () => { if (!document.hidden) reload(); });
}

/** Takes a seat, asking for a name first. Closing that leaves you watching. */
async function join() {
  if (me() || S.room.status === "ended") return;
  await ensurePlayer();
  await post(`${path}/join`);
  await load();
  ping();
}

function connect() {
  const channel = lgtm.realtime.channel(`room/${code}`);
  channel.on("*", (frame) => {
    try {
      onEvent(frame.event, frame.data ?? {});
    } catch (err) {
      console.error(err);
      reload();
    }
  });
}

async function ping() {
  if (!me() || document.hidden) return;
  try {
    const { online } = await post(`${path}/ping`);
    for (const p of S.players) p.online = online.includes(p.id);
    renderPlayers();
  } catch {
    // Offline for a moment; the next ping tries again.
  }
}

// ----------------------------------------------------------------- events

function onEvent(type, data) {
  switch (type) {
    case "mark": {
      const mark = { idx: data.idx, by: data.by, at: data.at, state: "marked", also: [] };
      S.marks = [...S.marks.filter((m) => m.idx !== data.idx), mark];
      say(`${nameOf(data.by)} marked “${eventText(data.idx)}”`);
      renderLive();
      renderPlayers();
      break;
    }
    case "also": {
      const mark = S.marks.find((m) => m.idx === data.idx);
      if (mark && !mark.pending && !mark.also.includes(data.player)) mark.also.push(data.player);
      say(`${nameOf(data.player)} saw “${eventText(data.idx)}” too`);
      renderLive();
      break;
    }
    case "unmark":
      S.marks = S.marks.filter((m) => m.idx !== data.idx);
      say(`${nameOf(data.by)} took back “${eventText(data.idx)}”`);
      renderLive();
      renderPlayers();
      break;
    case "ready": {
      const p = playerOf(data.player);
      if (p) p.ready = data.ready;
      renderLobby();
      renderPlayers();
      break;
    }
    case "dispute":
      say(`${nameOf(data.openedBy)} disputes “${eventText(data.idx)}”. Vote!`);
      navigator.vibrate?.(80);
      reload();
      break;
    case "resolve": {
      const what = data.result === "upheld" ? "stands" : "is wiped off";
      say(`“${eventText(data.idx)}” ${what} (${data.upheld}–${data.overturned}${data.tie ? ", settled by coin flip" : ""})`);
      banner(data.tie ? h("span", null, h("span", { class: "coin" }, "🪙"), ` Coin flip: it ${data.result === "upheld" ? "stands" : "comes off"}`) : `It ${data.result === "upheld" ? "stands" : "comes off"}`);
      reload();
      break;
    }
    case "bingo":
      say(`🎉 ${nameOf(data.player)} has BINGO (${ordinal(data.place)})`);
      banner(data.player === S.me ? `BINGO! You're ${ordinal(data.place)}` : `${nameOf(data.player)} has BINGO!`);
      burst("🎉", 14);
      navigator.vibrate?.([120, 60, 120]);
      reload();
      break;
    case "false_bingo":
      say(`🙈 ${nameOf(data.player)} called a false bingo`);
      if (data.player !== S.me) burst("🙈", 4);
      break;
    case "chat":
      addChat({ id: data.id, player: data.player, text: data.text });
      break;
    case "react":
      // Your own reaction was shown the moment you tapped it.
      if (data.player !== S.me) burst(data.emoji, 1);
      break;
    case "poke":
      if (data.to === S.me) {
        toast(`👉 ${nameOf(data.from)} poked you`);
        navigator.vibrate?.([60, 40, 60]);
        document.body.classList.remove("shake");
        void document.body.offsetWidth;
        document.body.classList.add("shake");
      }
      break;
    case "join":
      say(`${data.name ?? "Someone"} joined`);
      reload();
      break;
    case "start":
      say("The game has started. Eyes up!");
      reload();
      break;
    case "end":
      say(data.reason === "idle" ? "Game over: nobody marked a square for a day" : "Game over");
      reload();
      break;
    default:
      reload();
  }
}

// -------------------------------------------------------------- rendering

function render() {
  const { room } = S;
  $("#room").hidden = false;
  document.title = `${room.title || `Room ${room.code}`} · Spingo`;
  $("#title").textContent = room.title || `Room ${room.code}`;
  $("#subtitle").textContent = [
    room.home && room.away ? `${room.away} at ${room.home}` : room.home || room.away,
    `${MODES[room.mode].name} (${MODES[room.mode].blurb.toLowerCase()})`,
    room.list?.name,
  ].filter(Boolean).join(" · ");
  $("#code").textContent = room.code;
  const status = $("#status");
  status.textContent = { lobby: "Lobby", live: "Live", ended: "Finished" }[room.status];
  status.className = `chip ${room.status === "live" ? "live" : ""}`;
  $("#lobby").hidden = room.status !== "lobby";
  $("#live").hidden = room.status !== "live" || !me();
  $("#ended").hidden = room.status !== "ended";
  $("#watching").hidden = Boolean(me()) || room.status === "ended";
  $("#chat").hidden = !me();
  $("#reactions").hidden = !me();
  for (const c of S.chat) addChat(c);
  renderLobby();
  renderLive();
  renderPlayers();
  renderEnded().catch(report);
}

function renderLobby() {
  const { room } = S;
  if (room.status !== "lobby") return;
  const form = $("#settings");
  const summary = $("#summary");
  form.hidden = !isHost();
  summary.hidden = isHost();
  if (isHost()) {
    if (!lists) {
      lists = [];
      api("/lists").then((r) => { lists = r.lists; renderLobby(); }).catch(report);
    }
    if (form.mode.options.length === 0)
      for (const [key, mode] of Object.entries(MODES)) form.mode.append(h("option", { value: key }, `${mode.name}: ${mode.blurb.toLowerCase()}`));
    if (lists.length && form.listId.options.length !== lists.length)
      form.listId.replaceChildren(...lists.map((l) => h("option", { value: l.id }, `${l.name} (${l.count})`)));
    const values = { title: room.title, home: room.home, away: room.away, logo: room.logo, mode: room.mode, afterBingo: room.afterBingo, disputeLimit: room.disputeLimit, listId: room.list?.id };
    for (const [name, value] of Object.entries(values)) {
      if (document.activeElement !== form[name] && value !== undefined) form[name].value = value;
    }
    const preview = $("#imagePreview");
    preview.hidden = !room.image;
    if (room.image && preview.getAttribute("src") !== room.image) preview.src = room.image;
    $("#clearImage").hidden = !room.image;
    $("#pickImage").textContent = room.image ? "Change picture" : "Choose a picture";
  } else {
    summary.replaceChildren(
      h("li", null, "📋 ", room.list ? `${room.list.name}: 24 of ${room.list.count} events` : "No list chosen"),
      h("li", null, "🏁 ", `${MODES[room.mode].name}: ${MODES[room.mode].blurb.toLowerCase()}`),
      h("li", null, "🥇 ", room.afterBingo === "end" ? "The first bingo ends the game" : "After the first bingo, play on for places"),
      h("li", null, "🦓 ", room.disputeLimit === 0 ? "No disputes this game" : `${room.disputeLimit === 1 ? "1 dispute" : `${room.disputeLimit} disputes`} each. A ruling on a square is final.`),
    );
  }
  const mine = me();
  const waiting = S.players.filter((p) => !p.ready && p.id !== room.host);
  const ready = $("#ready");
  ready.hidden = !mine || isHost();
  ready.textContent = mine?.ready ? "Not ready" : "I'm ready";
  ready.className = mine?.ready ? "" : "primary";
  const start = $("#start");
  start.hidden = !isHost();
  start.disabled = waiting.length > 0;
  $("#lobbyHint").textContent = isHost()
    ? waiting.length
      ? `Waiting for ${waiting.map((p) => p.name).join(", ")}`
      : S.players.length === 1 ? "Share the code so friends can join, or start solo." : "Everyone's ready."
    : mine?.ready ? "Waiting for the host to start." : "Tap ready when you're set.";
}

/**
 * An event's text for a square. Words are never split, so text with a long
 * word is set a little smaller to give that word room.
 */
function fitted(text) {
  const longest = Math.max(...text.split(/\s+/).map((word) => word.length));
  const node = h("span", { class: "txt", title: text }, text);
  if (longest > 9) node.style.setProperty("--fit", Math.max(0.72, 9 / longest).toFixed(2));
  return node;
}

/**
 * Draws a card into `box`, or brings the one already there up to date.
 * Squares are changed in place, so only a newly marked one animates.
 * The pips in a square's corner are the other players whose own card has
 * a dab in that same position: everyone's cards laid over this one. The
 * ring around a dab is the colour of whoever marked the event first.
 */
function syncCard(box, card, { owner, mine = false, win = null } = {}) {
  // Every dab on a card is in its owner's colour, whoever spotted the event.
  box.style.setProperty("--dab-c", colourOf(owner));
  const key = card.join();
  const fresh = box.dataset.card !== key || box.children.length !== card.length;
  if (fresh) {
    box.dataset.card = key;
    box.replaceChildren(
      ...card.map((idx) => {
        if (idx === FREE) return h("div", { class: "cell free" });
        const event = S.events[idx];
        const zoom = () => showSquare(idx);
        const cell = h(
          "button",
          { class: "cell" },
          h("span", { class: "cat", title: CATEGORY[event.category]?.label }, CATEGORY[event.category]?.icon ?? ""),
          fitted(event.text),
          mine && h("span", { class: "zoom", title: "Read it in full", onclick: (e) => { e.stopPropagation(); zoom(); } }, "⤢"),
        );
        // On your own card a tap dabs and a hold zooms; on anyone else's
        // card there is nothing to dab, so a tap zooms.
        cell.addEventListener("click", mine ? () => tapCell(idx) : zoom);
        onHold(cell, zoom);
        return cell;
      }),
    );
  }
  const marks = new Map(S.marks.map((m) => [m.idx, m]));
  const on = new Set(standing());
  const rivals = S.players.filter((p) => p.id !== owner && p.card);
  card.forEach((idx, position) => {
    const cell = box.children[position];
    const won = win?.includes(position) ? "win" : "";
    if (idx === FREE) {
      const look = `${S.room.image ?? ""}|${S.room.logo}|${won}`;
      if (cell.dataset.look === look) return;
      cell.dataset.look = look;
      cell.className = `cell free ${S.room.image ? "pic" : ""} ${won}`;
      cell.replaceChildren(S.room.image ? h("img", { src: S.room.image, alt: S.room.logo || "Free square" }) : S.room.logo || "★");
      return;
    }
    const mark = marks.get(idx);
    // Everyone else with a dab in this position on their own card.
    const others = rivals.filter((p) => on.has(p.card[position])).map((p) => p.id);
    const look = `${others.join()}|${mark ? `${mark.by}|${mark.state}|${mark.pending ? "p" : ""}${mark.held ? "h" : ""}` : ""}|${won}`;
    if (cell.dataset.look === look) return;
    const wasMarked = cell.classList.contains("marked");
    // Keep the stamp going when the server confirms a mark made here.
    const pop = mark && !fresh && (!wasMarked || cell.classList.contains("pop"));
    cell.dataset.look = look;
    cell.className = `cell ${mark ? `marked ${mark.state}` : ""} ${mark?.pending ? "pending" : ""} ${mark?.held ? "held" : ""} ${won} ${pop ? "pop" : ""}`;
    cell.setAttribute("aria-pressed", mark ? "true" : "false");
    if (mark) cell.style.setProperty("--by-c", colourOf(mark.by));
    else cell.style.removeProperty("--by-c");
    cell.querySelector(".pips")?.remove();
    if (others.length) {
      cell.append(
        h("span", { class: "pips", title: `Dabbed here on their card: ${others.map(nameOf).join(", ")}` }, others.map((playerId) => {
          const pip = h("span", { class: "pip" });
          pip.style.setProperty("--c", colourOf(playerId));
          return pip;
        })),
      );
    }
  });
}

/**
 * Runs `run` when `node` is pressed and held, or right-clicked. The click
 * that ends a long press is swallowed, wherever it lands.
 */
function onHold(node, run) {
  let timer = 0;
  let fired = false;
  let x = 0;
  let y = 0;
  const clear = () => clearTimeout(timer);
  node.addEventListener("pointerdown", (event) => {
    fired = false;
    clear();
    if (event.button) return;
    x = event.clientX;
    y = event.clientY;
    timer = setTimeout(() => {
      fired = true;
      const swallow = (click) => { click.stopPropagation(); click.preventDefault(); };
      window.addEventListener("click", swallow, { capture: true, once: true });
      window.addEventListener("pointerdown", () => window.removeEventListener("click", swallow, true), { capture: true, once: true });
      navigator.vibrate?.(15);
      run();
    }, 450);
  });
  node.addEventListener("pointermove", (event) => { if (Math.hypot(event.clientX - x, event.clientY - y) > 10) clear(); });
  for (const type of ["pointerup", "pointerleave", "pointercancel"]) node.addEventListener(type, clear);
  node.addEventListener("contextmenu", (event) => {
    event.preventDefault();
    clear();
    if (!fired) run();
  });
}

function renderLive() {
  if (S.room.status !== "live" || !me()) return;
  const mine = me();
  syncCard($("#card"), mine.card, { owner: mine.id, mine: true });
  const p = progress(mine.card, standing(), S.room.mode);
  $("#togo").textContent = mine.place ? `You finished ${ordinal(mine.place)} 🎉` : p.toGo === 0 ? "You have a bingo: call it!" : `${p.toGo} to go`;
  $("#modeHint").textContent = `${MODES[S.room.mode].name}: ${MODES[S.room.mode].blurb.toLowerCase()}`;
  const left = disputesLeft();
  $("#disputesLeft").textContent = S.room.disputeLimit === 0 ? "Disputes are off" : `${left === 1 ? "1 dispute" : `${left} disputes`} left`;
  $("#end").hidden = !isHost();
  renderDisputes();
  refreshEvents?.();
  tick();
}

function renderDisputes() {
  $("#disputes").replaceChildren(
    ...S.disputes.map((d) => {
      const vote = (value) => async () => {
        try {
          await post(`${path}/vote`, { dispute: d.id, vote: value });
          d.mine = value;
          renderDisputes();
        } catch (err) {
          report(err);
        }
      };
      return h(
        "div",
        { class: "dispute" },
        h("div", null, h("b", null, nameOf(d.openedBy)), " says ", h("b", null, `“${eventText(d.idx)}”`), ` didn't happen. ${nameOf(d.markedBy)} marked it.`),
        h(
          "div",
          { class: "row" },
          h("button", { class: d.mine === "upheld" ? "primary" : "", onclick: vote("upheld") }, "It happened"),
          h("button", { class: d.mine === "overturned" ? "primary" : "", onclick: vote("overturned") }, "Didn't happen"),
          h("span", { class: "small muted", dataset: { closes: d.closesAt } }),
          h("span", { class: "small muted" }, `${d.votes} of ${S.players.length} voted · a tie is a coin flip`),
        ),
      );
    }),
  );
}

function renderPlayers() {
  const { room } = S;
  const marked = standing();
  const rows = S.players
    .map((p) => ({ p, prog: p.card ? progress(p.card, marked, room.mode) : null }))
    .sort((a, b) => (a.p.place ?? 99) - (b.p.place ?? 99) || (a.prog?.toGo ?? 0) - (b.prog?.toGo ?? 0));
  $("#players").replaceChildren(
    ...rows.map(({ p, prog }) => {
      const on = new Set(marked);
      return h(
        "div",
        // The band down the left is this player's pip and dab colour.
        { class: `player ${p.id === S.me ? "me" : ""}`, style: `--c:${colourOf(p.id)}`, title: `${p.name}'s colour` },
        avatar(p, p.online ? "" : "off"),
        h("span", { class: "name grow" }, p.name, p.id === room.host ? " 👑" : "", p.kind === "guest" ? "" : ""),
        room.status === "lobby" && (p.id === room.host ? h("span", { class: "chip" }, "Host") : h("span", { class: `chip ${p.ready ? "good" : ""}` }, p.ready ? "Ready" : "Not ready")),
        p.card && h("button", { class: "quiet", title: `See ${p.name}'s card`, onclick: () => showCard(p) }, h("span", { class: "mini", style: `--dab-c:${colourOf(p.id)}` }, p.card.map((idx) => h("i", { class: idx === FREE ? "free" : on.has(idx) ? "on" : "" })))),
        room.status !== "lobby" && (p.place ? h("span", { class: "chip good" }, ordinal(p.place)) : prog && h("span", { class: "chip" }, `${prog.toGo} to go`)),
        // Your own row keeps the poke column's space, so every row lines up.
        room.status !== "ended" && me() && (p.id === S.me
          ? h("button", { class: "quiet poke gap", disabled: true, tabIndex: -1, "aria-hidden": "true" }, "👉")
          : h("button", { class: "quiet poke", title: `Poke ${p.name}`, onclick: () => post(`${path}/poke`, { to: p.id }).then(() => toast(`You poked ${p.name}`)).catch(report) }, "👉")),
      );
    }),
  );
}

function showCard(p) {
  if (S.room.status === "ended") {
    resultsFor = p.id;
    renderEnded().catch(report);
    $("#finalCard").scrollIntoView({ behavior: "smooth", block: "center" });
    return;
  }
  const box = h("div", { class: "card" });
  syncCard(box, p.card, { owner: p.id });
  modal((close) => [h("h3", null, `${p.name}'s card`), box, actions(h("button", { onclick: close }, "Close"))], { wide: true });
}

// ---------------------------------------------------------------- actions

const disputesLeft = () => Math.max(0, S.room.disputeLimit - (me()?.disputesUsed ?? 0));

/**
 * Shows the dab straight away but keeps it on this device for a moment.
 * Undo, or a second tap, in that time takes it back with nothing sent.
 */
function markNow(idx) {
  if (held.has(idx) || S.marks.some((m) => m.idx === idx)) return;
  const mark = { idx, by: S.me, at: serverNow(), state: "marked", also: [], pending: true, held: true };
  marking.set(idx, mark);
  S.marks.push(mark);
  const closeToast = toast(`Marked “${eventText(idx)}”`, { label: "Undo", ms: HOLD_MS, run: () => cancelHold(idx) });
  held.set(idx, { mark, closeToast, timer: setTimeout(() => commitHold(idx), HOLD_MS) });
  renderLive();
  renderPlayers();
}

/** Takes back a dab the room has not heard of yet. */
function cancelHold(idx) {
  const hold = held.get(idx);
  if (!hold) return;
  clearTimeout(hold.timer);
  held.delete(idx);
  marking.delete(idx);
  hold.closeToast();
  S.marks = S.marks.filter((m) => m !== hold.mark);
  renderLive();
  renderPlayers();
}

/** Tells the server about a held dab. Resolves once it has answered. */
function commitHold(idx) {
  const hold = held.get(idx);
  if (!hold) return Promise.resolve();
  clearTimeout(hold.timer);
  held.delete(idx);
  hold.closeToast();
  const { mark } = hold;
  mark.held = false;
  renderLive();
  return post(`${path}/mark`, { idx })
    .then(
      (result) => {
        // Someone else marked it a moment earlier: it's their mark, with us added.
        if (result.also) return void reload();
        mark.pending = false;
        renderLive();
      },
      (err) => {
        S.marks = S.marks.filter((m) => m !== mark);
        renderLive();
        renderPlayers();
        report(err);
      },
    )
    .finally(() => marking.delete(idx));
}

const flushHolds = () => Promise.all([...held.keys()].map(commitHold));

function unmarkNow(idx) {
  unmarking.add(idx);
  S.marks = S.marks.filter((m) => m.idx !== idx);
  renderLive();
  renderPlayers();
  post(`${path}/unmark`, { idx })
    .catch((err) => { report(err); reload(); })
    .finally(() => unmarking.delete(idx));
}

function tapCell(idx) {
  if (held.has(idx)) return void cancelHold(idx);
  const mark = S.marks.find((m) => m.idx === idx);
  if (!mark) return void markNow(idx);
  if (mark.pending) return;
  showSquare(idx);
}

/** A square in a big box: its whole text, who marked it, and what you can do. */
function showSquare(idx) {
  const event = S.events[idx];
  if (!event) return;
  const kind = CATEGORY[event.category];
  const head = [kind && h("p", { class: "small muted" }, `${kind.icon} ${kind.label}`), h("h3", { class: "bigtext" }, event.text)];
  const playing = S.room.status === "live" && Boolean(me());
  const mark = S.marks.find((m) => m.idx === idx);
  if (held.has(idx)) {
    return void modal((close) => [
      ...head,
      h("p", { class: "muted" }, "You just marked this. The room hasn't been told yet."),
      actions(h("button", { class: "primary", onclick: close }, "OK"), h("button", { onclick: () => { close(); cancelHold(idx); } }, "Undo my mark")),
    ]);
  }
  if (!mark) {
    return void modal((close) => [
      ...head,
      h("p", { class: "muted" }, S.room.status === "ended" ? "Nobody marked this." : "Not marked yet."),
      playing
        ? actions(h("button", { class: "primary", onclick: () => { close(); markNow(idx); } }, "Mark it"), h("button", { onclick: close }, "Cancel"))
        : actions(h("button", { class: "primary", onclick: close }, "OK")),
    ]);
  }
  if (!playing || mark.pending) {
    return void modal((close) => [...head, h("p", { class: "muted" }, `Marked by ${nameOf(mark.by)}.`), actions(h("button", { class: "primary", onclick: close }, "OK"))]);
  }
  const age = serverNow() - mark.at;
  const canUndo = mark.by === S.me && mark.state === "marked" && age < S.rules.undoMs;
  const sawIt = mark.by === S.me || mark.also.includes(S.me);
  const ruled = S.rulings.some((r) => r.idx === idx);
  const left = disputesLeft();
  const open = !sawIt && mark.state === "marked" && age < S.rules.disputeWindowMs && !ruled;
  const canDispute = open && left > 0;
  modal((close) => {
    const act = (action) => () => { close(); post(`${path}/${action}`, { idx }).catch(report); };
    const main = canUndo
      ? h("button", { class: "primary", onclick: () => { close(); unmarkNow(idx); } }, "Undo my mark")
      : canDispute
        ? h("button", { class: "primary", onclick: act("dispute") }, "Dispute it")
        : h("button", { class: "primary", onclick: close }, "OK");
    return [
      ...head,
      h("p", { class: "muted" }, `Marked by ${nameOf(mark.by)}. `, mark.state === "disputed" ? "Being voted on now." : mark.state === "upheld" ? (ruled ? "The room ruled that it stands, and that's final." : "Locked in by a bingo.") : canDispute ? `Dispute it if it didn't happen: the room votes, and the ruling is final. You have ${left === 1 ? "1 dispute" : `${left} disputes`} left.` : sawIt ? "" : ruled ? "The room already ruled on this square, and that's final." : S.room.disputeLimit === 0 ? "Disputes are off for this game." : open ? "You've used all your disputes." : "Too late to dispute."),
      actions(
        main,
        (canUndo || canDispute) && h("button", { onclick: close }, "Cancel"),
        !sawIt && h("button", { onclick: () => { close(); post(`${path}/mark`, { idx }).catch(report); } }, "I saw it too"),
      ),
    ];
  });
}

/** The game's 24 events in one list, by kind, with the marked ones dabbed. */
function showEvents() {
  const note = h("p", { class: "small muted" });
  const box = h("div", { class: "readlist" });
  refreshEvents = () => {
    const marks = new Map(S.marks.map((m) => [m.idx, m]));
    note.textContent = `${marks.size} of ${S.events.length} marked. Tap one to see it up close.`;
    box.replaceChildren(
      ...Object.entries(CATEGORY)
        .map(([key, c]) => ({ c, events: S.events.filter((e) => e.category === key) }))
        .filter((g) => g.events.length)
        .map((g) =>
          h("div", null, h("h3", null, `${g.c.icon} ${g.c.label} (${g.events.length})`), h("div", { class: "evlist" }, g.events.map((e) => {
            const mark = marks.get(e.idx);
            const row = h(
              "button",
              { class: `evrow ${mark ? `on ${mark.state}` : ""}`, onclick: () => showSquare(e.idx) },
              h("span", { class: "dot" }),
              h("span", { class: "grow" }, e.text),
              mark && h("span", { class: "small muted by" }, mark.state === "disputed" ? "disputed" : nameOf(mark.by)),
            );
            if (mark) row.style.setProperty("--c", colourOf(mark.by));
            return row;
          }))),
        ),
    );
  };
  refreshEvents();
  modal((close) => [h("h3", null, "All events"), note, box, actions(h("button", { onclick: close }, "Close"))], { wide: true, onClose: () => { refreshEvents = null; } });
}

async function callBingo() {
  clearTimeout(retryBingo);
  try {
    // A square dabbed a moment ago has to reach the server before the call.
    await flushHolds();
    const result = await post(`${path}/bingo`);
    if (result.status === "false") {
      me().cooldownUntil = result.cooldownUntil;
      toast("That's not a bingo. The button is locked for a bit.");
      document.body.classList.remove("shake");
      void document.body.offsetWidth;
      document.body.classList.add("shake");
    } else if (result.status === "wait") {
      const wait = Math.max(0, result.until - serverNow()) + 250;
      toast(`Your newest square can still be disputed. Calling bingo in ${seconds(wait)}s…`);
      retryBingo = setTimeout(callBingo, wait);
    }
    tick();
  } catch (err) {
    report(err);
  }
}

/** Runs twice a second: countdowns, and closing votes whose time is up. */
function tick() {
  if (!S || S.room.status !== "live") return;
  const mine = me();
  const button = $("#bingo");
  if (mine) {
    const locked = mine.cooldownUntil - serverNow();
    button.disabled = Boolean(mine.place) || locked > 0;
    button.textContent = mine.place ? "BINGO ✓" : locked > 0 ? `Locked ${seconds(locked)}s` : "BINGO";
  }
  for (const node of document.querySelectorAll("[data-closes]")) {
    node.textContent = `${seconds(Number(node.dataset.closes) - serverNow())}s left`;
  }
  for (const d of S.disputes) {
    if (serverNow() < d.closesAt || resolving.has(d.id)) continue;
    resolving.add(d.id);
    setTimeout(() => post(`${path}/resolve`, { dispute: d.id }).catch(() => resolving.delete(d.id)), Math.random() * 600);
  }
}

// ------------------------------------------------------------ chat and fx

function addChat({ id, player, text }) {
  if (chatSeen.has(id)) return;
  chatSeen.add(id);
  const p = playerOf(player);
  const body = linkParts(text).map((part) => (part.url ? h("a", { href: part.url, target: "_blank", rel: "noopener noreferrer" }, part.url) : part.text));
  line(h("div", { class: "msg" }, h("b", null, p?.name ?? "Someone"), body));
}

function say(text) {
  line(h("div", { class: "sys" }, text));
}

function line(node) {
  const log = $("#chatlog");
  const pinned = log.scrollHeight - log.scrollTop - log.clientHeight < 40;
  log.append(node);
  if (pinned) log.scrollTop = log.scrollHeight;
}

function burst(emoji, count) {
  for (let i = 0; i < count; i++) {
    const node = h("span", { class: "float", "aria-hidden": "true" }, emoji);
    node.style.left = `${8 + Math.random() * 84}vw`;
    node.style.animationDelay = `${Math.random() * 0.4}s`;
    document.body.append(node);
    setTimeout(() => node.remove(), 3000);
  }
}

function banner(content) {
  const node = h("div", { class: "banner" }, h("div", null, content));
  document.body.append(node);
  setTimeout(() => node.remove(), 2700);
}

// ---------------------------------------------------------------- results

let timeline = null;
let votes = [];
let awardsShown = false;

async function renderEnded() {
  const { room } = S;
  if (room.status !== "ended") return;
  if (!timeline) ({ timeline, votes = [] } = await api(`${path}/timeline`));
  const start = room.started ?? room.created;
  const duration = Math.max((room.ended ?? serverNow()) - start, 1000);
  const stat = new Map(S.players.map((p) => [p.id, { marks: 0, opened: 0, won: 0, wiped: 0, falseCalls: 0, chats: 0 }]));
  const bump = (playerId, key, by = 1) => { const s = stat.get(playerId); if (s) s[key] += by; };

  // Replay the game to get each player's progress at every change.
  const live = new Set();
  const need = MODES[room.mode].patterns[0].length;
  const series = S.players.filter((p) => p.card).map((p) => ({ id: p.id, name: p.name, place: p.place, points: [{ t: 0, v: progress(p.card, live, room.mode).have }], card: p.card }));
  const record = (at) => {
    for (const s of series) {
      const v = progress(s.card, live, room.mode).have;
      if (v !== s.points.at(-1).v) s.points.push({ t: Math.max(0, at - start), v });
    }
  };
  for (const e of timeline) {
    if (e.type === "mark") { live.add(e.idx); bump(e.by, "marks"); }
    else if (e.type === "unmark") { live.delete(e.idx); bump(e.by, "marks", -1); }
    else if (e.type === "dispute") { live.delete(e.idx); bump(e.openedBy, "opened"); }
    else if (e.type === "resolve") {
      if (e.result === "upheld") live.add(e.idx);
      else { bump(e.openedBy, "won"); bump(e.markedBy, "wiped"); bump(e.markedBy, "marks", -1); }
    } else if (e.type === "false_bingo") bump(e.player, "falseCalls");
    else if (e.type === "chat") bump(e.player, "chats");
    else continue;
    record(e.at);
  }

  const marked = standing();
  // Drawn once, so the cards don't replay their entrance on every update.
  if (!awardsShown) {
    awardsShown = true;
    const input = {
      players: S.players.filter((p) => p.card).map((p) => ({ ...p, toGo: progress(p.card, marked, room.mode).toGo })),
      timeline,
      votes,
      events: S.events,
      mode: room.mode,
      start,
      end: start + duration,
    };
    const awards = gameAwards(input);
    $("#facts").replaceChildren(...gameFacts(input).map((f) => h("div", { class: "fact", dataset: { fact: f.id } }, h("b", null, f.value), h("span", null, f.label))));
    $("#awards").replaceChildren(
      ...awards.map((award, i) => {
        const p = playerOf(award.playerId);
        const node = h(
          "li",
          { class: `award ${p.id === S.me ? "mine" : ""}`, dataset: { award: award.id } },
          h("span", { class: "medal", "aria-hidden": "true" }, award.emoji),
          h("span", { class: "title" }, award.title),
          h("span", { class: "winner" }, avatar(p), h("span", { class: "one-line" }, p.name)),
          h("span", { class: "why" }, award.value),
        );
        node.style.setProperty("--i", Math.min(i, 24));
        return node;
      }),
    );
  }
  const order = [...S.players].filter((p) => p.card).sort((a, b) => (a.place ?? 99) - (b.place ?? 99) || progress(a.card, marked, room.mode).toGo - progress(b.card, marked, room.mode).toGo);
  const minutes = (ms) => `${Math.floor(ms / 60000)}:${String(Math.floor(ms / 1000) % 60).padStart(2, "0")}`;
  $("#results").replaceChildren(
    h("thead", null, h("tr", null, h("th", null, "Player"), h("th", null, "Result"), h("th", { class: "num" }, "Spotted"), h("th", { class: "num" }, "Disputes won"), h("th", { class: "num" }, "Marks wiped"), h("th", { class: "num" }, "False calls"))),
    h(
      "tbody",
      null,
      order.map((p) => {
        const s = stat.get(p.id);
        const prog = progress(p.card, marked, room.mode);
        return h(
          "tr",
          null,
          h("td", null, h("button", { class: "quiet", onclick: () => showCard(p) }, avatar(p), " ", p.name)),
          h("td", null, p.place ? h("span", null, h("span", { class: "place" }, `${p.place === 1 ? "🏆 " : ""}${ordinal(p.place)}`), h("span", { class: "muted small" }, ` at ${minutes(p.bingoAt - start)}`)) : h("span", { class: "muted" }, `${prog.toGo} to go`)),
          h("td", { class: "num" }, s.marks),
          h("td", { class: "num" }, `${s.won}/${s.opened}`),
          h("td", { class: "num" }, s.wiped),
          h("td", { class: "num" }, s.falseCalls),
        );
      }),
    ),
  );

  const ranked = order.map((p) => series.find((s) => s.id === p.id));
  $("#graphNote").textContent = `Squares filled on each player's best ${MODES[room.mode].name.toLowerCase()} (${need} needed)${ranked.length > MAX_SERIES ? `. Showing the top ${MAX_SERIES}.` : "."}`;
  drawGraph($("#graph"), ranked, { duration, max: need });

  const shown = playerOf(resultsFor) ?? me() ?? order[0];
  if (shown?.card) {
    $("#cardTitle").textContent = shown.id === S.me ? "Your card" : `${shown.name}'s card`;
    syncCard($("#finalCard"), shown.card, { owner: shown.id, win: shown.place ? findBingo(shown.card, marked, room.mode) : null });
  }
}

// ------------------------------------------------------------------ wiring

$("#joinRoom").addEventListener("click", () => join().catch(report));
$("#share").addEventListener("click", async () => {
  // The invite link goes through the route that gives this room its own
  // link preview, then lands back here.
  const url = `${location.origin}/api/j/${code}`;
  try {
    if (navigator.share && matchMedia("(pointer: coarse)").matches) await navigator.share({ title: "Spingo", text: `Join my Spingo room ${code}`, url });
    else { await navigator.clipboard.writeText(url); toast("Invite link copied"); }
  } catch {
    toast(url);
  }
});

/** The middle of a picture as an 800px square JPEG, small enough to send. */
async function squareJpeg(file) {
  const bitmap = await createImageBitmap(file, { imageOrientation: "from-image" });
  const side = Math.min(bitmap.width, bitmap.height);
  const canvas = h("canvas", { width: 800, height: 800 });
  const g = canvas.getContext("2d");
  g.fillStyle = "#fff";
  g.fillRect(0, 0, 800, 800);
  g.drawImage(bitmap, (bitmap.width - side) / 2, (bitmap.height - side) / 2, side, side, 0, 0, 800, 800);
  return new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.85));
}

$("#pickImage").addEventListener("click", () => $("#imageFile").click());
$("#imageFile").addEventListener("change", async (event) => {
  const file = event.target.files[0];
  event.target.value = "";
  if (!file) return;
  try {
    const blob = await squareJpeg(file).catch(() => null);
    if (!blob) return void toast("That file isn't a picture this browser can read");
    const res = await fetch(`/api${path}/image`, { method: "PUT", headers: { "content-type": "image/jpeg" }, body: blob });
    if (!res.ok) return void toast((await res.json().catch(() => null))?.error?.message ?? "Could not save the picture");
    toast("Picture saved");
    reload();
  } catch (err) {
    report(err);
  }
});
$("#clearImage").addEventListener("click", () => api(`${path}/image`, { method: "DELETE" }).then(reload).catch(report));

let settingsTimer = 0;
$("#settings").addEventListener("input", (event) => {
  const form = event.currentTarget;
  if (event.target.type === "file") return;
  clearTimeout(settingsTimer);
  settingsTimer = setTimeout(() => {
    post(`${path}/settings`, { title: form.title.value, home: form.home.value, away: form.away.value, logo: form.logo.value, disputeLimit: form.disputeLimit.value === "" ? 3 : Number(form.disputeLimit.value), listId: form.listId.value, mode: form.mode.value, afterBingo: form.afterBingo.value }).catch(report);
  }, 400);
});
$("#settings").addEventListener("submit", (event) => event.preventDefault());
$("#ready").addEventListener("click", () => post(`${path}/ready`, { ready: !me().ready }).catch(report));
$("#start").addEventListener("click", () => post(`${path}/start`).catch(report));
$("#bingo").addEventListener("click", callBingo);
$("#allEvents").addEventListener("click", showEvents);
// Leaving the page with a dab still held: send it on the way out.
window.addEventListener("pagehide", () => {
  for (const [idx, hold] of held) {
    clearTimeout(hold.timer);
    fetch(`/api${path}/mark`, { method: "POST", keepalive: true, headers: { "content-type": "application/json" }, body: JSON.stringify({ idx }) }).catch(() => {});
  }
  held.clear();
});
$("#end").addEventListener("click", () => { if (confirm("End the game for everyone?")) post(`${path}/end`).catch(report); });
$("#reactions").append(...REACTIONS.map((emoji) => h("button", { type: "button", title: `React ${emoji}`, onclick: () => { burst(emoji, 1); post(`${path}/react`, { emoji }).catch(() => {}); } }, emoji)));
$("#chat").addEventListener("submit", async (event) => {
  event.preventDefault();
  const input = event.target.text;
  const text = input.value.trim();
  if (!text) return;
  input.value = "";
  try {
    await post(`${path}/chat`, { text });
  } catch (err) {
    input.value = text;
    report(err);
  }
});

begin().catch(report);
