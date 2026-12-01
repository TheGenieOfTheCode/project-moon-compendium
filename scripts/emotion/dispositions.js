import { runAsOwnerOrGM } from "/systems/projectmoonttrpg/module/easy-effects/gm-route.js";
import { alliesOf, sideOf } from "../ally-picker.js";
import {
  DISPOSITIONS, EMOTION, EMOTION_FLAGS, MODULE_ID, canHaveEmotion, dispositionState, eePatch, emotionActive, hasAugmentEffect,
  isImpassioned, t,
} from "./common.js";

const RANDOM = "Random";

export function presetOf(actor) {
  const p = actor?.getFlag(MODULE_ID, "preset") ?? {};
  return { disposition: p.disposition ?? RANDOM, tenacious: p.tenacious ?? "above" };
}

const roll = () => DISPOSITIONS[Math.floor(Math.random() * DISPOSITIONS.length)];

/**
 * Makes the actor's Dispositions exactly { primary, secondary }, shown as statuses.
 * @param {object} state  { primary, secondary, tenacious, bond, rolled }
 */
export async function setDisposition(actor, state) {
  const wanted = new Set([state.primary, state.secondary].filter(Boolean));
  for (const name of DISPOSITIONS) {
    const has = actor.getStatusStacks(name) > 0;
    if (has && !wanted.has(name)) await runAsOwnerOrGM(actor, "setStatusStacks", { statusName: name, amount: 0 });
    if (!has && wanted.has(name)) await runAsOwnerOrGM(actor, "addStatusStacks", { statusName: name, amount: 1 });
  }
  const set = {
    emotion_disposition: state.primary,
    emotion_tenacious: state.tenacious ?? "above",
    emotion_rolled: !!state.rolled,
    // Masochistic's damage reduction lives in its status script, which reads this flag.
    emotion_impassioned: isImpassioned(actor) ? 1 : 0,
  };
  const unset = [];
  if (state.secondary) set.emotion_secondary = state.secondary; else unset.push("emotion_secondary");
  if (state.bond) set.emotion_bond = state.bond; else unset.push("emotion_bond");
  await eePatch(actor, set, unset);
}

export async function clearEmotion(actor) {
  for (const name of [EMOTION, ...DISPOSITIONS]) {
    if (actor.getStatusStacks(name) > 0) await runAsOwnerOrGM(actor, "setStatusStacks", { statusName: name, amount: 0 });
  }
  await eePatch(actor, {}, EMOTION_FLAGS);
}

/** What a preset becomes when combat starts. */
function fromPreset(actor) {
  const preset = presetOf(actor);
  const rolled = preset.disposition === RANDOM;
  const primary = rolled ? roll() : preset.disposition;
  return { primary, secondary: null, tenacious: preset.tenacious, bond: primary === "Possessive" ? firstAllyUuid(actor) : null, rolled };
}

const firstAllyUuid = (actor) => alliesOf(actor)[0]?.uuid ?? null;

function describe(actor, s) {
  const extra = [];
  if (s.primary === "Tenacious" || s.secondary === "Tenacious") extra.push(t(s.tenacious === "below" ? "BelowHalf" : "AboveHalf"));
  if ((s.primary === "Possessive" || s.secondary === "Possessive") && s.bond) extra.push(t("BondWith", { name: fromUuidSync(s.bond)?.name ?? "?" }));
  if (s.secondary) extra.push(t("SecondaryIs", { name: s.secondary }));
  if (s.rolled) extra.push(t("Rolled"));
  return `<li><strong>${foundry.utils.escapeHTML(actor.name)}</strong>: ${s.primary}${extra.length ? ` (${extra.join(", ")})` : ""}</li>`;
}

async function announce(entries) {
  if (!entries.length) return;
  const content = `<section class="damage-taken"><div class="damage-taken__summary"><span class="statements"><strong>${t("DispositionsTitle")}</strong>
    <ul style="margin:4px 0 0;padding-left:1.1em">${entries.map(([a, s]) => describe(a, s)).join("")}</ul></span></div></section>`;
  await ChatMessage.create({ content, speaker: { alias: t("DispositionsTitle") }, flags: { [MODULE_ID]: { emotion: true } } });
}

function combatActors(combat) {
  const seen = new Set();
  const out = [];
  for (const c of combat.combatants) {
    const a = c.actor;
    if (!a || seen.has(a.uuid) || !canHaveEmotion(a)) continue;
    seen.add(a.uuid);
    out.push(a);
  }
  return out;
}

const isActiveGM = () => game.user.isGM && game.users.activeGM?.id === game.user.id;

