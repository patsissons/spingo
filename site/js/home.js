import { $, api, ensurePlayer, getPlayer, h, mountWho, ordinal, post, report, toast } from "./app.js";
import { MODES, normaliseCode } from "./rules.js";
import { ago } from "./text.js";

mountWho();

$("#join").addEventListener("submit", (event) => {
  event.preventDefault();
  const code = normaliseCode(event.target.code.value);
  if (!code) return void toast("Room codes are 4 letters or numbers");
  location.href = `/room/${code}`;
});

const create = $("#create");
for (const [key, mode] of Object.entries(MODES)) {
  create.mode.append(h("option", { value: key }, `${mode.name}: ${mode.blurb.toLowerCase()}`));
}

async function fillChoices() {
  const { lists } = await api("/lists");
  create.listId.replaceChildren(
    ...lists.map((l) => h("option", { value: l.id }, `${l.name} (${l.count})${l.visibility === "builtin" ? "" : l.mine ? " · yours" : l.groupNames.length ? ` · ${l.groupNames.join(", ")}` : ""}`)),
  );
  if (!(await getPlayer())) return;
  const { groups } = await api("/groups");
  $("#groupField").hidden = groups.length === 0;
  create.groupId.replaceChildren(
    h("option", { value: "" }, "No group"),
    ...groups.map((g) => h("option", { value: g.id }, g.name)),
  );
}

create.addEventListener("submit", async (event) => {
  event.preventDefault();
  try {
    await ensurePlayer();
    const { code } = await post("/rooms", {
      title: create.title.value,
      listId: create.listId.value,
      mode: create.mode.value,
      afterBingo: create.afterBingo.value,
      groupId: create.groupId.value,
    });
    location.href = `/room/${code}`;
  } catch (err) {
    report(err);
  }
});

async function fillRooms() {
  if (!(await getPlayer())) return;
  const { rooms } = await api("/rooms");
  $("#recent").hidden = rooms.length === 0;
  // Every row's time gets the width of the widest it could show: three
  // digits of the longest unit, measured in the list's own font.
  const probe = h("span", { class: "small muted when", style: "position:absolute;visibility:hidden;width:auto" }, "888 months ago");
  $("#rooms").append(probe);
  $("#rooms").style.setProperty("--when", `${Math.ceil(probe.getBoundingClientRect().width)}px`);
  $("#rooms").replaceChildren(
    ...rooms.slice(0, 12).map((r) =>
      h(
        "li",
        null,
        h("a", { class: "grow", href: `/room/${r.code}` }, r.title || `Room ${r.code}`),
        r.place && h("span", { class: "chip good" }, ordinal(r.place)),
        h("span", { class: `chip ${r.status === "live" ? "live" : ""}` }, r.status === "lobby" ? "Lobby" : r.status === "live" ? "Live" : "Finished"),
        // When it was played, or made if it has not started. Hover for the date, in this device's timezone.
        h("span", { class: "small muted when", title: new Date(r.started ?? r.created).toLocaleString(undefined, { dateStyle: "medium", timeStyle: "short" }) }, ago(r.started ?? r.created)),
      ),
    ),
  );
}

fillChoices().catch(report);
fillRooms().catch(report);
document.addEventListener("player", () => { fillChoices().catch(report); fillRooms().catch(report); });
