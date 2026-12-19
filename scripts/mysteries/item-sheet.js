import {
  AWAKENED, EGO_ICON, MANIFESTED, MAX_SP_STEPS, MODULE_ID, epMaxOf, isAwakened, isManifestedItem, kindOf, kindsOf, mysteryOf, rankOf,
  spCostOf, spSteps, t,
} from "./common.js";

const esc = (s) => foundry.utils.escapeHTML(String(s ?? ""));
const TYPES = Object.keys(AWAKENED);
const DAMAGE = ["weapon", "slash", "pierce", "blunt"];

export function registerItemSheet() {
  Hooks.on("renderPMTTRPGItemSheet", (app, element) => {
    const root = element instanceof HTMLElement ? element : element?.[0];
    const item = app.document;
    if (!root || !item) return;
    try {
      if (isAwakened(item)) awakenedTab(app, root, item);
      else if (isManifestedItem(item)) manifestedTab(app, root, item);
      else if (["weapon", "outfit", "tool"].includes(item.type)) permanentSetting(app, root, item);
    } catch (err) {
      console.error("project-moon-compendium | Mystery item sheet failed", err);
    }
  });
}

const setMystery = (item, patch) => item.setFlag(MODULE_ID, "mystery", { ...(mysteryOf(item) ?? {}), ...patch });

function title(root, text) {
  const h = root.querySelector(".window-title");
  if (h) h.textContent = text;
}

function readout(label, value) {
  return `<div class="resource"><label>${label}</label><input class="disabled" type="text" value="${esc(value)}" readonly></div>`;
}

function diceText(item, type) {
  const r = rankOf(item);
  const a = AWAKENED[type];
  if (a.die === "attack") return t("DiceAttack", { sides: a.sides });
  return t(a.die === "block" ? "DiceBlock" : "DiceEvade", { sides: a.sides, power: a.power(r) });
}

function awakenedTab(app, root, item) {
  const tab = root.querySelector(".tab[data-tab=properties]");
  if (!tab || tab.querySelector(".pmc-mystery-form")) return;
  title(root, t("AwakenedWindow", { name: item.name }));
  const nav = root.querySelector("nav [data-tab=properties]");
  if (nav) nav.textContent = t("TabMystery");
  const m = mysteryOf(item);
  const type = TYPES.includes(m.type) ? m.type : "melee";
  const editable = app.isEditable;
  const steps = spSteps(item);
  const isAttack = AWAKENED[type].die === "attack";
  tab.innerHTML = `<div class="pmc-mystery-form">
    <div class="resource-header">
      ${readout(t("MysteryRank"), rankOf(item))}
      <div class="resource"><label>${t("SpCost")}</label>
        <div class="pmc-sp-step"><button type="button" data-step="-1" ${editable && steps > 0 ? "" : "disabled"} aria-label="${t("LessSp")}">−</button>
        <input class="disabled" type="text" value="${spCostOf(item)}" readonly><button type="button" data-step="1" ${editable && steps < MAX_SP_STEPS ? "" : "disabled"} aria-label="${t("MoreSp")}">+</button></div></div>
      ${readout(t("EP"), epMaxOf(item))}
    </div>
    <p class="pmc-mystery-note">${t("SpNote", { rank: rankOf(item) })}</p>
    <div class="resource-list">
      <div class="resource"><label>${t("MysteryType")}</label><select data-field="type" ${editable ? "" : "disabled"}>
        ${TYPES.map((k) => `<option value="${k}" ${k === type ? "selected" : ""}>${t(`Type.${k}`)}</option>`).join("")}</select></div>
      <div class="resource"><label>${t("Dice")}</label><span class="pmc-readout">${diceText(item, type)}</span></div>
      ${type === "mass" ? `<div class="resource"><label>${t("Targets")}</label><span class="pmc-readout">${t("MassTargets", { n: rankOf(item) })}</span></div>` : ""}
      ${isAttack ? `<div class="resource"><label>${t("DamageType")}</label><select data-field="damageType" ${editable ? "" : "disabled"}>
        ${DAMAGE.map((k) => `<option value="${k}" ${k === (m.damageType ?? "weapon") ? "selected" : ""}>${t(`Damage.${k}`)}</option>`).join("")}</select></div>
      <div class="resource"><label>${t("Range")}</label><span class="pmc-readout">${t("Squares", { n: AWAKENED[type].range })}</span></div>` : ""}
    </div>
    ${type === "mass" ? `<p class="pmc-mystery-note">${t("MassNote")}</p>` : ""}
  </div>`;
  for (const btn of tab.querySelectorAll("[data-step]")) {
    btn.addEventListener("click", () => setMystery(item, { steps: Math.min(MAX_SP_STEPS, Math.max(0, steps + Number(btn.dataset.step))) }));
  }
  tab.querySelector("[data-field=type]")?.addEventListener("change", async (ev) => {
    const next = ev.target.value;
    // Keep the stored Skill Type in step so anything reading the source agrees with the prepared one.
    await item.update({ "system.skillType": AWAKENED[next].skillType, [`flags.${MODULE_ID}.mystery.type`]: next });
  });
  tab.querySelector("[data-field=damageType]")?.addEventListener("change", (ev) => setMystery(item, { damageType: ev.target.value }));
}

