import { $, api, avatar, ensurePlayer, getPlayer, h, mountWho, post, report, toast } from "./app.js";

mountWho();

async function showGroups() {
  const groups = (await getPlayer()) ? (await api("/groups")).groups : [];
  $("#groups").replaceChildren(
    ...(groups.length
      ? groups.map((g) =>
          h(
            "li",
            null,
            h("b", { class: "grow" }, g.name),
            h("span", { class: "small muted" }, `${g.members} ${g.members === 1 ? "member" : "members"}`),
            h("button", { class: "tiny", title: "Copy the invite code", onclick: () => navigator.clipboard.writeText(g.invite).then(() => toast(`Invite code ${g.invite} copied`), () => toast(`Invite code: ${g.invite}`)) }, g.invite),
            h("button", { class: "quiet", onclick: async () => { if (!confirm(`Leave ${g.name}?`)) return; await api(`/groups/${g.id}`, { method: "DELETE" }).catch(report); showGroups().catch(report); } }, "Leave"),
          ),
        )
      : [h("li", { class: "muted" }, "You're not in a group yet.")]),
  );
  const scope = $("#scope");
  const current = scope.value;
  scope.replaceChildren(h("option", { value: "" }, "Everyone"), ...groups.map((g) => h("option", { value: g.id }, g.name)));
  scope.value = groups.some((g) => g.id === current) ? current : "";
}

async function showBoard() {
  const group = $("#scope").value;
  const { leaderboard } = await api(`/leaderboard${group ? `?group=${encodeURIComponent(group)}` : ""}`);
  const mine = (await getPlayer())?.id;
  $("#boardEmpty").hidden = leaderboard.length > 0;
  $("#board").replaceChildren(
    ...(leaderboard.length
      ? [
          h("thead", null, h("tr", null, h("th", null, "#"), h("th", null, "Player"), h("th", { class: "num" }, "Wins"), h("th", { class: "num" }, "Bingos"), h("th", { class: "num" }, "Games"))),
          h("tbody", null, leaderboard.map((p, i) => h("tr", null, h("td", { class: "place" }, i + 1), h("td", null, h("span", { class: "row", style: "flex-wrap:nowrap" }, avatar(p), h(p.id === mine ? "b" : "span", null, p.name))), h("td", { class: "num" }, p.wins), h("td", { class: "num" }, p.bingos), h("td", { class: "num" }, p.games)))),
        ]
      : []),
  );
}

$("#make").addEventListener("submit", async (event) => {
  event.preventDefault();
  try {
    await ensurePlayer();
    const group = await post("/groups", { name: event.target.name.value });
    event.target.reset();
    toast(`Made ${group.name}. Invite code: ${group.invite}`);
    await showGroups();
  } catch (err) {
    report(err);
  }
});

$("#joinGroup").addEventListener("submit", async (event) => {
  event.preventDefault();
  try {
    await ensurePlayer();
    const group = await post("/groups", { invite: event.target.invite.value });
    event.target.reset();
    toast(`Joined ${group.name}`);
    await showGroups();
  } catch (err) {
    report(err);
  }
});

$("#scope").addEventListener("change", () => showBoard().catch(report));
document.addEventListener("player", () => showGroups().catch(report));
showGroups().then(showBoard).catch(report);
