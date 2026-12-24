import { $, CATEGORY, api, ensurePlayer, getPlayer, h, mountWho, report, toast } from "./app.js";
import { EVENTS_PER_GAME } from "./rules.js";

mountWho();
const form = $("#form");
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

async function showLists() {
  $("#editor").hidden = true;
  $("#browse").hidden = false;
  const { lists } = await api("/lists");
  $("#lists").replaceChildren(
    ...lists.map((l) =>
      h(
        "li",
        null,
        h("a", { class: "grow", href: `#${l.id}`, onclick: (event) => { event.preventDefault(); open(l.id).catch(report); } }, l.name),
        l.sport && h("span", { class: "small muted" }, l.sport),
        h("span", { class: "chip" }, `${l.count} events`),
        h("span", { class: `chip ${l.mine ? "good" : ""}` }, l.visibility === "builtin" ? "Built in" : l.mine ? (l.visibility === "group" ? l.groupName : l.visibility === "public" ? "Yours · public" : "Yours") : l.groupName ?? `by ${l.ownerName ?? "someone"}`),
      ),
    ),
  );
}

async function fillGroups() {
  const groups = (await getPlayer()) ? (await api("/groups")).groups : [];
  form.groupId.replaceChildren(...groups.map((g) => h("option", { value: g.id }, g.name)));
  form.visibility.querySelector("[value=group]").disabled = groups.length === 0;
}

async function open(listId) {
  const list = listId ? await api(`/lists/${listId}`) : { name: "", sport: "", visibility: "private", mine: true, events: Array.from({ length: EVENTS_PER_GAME }, () => ({ text: "", category: "play" })) };
  await fillGroups();
  editing = listId ? { id: listId, mine: list.mine } : null;
  const readOnly = !list.mine;
  $("#editorTitle").textContent = !listId ? "New list" : readOnly ? list.name : "Edit list";
  form.name.value = list.name;
  form.sport.value = list.sport;
  form.visibility.value = list.visibility === "builtin" ? "public" : list.visibility;
  if (list.groupId) form.groupId.value = list.groupId;
  for (const field of [form.name, form.sport, form.visibility, form.groupId]) field.disabled = readOnly;
  $("#groupPick").hidden = form.visibility.value !== "group";
  $("#events").replaceChildren(...list.events.map((e) => row(e, readOnly)));
  $("#add").hidden = $("#paste").hidden = $("#save").hidden = readOnly;
  $("#remove").hidden = readOnly || !listId;
  $("#copy").hidden = !readOnly;
  count();
  $("#browse").hidden = true;
  $("#editor").hidden = false;
}

$("#new").addEventListener("click", () => ensurePlayer().then(() => open(null)).catch(report));
$("#back").addEventListener("click", () => showLists().catch(report));
$("#add").addEventListener("click", () => { const node = row(); $("#events").append(node); node.querySelector("input").focus(); count(); });
$("#events").addEventListener("input", count);
form.visibility.addEventListener("change", () => ($("#groupPick").hidden = form.visibility.value !== "group"));

$("#paste").addEventListener("click", () => {
  const area = h("textarea", { rows: 10, placeholder: "One event per line" });
  const dialog = h(
    "dialog",
    { class: "wide", onclose: () => dialog.remove() },
    h("div", { class: "stack" }, h("h3", null, "Paste events"), area, h("div", { class: "row" }, h("button", { class: "primary", onclick: () => {
      const lines = area.value.split("\n").map((s) => s.trim()).filter(Boolean);
      for (const node of [...$("#events").children]) if (!node.querySelector("[name=text]").value.trim()) node.remove();
      $("#events").append(...lines.map((text) => row({ text, category: "play" })));
      count();
      dialog.close();
    } }, "Add them"), h("button", { onclick: () => dialog.close() }, "Cancel"))),
  );
  document.body.append(dialog);
  dialog.showModal();
});

form.addEventListener("submit", async (event) => {
  event.preventDefault();
  try {
    await ensurePlayer();
    const body = { name: form.name.value, sport: form.sport.value, visibility: form.visibility.value, groupId: form.groupId.value, events: readEvents() };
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

$("#copy").addEventListener("click", async () => {
  try {
    await ensurePlayer();
    const events = readEvents();
    const name = `${form.name.value} (copy)`.slice(0, 60);
    await open(null);
    form.name.value = name;
    $("#events").replaceChildren(...events.map((e) => row(e)));
    count();
  } catch (err) {
    report(err);
  }
});

showLists().catch(report);
