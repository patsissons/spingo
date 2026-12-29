import { $, CATEGORY, actions, api, ensurePlayer, getPlayer, h, modal, mountWho, report, toast } from "./app.js";
import { EVENTS_PER_GAME } from "./rules.js";

mountWho();
const form = $("#form");
let viewed = null; // the list on screen, as loaded
let editing = null; // the list being edited: null (new) or { id, mine }

function row(event = { text: "", category: "play" }, readOnly = false) {
  const select = h("select", { name: "category", disabled: readOnly, "aria-label": "Kind of event" }, Object.entries(CATEGORY).map(([key, c]) => h("option", { value: key }, `${c.icon} ${c.label}`)));
  select.value = event.category;
  const node = h(
    "div",
    { class: "ev" },
    h("input", { name: "text", maxLength: 80, value: event.text, readOnly, placeholder: "Something that might happen", "aria-label": "Event" }),
    select,
    !readOnly && h("button", { type: "button", class: "quiet", title: "Remove", onclick: () => { node.remove(); count(); } }, "✕"),
  );
  return node;
}

const readEvents = () => [...$("#events").children].map((node) => ({ text: node.querySelector("[name=text]").value.trim(), category: node.querySelector("[name=category]").value })).filter((e) => e.text);

function count() {
  const n = readEvents().length;
  $("#count").textContent = n < EVENTS_PER_GAME ? `${n} events: ${EVENTS_PER_GAME - n} more needed` : `${n} events`;
}

// Which lists the page shows. "All" is every list you can use, public
// lists by other people included; it is on exactly when the rest are off.
const filters = { builtin: true, groups: true, mine: true };
let allLists = [];

const showsAll = () => !Object.values(filters).some(Boolean);

function drawLists() {
  const all = showsAll();
  for (const button of $("#filters").children) {
    const key = button.dataset.filter;
    const on = key === "all" ? all : filters[key];
    button.setAttribute("aria-pressed", String(on));
    button.disabled = key === "all" && all;
  }
  const lists = allLists.filter((l) => all || (filters.builtin && l.visibility === "builtin") || (filters.mine && l.mine) || (filters.groups && l.groupNames.length > 0));
  $("#noLists").hidden = lists.length > 0;
  $("#lists").replaceChildren(
    ...lists.map((l) => {
      const show = (event) => { event.preventDefault(); open(l.id).catch(report); };
      const groups = l.groupNames.length > 1 ? `${l.groupNames[0]} +${l.groupNames.length - 1}` : l.groupNames[0];
      return h(
        "li",
        { class: "link", onclick: show },
        h("a", { class: "grow", href: `#${l.id}`, onclick: show }, l.name),
        l.sport && h("span", { class: "small muted hide-narrow" }, l.sport),
        h("span", { class: "chip" }, `${l.count} events`),
        groups && h("span", { class: "chip hide-narrow", title: l.groupNames.join(", ") }, groups),
        (l.mine || !groups) && h("span", { class: `chip hide-narrow ${l.mine ? "good" : ""}` }, l.visibility === "builtin" ? "Built in" : l.mine ? (l.visibility === "public" ? "Yours · public" : "Yours") : `by ${l.ownerName ?? "someone"}`),
      );
    }),
  );
}

$("#filters").addEventListener("click", (event) => {
  const key = event.target.closest("button")?.dataset.filter;
  if (!key) return;
  // All turns the others off. Turning the last of the others off is All.
  if (key === "all") for (const name of Object.keys(filters)) filters[name] = false;
  else filters[key] = !filters[key];
  drawLists();
});

async function showLists() {
  $("#editor").hidden = true;
  $("#browse").hidden = false;
  allLists = (await api("/lists")).lists;
  drawLists();
}

async function fillGroups(chosen = []) {
  const groups = (await getPlayer()) ? (await api("/groups")).groups : [];
  $("#groupPick").hidden = groups.length === 0;
  $("#groupChecks").replaceChildren(
    ...groups.map((g) => h("label", { class: "check" }, h("input", { type: "checkbox", name: "groupIds", value: g.id, checked: chosen.includes(g.id) }), g.name)),
  );
}

const readGroups = () => [...form.querySelectorAll("[name=groupIds]:checked")].map((box) => box.value);