export function registerDispositions() {
  // Dispositions are set from presets right away; the window only lets the GM change them.
  Hooks.on("combatStart", async (combat) => {
    if (!isActiveGM()) return;
    const entries = [];
    for (const actor of combatActors(combat)) {
      const state = fromPreset(actor);
      await setDisposition(actor, state);
      entries.push([actor, state]);
    }
    if (entries.length) openDispositionWindow(combat, entries);
  });

  // Joining a fight that already started: the preset applies and is announced.
  Hooks.on("createCombatant", async (combatant) => {
    if (!isActiveGM() || !combatant.combat?.started || !emotionActive(combatant.combat)) return;
    const actor = combatant.actor;
    if (!actor || !canHaveEmotion(actor) || dispositionState(actor)) return;
    const state = fromPreset(actor);
    await setDisposition(actor, state);
    await announce([[actor, state]]);
  });

  Hooks.on("deleteCombatant", async (combatant) => {
    if (!isActiveGM() || !combatant.actor) return;
    if (combatant.combat?.combatants.some((c) => c.id !== combatant.id && c.actor?.uuid === combatant.actor.uuid)) return;
    await clearEmotion(combatant.actor);
  });

  Hooks.on("deleteCombat", async (combat) => {
    if (!isActiveGM()) return;
    for (const c of combat.combatants) if (c.actor) await clearEmotion(c.actor);
  });

  Hooks.on("renderPMTTRPGCharacterSheet", (app, element) => injectSheetSection(app, element));
}

// ── Combat-start window ─────────────────────────────────────────────────────
function openDispositionWindow(combat, entries) {
  const optionList = (chosen, withRandom, withNone = false) => [
    ...(withNone ? [["", t("None")]] : []),
    ...DISPOSITIONS.map((d) => [d, d]),
    ...(withRandom ? [[RANDOM, t("Random")]] : []),
  ].map(([v, l]) => `<option value="${v}" ${v === chosen ? "selected" : ""}>${l}</option>`).join("");

  const row =([actor, s], i) => {
    const allies = alliesOf(actor);
    const owner = game.users.find((u) => !u.isGM && actor.testUserPermission(u, "OWNER"));
    const shown = s.rolled ? RANDOM : s.primary;
    return `<tr data-index="${i}">
      <td><img src="${actor.prototypeToken?.texture?.src ?? actor.img}" width="34" height="34" style="border:0;border-radius:4px"></td>
      <td>${foundry.utils.escapeHTML(actor.name)}${owner ? `<div class="pmc-owner">${foundry.utils.escapeHTML(owner.name)}</div>` : ""}</td>
      <td><select name="primary-${i}" class="pmc-primary">${optionList(shown, true)}</select></td>
      <td class="pmc-choice">
        <span class="pmc-when" data-when="Tenacious"><label><input type="radio" name="tenacious-${i}" value="above" ${s.tenacious !== "below" ? "checked" : ""}> ${t("AboveHalf")}</label>
          <label><input type="radio" name="tenacious-${i}" value="below" ${s.tenacious === "below" ? "checked" : ""}> ${t("BelowHalf")}</label></span>
        <span class="pmc-when" data-when="Possessive">${t("Bond")} <select name="bond-${i}">${allies.map((a) => `<option value="${a.uuid}" ${a.uuid === s.bond ? "selected" : ""}>${foundry.utils.escapeHTML(a.name)}</option>`).join("")}</select></span>
      </td>
      <td>${hasAugmentEffect(actor, "Multifaceted") ? `${t("Secondary")} <select name="secondary-${i}">${optionList(s.secondary ?? "", false, true)}</select>` : ""}
        ${isImpassioned(actor) ? `<span class="pmc-badge">${t("Impassioned")}</span>` : ""}</td>
    </tr>`;
  };
  const indexed = entries.map((e, i) => [e, i]);
  const section = (label, list) => (list.length ? `<tr class="pmc-side"><td colspan="5">${label}</td></tr>${list.map(([e, i]) => row(e, i)).join("")}` : "");
  const allies = indexed.filter(([[a]]) => sideOf(a) === CONST.TOKEN_DISPOSITIONS.FRIENDLY);
  const enemies = indexed.filter(([[a]]) => sideOf(a) !== CONST.TOKEN_DISPOSITIONS.FRIENDLY);
  const content = `<table class="pmc-dispositions"><thead><tr><th></th><th>${t("Combatant")}</th><th>${t("Disposition")}</th><th>${t("Choice")}</th><th>${t("Extras")}</th></tr></thead>
    <tbody>${section(t("Allies"), allies)}${section(t("Enemies"), enemies)}</tbody></table>`;

  let settled = false;
  const finish = async (form, mode) => {
    if (settled) return;
    settled = true;
    if (mode === "none") {
      await combat.setFlag(MODULE_ID, "noEmotion", true);
      for (const [actor] of entries) await clearEmotion(actor);
      await ChatMessage.create({ content: `<p>${t("NoEmotionAnnounce")}</p>`, speaker: { alias: t("DispositionsTitle") } });
      return;
    }
    const final = [];
    for (const [[actor, s], i] of indexed) {
      const next = { ...s };
      if (form) {
        const pick = form.querySelector(`[name="primary-${i}"]`)?.value ?? RANDOM;
        if (pick === RANDOM) { if (!s.rolled) { next.primary = roll(); next.rolled = true; } }
        else { next.primary = pick; next.rolled = false; }
        next.tenacious = form.querySelector(`[name="tenacious-${i}"]:checked`)?.value ?? s.tenacious;
        const sec = form.querySelector(`[name="secondary-${i}"]`)?.value;
        next.secondary = sec && sec !== next.primary ? sec : null;
        const possessive = next.primary === "Possessive" || next.secondary === "Possessive";
        next.bond = possessive ? (form.querySelector(`[name="bond-${i}"]`)?.value || s.bond || firstAllyUuid(actor)) : null;
      }
      if (JSON.stringify(next) !== JSON.stringify(s)) await setDisposition(actor, next);
      final.push([actor, next]);
    }
    await announce(final);
  };

  const dialog = new foundry.applications.api.DialogV2({
    window: { title: t("DispositionsTitle"), icon: "fa-solid fa-heart" },
    classes: ["projectmoonttrpg", "PMTTRPG-dialog", "pmc-disposition-window"],
    position: { width: 820 },
    content,
    buttons: [
      { action: "none", label: t("NoEmotion"), callback: () => finish(null, "none") },
      { action: "ok", label: t("Confirm"), icon: "fa-solid fa-check", default: true, callback: (event, button) => finish(button.form, "ok") },
    ],
    rejectClose: false,
  });
  dialog.addEventListener("close", () => { void finish(null, "close"); });
  dialog.render({ force: true }).then(() => {
    const el = dialog.element;
    const sync = (tr) => {
      const val = tr.querySelector(".pmc-primary")?.value;
      tr.querySelectorAll(".pmc-when").forEach((s) => { s.hidden = s.dataset.when !== val; });
    };
    el.querySelectorAll("tr[data-index]").forEach((tr) => {
      sync(tr);
      tr.querySelector(".pmc-primary")?.addEventListener("change", () => sync(tr));
    });
  });
}

