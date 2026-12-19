import {
  EGO_ICON, KINDS, MODULE_ID, SP_ICON, activeManifest, isAwakened, isManifestedItem, isPermanent, kindOf, kindsOf, mysteryOf, t,
} from "./common.js";
import { toggleManifest } from "./manifest.js";

const esc = (s) => foundry.utils.escapeHTML(String(s ?? ""));

export function registerActorSheet() {
  Hooks.on("renderPMTTRPGCharacterSheet", (app, element) => {
    const root = element instanceof HTMLElement ? element : element?.[0];
    if (!root || !app.document) return;
    try {
      injectKinds(app, root);
      injectAwakened(app, root);
      tagPermanent(app, root);
      injectManifested(app, root);
    } catch (err) {
      console.error("project-moon-compendium | Mystery sheet injection failed", err);
    }
  });
}

function injectKinds(app, root) {
  const actor = app.document;
  const anchor = root.querySelector(".pmc-emotion-section") ?? root.querySelector(".equipment-section--initiative");
  if (!anchor || root.querySelector(".pmc-mystery-kinds")) return;
  const kinds = kindsOf(actor);
  const editable = app.isEditable;
  const canManifest = kinds.manifested && actor.items.some(isManifestedItem);
  const on = !!activeManifest(actor);
  const section = document.createElement("section");
  section.className = "equipment-section pmc-emotion-section pmc-mystery-kinds";
  section.innerHTML = `<header class="tab-section-header">
      <h3 class="tab-section-title">${t("Mysteries")}</h3>
      <div class="pmc-emotion-inline pmc-kind-boxes">
        ${KINDS.map((k) => `<label><input type="checkbox" data-kind="${k}" ${kinds[k] ? "checked" : ""} ${editable ? "" : "disabled"}> ${t(`Kind.${k}`)}</label>`).join("")}
      </div>
      <button type="button" class="initiative-roll pmc-open-panel pmc-manifest-btn ${on ? "active" : ""}" ${canManifest && actor.isOwner ? "" : "disabled"}
        data-tooltip="${t(on ? "EndManifestHint" : "ManifestHint")}"><img src="${EGO_ICON}" alt=""> ${t(on ? "EndManifest" : "Manifest")}</button>
    </header>`;
  anchor.after(section);
  for (const box of section.querySelectorAll("input[data-kind]")) {
    box.addEventListener("change", () => actor.setFlag(MODULE_ID, "mysteryKinds", { ...kindsOf(actor), [box.dataset.kind]: box.checked }));
  }
  section.querySelector(".pmc-manifest-btn").addEventListener("click", () => toggleManifest(actor));
}

// A section shaped like the system's own, holding the rows the system already drew for these items.
function sectionBefore(target, { cls, title, button, help }) {
  const s = document.createElement("section");
  s.className = `equipment-section ${cls}`;
  s.innerHTML = `<header class="tab-section-header"><h3 class="tab-section-title">${title}</h3>${button ? `<button type="button" class="pmc-add-mystery">${button}</button>` : ""}</header>
    ${help ? `<p class="help-text">${help}</p>` : ""}<ol class="items-list"></ol>`;
  target.before(s);
  return s;
}

async function createMysteryItem(actor, type, mystery, name) {
  const [item] = await actor.createEmbeddedDocuments("Item", [{ name, type, img: EGO_ICON, flags: { [MODULE_ID]: { mystery } } }]);
  item?.sheet.render({ force: true });
}

function injectAwakened(app, root) {
  const actor = app.document;
  const skills = root.querySelector(".equipment-section--skills");
  const items = actor.items.filter(isAwakened);
  if (!skills || root.querySelector(".pmc-awakened-section") || (!kindsOf(actor).awakened && !items.length)) return;
  const s = sectionBefore(skills, { cls: "pmc-awakened-section", title: t("AwakenedTitle"), button: app.isEditable ? t("AddAwakened") : null, help: t("AwakenedHelp") });
  const list = s.querySelector(".items-list");
  for (const item of items) {
    const row = skills.querySelector(`li[data-item-id="${item.id}"]`);
    if (!row) continue;
    const lightIcon = row.querySelector(".icon-lightcost");
    if (lightIcon) lightIcon.src = SP_ICON;
    const cost = row.querySelector(".item-lightcost");
    if (cost) cost.textContent = item.system.mysterySpCost;
    const formulas = item.system.alwaysActiveCombatMods?.diceFormulas ?? {};
    const die = Object.values(formulas).find(Boolean);
    // Attack rolls add the Rank on top of the die, like the weapon chips show it.
    const power = (die?.power ?? 0) + (formulas.attack ? Number(item.system.rank) || 0 : 0);
    if (die) row.querySelector(".item-title-row__lead")?.insertAdjacentHTML("beforeend",
      `<span class="item-dice pmc-mystery-dice"><span class="item-dice__inner"><span class="item-dice__label">1d${die.sides}${power ? `+${power}` : ""}</span></span></span>`);
    list.append(row);
  }
  s.querySelector(".pmc-add-mystery")?.addEventListener("click", () =>
    createMysteryItem(actor, "skill", { kind: "awakened", type: "melee", steps: 0 }, t("NewAwakened")));
}

function tagPermanent(app, root) {
  for (const item of app.document.items.filter(isPermanent)) {
    for (const row of root.querySelectorAll(`li[data-item-id="${item.id}"]`)) {
      const name = row.querySelector(".item-name");
      if (!name || row.querySelector(".pmc-ego-tag")) continue;
      name.insertAdjacentHTML("afterend", `<span class="pmc-ego-tag"><img src="${EGO_ICON}" alt="">${t(kindOf(item) === "dual" ? "TagDual" : "TagPermanent")}</span>`);
    }
  }
}

function injectManifested(app, root) {
  const actor = app.document;
  const aug = root.querySelector(".equipment-section--augment");
  const items = actor.items.filter(isManifestedItem);
  if (!aug || root.querySelector(".pmc-manifested-section") || (!kindsOf(actor).manifested && !items.length)) return;
  const s = sectionBefore(aug, { cls: "pmc-manifested-section", title: t("ManifestedTitle"), button: app.isEditable ? t("AddManifested") : null, help: t("ManifestedHelp") });
  const list = s.querySelector(".items-list");
  const current = activeManifest(actor)?.itemId;
  for (const item of items) {
    const row = aug.querySelector(`li[data-item-id="${item.id}"]`);
    if (!row) continue;
    const sw = row.querySelector("[data-action=augmentActivate]");
    if (sw) {
      const on = current === item.id;
      const btn = document.createElement("button");
      btn.type = "button";
      btn.className = `item-control tool-equip pmc-manifest-switch ${on ? "tool-equip--on" : ""}`;
      btn.dataset.tooltip = t(on ? "EndManifest" : "Manifest");
      btn.setAttribute("aria-label", t(on ? "EndManifest" : "Manifest"));
      btn.setAttribute("aria-pressed", String(on));
      btn.disabled = !actor.isOwner;
      btn.innerHTML = `<img src="${EGO_ICON}" alt="">`;
      btn.addEventListener("click", () => toggleManifest(actor, item));
      sw.replaceWith(btn);
    }
    const name = mysteryOf(item)?.name;
    if (name) row.querySelector(".item-tags")?.insertAdjacentHTML("beforeend", `<span class="tag">${t("Becomes", { name: esc(name) })}</span>`);
    list.append(row);
  }
  s.querySelector(".pmc-add-mystery")?.addEventListener("click", () =>
    createMysteryItem(actor, "augment", { kind: "manifested" }, t("NewManifested")));
}