function manifestedTab(app, root, item) {
  const tab = root.querySelector(".tab[data-tab=augment]");
  if (!tab || tab.querySelector(".pmc-mystery-form")) return;
  title(root, t("ManifestedWindow", { name: item.name }));
  const nav = root.querySelector("nav [data-tab=augment]");
  if (nav) nav.textContent = t("TabManifested");
  const m = mysteryOf(item);
  const editable = app.isEditable;
  tab.innerHTML = `<div class="pmc-mystery-form">
    <div class="resource-header">${readout(t("MysteryRank"), rankOf(item))}${readout(t("EP"), epMaxOf(item))}</div>
    <p class="pmc-mystery-note">${t("ManifestedEpNote")}</p>
    <div class="resource-list">
      <div class="resource"><label>${t("ManifestedName")}</label><input type="text" data-field="name" value="${esc(m.name)}" placeholder="${t("Optional")}" ${editable ? "" : "disabled"}></div>
      <div class="resource"><label>${t("ManifestedToken")}</label><span class="pmc-token-pick">
        ${m.token ? `<img src="${esc(m.token)}" alt="">` : ""}
        <button type="button" data-action-pmc="pick" ${editable ? "" : "disabled"}>${t("ChooseImage")}</button>
        ${m.token ? `<button type="button" data-action-pmc="clear" ${editable ? "" : "disabled"} aria-label="${t("ClearImage")}"><i class="fa-solid fa-xmark"></i></button>` : ""}</span></div>
      <div class="resource"><label>${t("StatusWhileActive")}</label><span class="pmc-readout"><img src="${EGO_ICON}" alt="">${MANIFESTED}</span></div>
    </div>
    <p class="pmc-mystery-note">${t("ManifestedNote")}</p>
  </div>`;
  tab.querySelector("[data-field=name]")?.addEventListener("change", (ev) => setMystery(item, { name: ev.target.value.trim() || null }));
  tab.querySelector("[data-action-pmc=pick]")?.addEventListener("click", () => {
    const FP = foundry.applications.apps.FilePicker.implementation;
    new FP({ type: "image", current: m.token ?? "", callback: (path) => setMystery(item, { token: path }) }).render(true);
  });
  tab.querySelector("[data-action-pmc=clear]")?.addEventListener("click", () => setMystery(item, { token: null }));
}

// Each gear sheet names its main tab differently.
const GEAR_TAB = { weapon: "properties", outfit: "defenses", tool: "details" };

function permanentSetting(app, root, item) {
  const tab = root.querySelector(`.tab[data-tab=${GEAR_TAB[item.type]}]`);
  const list = tab?.querySelector(".resource-list");
  if (!list || list.querySelector(".pmc-mystery-select")) return;
  const kind = kindOf(item);
  if (!kind && item.actor && !kindsOf(item.actor).permanent) return;
  const editable = app.isEditable;
  const options = ["none", "permanent", ...(item.type === "weapon" ? ["dual"] : [])];
  const row = document.createElement("div");
  row.className = "resource pmc-mystery-select";
  row.innerHTML = `<label>${t("Mystery")}</label><select ${editable ? "" : "disabled"}>
    ${options.map((k) => `<option value="${k}" ${(kind ?? "none") === k ? "selected" : ""}>${t(`Permanent.${k}`)}</option>`).join("")}</select>`;
  list.prepend(row);
  row.querySelector("select").addEventListener("change", async (ev) => {
    const next = ev.target.value;
    if (next === "none") {
      await unpair(item);
      return item.unsetFlag(MODULE_ID, "mystery");
    }
    if (next !== "dual") await unpair(item);
    if (next === "dual" && ["off2h", "def2h"].includes(item.system.handProperty)) await item.update({ "system.handProperty": "off1h" });
    return setMystery(item, { kind: next });
  });
  if (!kind) return;

  if (kind === "dual") {
    const others = item.actor?.items.filter((i) => i.type === "weapon" && i.id !== item.id) ?? [];
    const pair = mysteryOf(item)?.pair;
    const pairRow = document.createElement("div");
    pairRow.className = "resource pmc-mystery-select";
    pairRow.innerHTML = `<label>${t("PairedWith")}</label><select ${editable ? "" : "disabled"}><option value="">${t("NoPair")}</option>
      ${others.map((w) => `<option value="${w.id}" ${w.id === pair ? "selected" : ""}>${esc(w.name)}</option>`).join("")}</select>`;
    row.after(pairRow);
    pairRow.querySelector("select").addEventListener("change", (ev) => pairWith(item, ev.target.value || null));
    const hand = list.querySelector("select[name='system.handProperty']");
    if (hand) for (const o of hand.options) if (["off2h", "def2h"].includes(o.value)) o.disabled = true;
  }
  const rankInput = tab.querySelector("input[name='system.rank']");
  if (rankInput) {
    rankInput.value = rankOf(item);
    rankInput.readOnly = true;
    rankInput.classList.add("disabled");
  }
  tab.querySelector(".resource-header")?.insertAdjacentHTML("afterend",
    `<p class="pmc-mystery-note">${t(`PermanentNote.${kind === "dual" ? "dual" : item.type}`, { rank: rankOf(item), ep: epMaxOf(item) })}</p>`);
}

// Dual Weapons are one Mystery: both halves point at each other.
async function pairWith(item, otherId) {
  await unpair(item);
  if (!otherId) return setMystery(item, { kind: "dual", pair: null });
  const other = item.actor.items.get(otherId);
  await unpair(other);
  await setMystery(item, { kind: "dual", pair: otherId });
  await other.update({ [`flags.${MODULE_ID}.mystery`]: { kind: "dual", pair: item.id }, ...(["off2h", "def2h"].includes(other.system.handProperty) ? { "system.handProperty": "off1h" } : {}) });
}

async function unpair(item) {
  const pairId = mysteryOf(item)?.pair;
  const other = pairId && item.actor?.items.get(pairId);
  if (other && mysteryOf(other)?.pair === item.id) await other.update({ [`flags.${MODULE_ID}.mystery.pair`]: null });
}