// ── Sheet section ───────────────────────────────────────────────────────────
function injectSheetSection(app, element) {
  const actor = app.document;
  const root = element instanceof HTMLElement ? element : element?.[0];
  const anchor = root?.querySelector(".equipment-section--initiative");
  if (!actor || !anchor || root.querySelector(".pmc-emotion-section")) return;
  const preset = presetOf(actor);
  const editable = app.isEditable;
  const options = [...DISPOSITIONS, RANDOM].map((d) => `<option value="${d}" ${d === preset.disposition ? "selected" : ""}>${d === RANDOM ? t("Random") : d}</option>`).join("");
  const section = document.createElement("section");
  section.className = "equipment-section pmc-emotion-section";
  section.innerHTML = `<header class="tab-section-header">
      <h3 class="tab-section-title">${EMOTION}</h3>
      <div class="pmc-emotion-inline">
        <span class="pmc-emotion-label">${t("AtCombatStart")}</span>
        <select class="pmc-preset" ${editable ? "" : "disabled"} aria-label="${t("AtCombatStart")}">${options}</select>
        <select class="pmc-preset-half" ${editable ? "" : "disabled"} ${preset.disposition === "Tenacious" ? "" : "hidden"} aria-label="${t("Tenacious")}">
          <option value="above" ${preset.tenacious !== "below" ? "selected" : ""}>${t("AboveHalf")}</option>
          <option value="below" ${preset.tenacious === "below" ? "selected" : ""}>${t("BelowHalf")}</option>
        </select>
      </div>
      <button type="button" class="initiative-roll pmc-open-panel"><img src="modules/${MODULE_ID}/icons/emotion.webp" alt=""> ${EMOTION}</button>
    </header>`;
  anchor.after(section);
  const save = () => actor.setFlag(MODULE_ID, "preset", {
    disposition: section.querySelector(".pmc-preset").value,
    tenacious: section.querySelector(".pmc-preset-half").value,
  });
  section.querySelector(".pmc-preset").addEventListener("change", save);
  section.querySelector(".pmc-preset-half").addEventListener("change", save);
  section.querySelector(".pmc-open-panel").addEventListener("click", () => Hooks.callAll("pmcomp.openEmotionPanel", actor));
}