async function open(listId) {
  const list = listId ? await api(`/lists/${listId}`) : { name: "", sport: "", visibility: "private", mine: true, events: Array.from({ length: EVENTS_PER_GAME }, () => ({ text: "", category: "play" })) };
  await fillGroups(list.groupIds ?? []);
  editing = listId ? { id: listId, mine: list.mine } : null;
  const readOnly = !list.mine;
  $("#editorTitle").textContent = !listId ? "New list" : readOnly ? list.name : "Edit list";
  $("#view").hidden = !readOnly;
  form.hidden = readOnly;
  if (readOnly) {
    $("#viewNote").textContent = `${list.events.length} events${list.sport ? ` · ${list.sport}` : ""}. ${list.visibility === "builtin" ? "A built-in list: you can't change it, but you can copy it." : `Someone else's list${list.groupNames.length ? `, shared with ${list.groupNames.join(", ")}` : ""}: copy it to make changes.`}`;
    $("#viewEvents").replaceChildren(
      ...Object.entries(CATEGORY)
        .map(([key, c]) => ({ c, events: list.events.filter((e) => e.category === key) }))
        .filter((g) => g.events.length)
        .map((g) => h("div", null, h("h3", null, `${g.c.icon} ${g.c.label} (${g.events.length})`), h("ul", null, g.events.map((e) => h("li", null, e.text))))),
    );
  }
  form.name.value = list.name;
  form.sport.value = list.sport;
  form.visibility.value = list.visibility === "public" ? "public" : "private";
  $("#events").replaceChildren(...(readOnly ? [] : list.events.map((e) => row(e))));
  $("#remove").hidden = !listId;
  $("#duplicate").hidden = !listId;
  viewed = list;
  count();
  $("#browse").hidden = true;
  $("#editor").hidden = false;
}

$("#new").addEventListener("click", () => ensurePlayer().then(() => open(null)).catch(report));
$("#back").addEventListener("click", () => showLists().catch(report));
// The same button sits above and below the events.
for (const button of [$("#add"), $("#addBottom")])
  button.addEventListener("click", () => { const node = row(); $("#events").append(node); node.querySelector("input").focus(); count(); });
$("#events").addEventListener("input", count);

/** "Beer commercial | ad" -> { text, category }. The kind is optional. */
const KINDS = { play: "play", field: "play", announcer: "announcer", announcers: "announcer", ad: "ad", ads: "ad", other: "other" };
function parseLine(line, fallback) {
  const bar = line.lastIndexOf("|");
  const kind = bar < 0 ? null : KINDS[line.slice(bar + 1).trim().toLowerCase()];
  return kind ? { text: line.slice(0, bar).trim(), category: kind } : { text: line.trim(), category: fallback };
}

$("#paste").addEventListener("click", () => {
  const area = h("textarea", { rows: 9, placeholder: "Power play goal\n\"Gets pucks deep\" | announcer\nTruck commercial | ad" });
  const kind = h("select", { "aria-label": "Kind for lines without one" }, Object.entries(CATEGORY).map(([key, c]) => h("option", { value: key }, `${c.icon} ${c.label}`)));
  modal(
    (close) => [
      h("h3", null, "Paste events"),
      h("p", { class: "small" }, "One event per line. To set its kind, end the line with a bar and one of ", h("b", null, "play"), ", ", h("b", null, "announcer"), ", ", h("b", null, "ad"), " or ", h("b", null, "other"), ":"),
      h("div", { class: "eg" }, "Power play goal | play\n\"Gets pucks deep\" | announcer\nTruck commercial | ad\nMascot appears | other"),
      area,
      h("label", null, "Lines without a kind are", kind),
      actions(
        h("button", {
          class: "primary",
          onclick: () => {
            const events = area.value.split("\n").filter((line) => line.trim()).map((line) => parseLine(line, kind.value)).filter((e) => e.text);
            for (const node of [...$("#events").children]) if (!node.querySelector("[name=text]").value.trim()) node.remove();
            $("#events").append(...events.map((e) => row(e)));
            count();
            close();
          },
        }, "Add them"),
        h("button", { onclick: close }, "Cancel"),
      ),
    ],
    { wide: true },
  );
});

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  try {
    await ensurePlayer();
    const body = { name: form.name.value, sport: form.sport.value, visibility: form.visibility.value, groupIds: readGroups(), events: readEvents() };
    await api(editing ? `/lists/${editing.id}` : "/lists", { method: editing ? "PUT" : "POST", body });
    toast("List saved");
    await showLists();
  } catch (err) {
    report(err);
  }
});

$("#remove").addEventListener("click", async () => {
  if (!confirm("Delete this list? Games already played keep their events.")) return;
  try {
    await api(`/lists/${editing.id}`, { method: "DELETE" });
    await showLists();
  } catch (err) {
    report(err);
  }
});

/** Opens a new, unsaved list that starts as a copy of another. */
async function startCopy({ name, sport, events }) {
  await ensurePlayer();
  await open(null);
  form.name.value = `${name} (copy)`.slice(0, 60);
  form.sport.value = sport;
  $("#events").replaceChildren(...events.map((e) => row(e)));
  count();
}

$("#copy").addEventListener("click", () => startCopy(viewed).catch(report));
// Your own list: copy it as it stands in the editor, saved or not.
$("#duplicate").addEventListener("click", () =>
  startCopy({ name: form.name.value.trim() || viewed.name, sport: form.sport.value, events: readEvents() })
    .then(() => { toast("This is a copy. Save it to keep it."); form.name.select(); })
    .catch(report));

showLists().catch(report);
