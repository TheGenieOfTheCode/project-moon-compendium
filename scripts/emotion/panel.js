import { promptChoiceDialog } from "/systems/projectmoonttrpg/module/easy-effects/choice-dialog.js";
import { pickAlly } from "../ally-picker.js";
import {
  DISPOSITIONS, EMOTION, EMOTION_ICON, actionCount, canHaveEmotion, changeEmotion, dispositionState, eeGet, emotionActive,
  getEmotion, hasAugmentEffect, isImpassioned, roundCounters, setRoundCounters, t,
} from "./common.js";
import { setDisposition } from "./dispositions.js";
import { lastClash } from "./engine.js";

// Gains the system can't see, per Disposition: [key, amount, refunds a clash loss].
const MANUAL_GAINS = {
  Anxious: [["ConvertedBlock", 2, true]],
  Generous: [["Assisted", 2], ["ItemOnAlly", 2], ["EffectOnAlly", 2]],
  Masochistic: [["Limb", 5]],
  Possessive: [["BondItem", 1]],
  Vengeful: [["FreeAttack", 1, true]],
};

export const emotionLevelCost = (actor) => 4 + 4 * (eeGet(actor, "emotion_level_uses") ?? 0);

const panels = new Map();

export async function openEmotionPanel(actor, anchor = null) {
  if (!actor) return;
  let panel = panels.get(actor.uuid);
  if (!panel) {
    panel = new EmotionPanel({ actor });
    panels.set(actor.uuid, panel);
  }
  await panel.render({ force: true });
  if (anchor) panel.setPosition({ left: anchor.right + 12, top: Math.max(10, anchor.top - 10) });
  return panel;
}

export function refreshPanels(actor) {
  const panel = actor && panels.get(actor.uuid);
  if (panel?.rendered) panel.render();
}

/** The owner picks a new Disposition (Mood Swing, Mercurial). */
export async function changeDisposition(actor, why) {
  const s = dispositionState(actor);
  const choices = DISPOSITIONS.filter((d) => d !== s?.primary).map((d) => ({ id: d, label: d }));
  const pick = await promptChoiceDialog({ prompt: t("ChangePrompt", { name: actor.name }), choices, actor });
  if (!pick) return false;
  const next = { ...(s ?? {}), primary: pick, rolled: false };
  if (next.secondary === pick) next.secondary = null;
  if (pick === "Tenacious") {
    const half = await promptChoiceDialog({ prompt: t("TenaciousPrompt"), choices: [{ id: "above", label: t("AboveHalf") }, { id: "below", label: t("BelowHalf") }], actor });
    next.tenacious = half ?? "above";
  }
  if (pick === "Possessive") next.bond = (await pickAlly(actor, { prompt: t("BondPrompt") }))?.uuid ?? null;
  else if (next.secondary !== "Possessive") next.bond = null;
  await setDisposition(actor, next);
  await changeEmotion(actor, 0, [t("ChangedTo", { name: pick, why })], { announceZero: true });
  return true;
}

class EmotionPanel extends foundry.applications.api.ApplicationV2 {
  static DEFAULT_OPTIONS = {
    classes: ["projectmoonttrpg", "PMTTRPG-dialog", "pmc-emotion-panel"],
    window: { icon: "fa-solid fa-heart", resizable: false },
    position: { width: 360, height: "auto" },
    actions: {
      plus: EmotionPanel.#adjust,
      minus: EmotionPanel.#adjust,
      gain: EmotionPanel.#gain,
      change: EmotionPanel.#change,
      technique: EmotionPanel.#technique,
    },
  };

  constructor(options) {
    super(options);
    this.actor = options.actor;
  }

  get title() { return `${EMOTION}: ${this.actor.name}`; }

  async _renderHTML() {
    const actor = this.actor;
    const s = dispositionState(actor);
    const owner = actor.isOwner;
    const active = emotionActive() && canHaveEmotion(actor);
    const lines = [];
    lines.push(`<div class="pmc-count">
      <button type="button" data-action="minus" ${owner && active ? "" : "disabled"} aria-label="${t("Minus")}">−</button>
      <span class="pmc-big"><img src="${EMOTION_ICON}" alt="">${getEmotion(actor)}</span>
      <button type="button" data-action="plus" ${owner && active ? "" : "disabled"} aria-label="${t("Plus")}">+</button></div>`);
    if (!active) {
      lines.push(`<p class="pmc-note">${t(canHaveEmotion(actor) ? "NotInCombat" : "NoEmotionForActor")}</p>`);
      return `<div class="pmc-panel-body">${lines.join("")}</div>`;
    }
    const disp = s ? `${s.primary}${s.secondary ? ` / ${s.secondary}` : ""}` : t("None");
    const extra = [];
    if (s && (s.primary === "Tenacious" || s.secondary === "Tenacious")) extra.push(t(s.tenacious === "below" ? "BelowHalf" : "AboveHalf"));
    if (s?.bond) extra.push(t("BondWith", { name: fromUuidSync(s.bond)?.name ?? "?" }));
    lines.push(`<div class="pmc-row"><span class="pmc-k">${t("Disposition")}</span><span>${disp}${isImpassioned(actor) ? `<span class="pmc-badge">${t("Impassioned")}</span>` : ""}</span></div>`);
    if (extra.length) lines.push(`<div class="pmc-row"><span class="pmc-k"></span><span class="pmc-sub">${extra.join(", ")}</span></div>`);
    lines.push(`<div class="pmc-row"><span class="pmc-k">${t("EmotionLevelUsed")}</span><span>${eeGet(actor, "emotion_level_uses") ?? 0} ${t("NextCost", { cost: emotionLevelCost(actor) })}</span></div>`);

    const gains = [];
    for (const name of [s?.primary, s?.secondary].filter(Boolean)) {
      for (const [key, amount] of MANUAL_GAINS[name] ?? []) {
        gains.push(`<button type="button" data-action="gain" data-key="${key}" data-amount="${amount}" ${owner ? "" : "disabled"}>${t(`Gain.${key}`)} <span class="tag">+${amount}</span></button>`);
      }
    }
    if (s && (s.primary === "Anxious") && isImpassioned(actor)) {
      const c = roundCounters(actor);
      gains.push(`<div class="pmc-row"><span class="pmc-k">${t("FreeConversions")}</span><span>${Math.max(0, actionCount(actor) - c.conversions)} / ${actionCount(actor)}</span></div>`);
    }
    if (gains.length) lines.push(`<div class="pmc-gains">${gains.join("")}</div>`);

    const mercurial = hasAugmentEffect(actor, "Mercurial") && game.combat?.combatant?.actor === actor;
    lines.push(`<div class="pmc-actions">
      <button type="button" data-action="technique" ${owner ? "" : "disabled"}><i class="fa-solid fa-hand-sparkles"></i> ${t("UseTechnique")}</button>
      <button type="button" data-action="change" ${owner && mercurial ? "" : "disabled"} data-tooltip="${t("ChangeHint")}">${t("ChangeDisposition")}</button></div>`);
    lines.push(`<p class="pmc-note">${t("AutoNote")}</p>`);
    return `<div class="pmc-panel-body">${lines.join("")}</div>`;
  }

  _replaceHTML(result, content) { content.innerHTML = result; }

  _onClose(options) {
    super._onClose?.(options);
    panels.delete(this.actor.uuid);
  }

  static async #adjust(event, target) {
    const delta = target.dataset.action === "plus" ? 1 : -1;
    await changeEmotion(this.actor, delta, [t("ByHand")]);
  }

  static async #gain(event, target) {
    const actor = this.actor;
    const key = target.dataset.key;
    let amount = Number(target.dataset.amount) || 0;
    const reasons = [t(`GainReason.${key}`)];
    // Anxious' converted block and Vengeful's free attack don't cost Emotion: give back the clash loss.
    const refunds = Object.values(MANUAL_GAINS).flat().some(([k, , refund]) => k === key && refund);
    const last = lastClash.get(actor.uuid);
    if (refunds && last?.lossTaken) {
      amount += 1;
      last.lossTaken = false;
      reasons.push(t("LossRefunded"));
    }
    if (key === "ConvertedBlock" && isImpassioned(actor)) {
      const c = roundCounters(actor);
      c.conversions += 1;
      await setRoundCounters(actor, c);
    }
    await changeEmotion(actor, amount, reasons);
  }

  static async #change() {
    await changeDisposition(this.actor, "Mercurial");
  }

  static async #technique() {
    Hooks.callAll("pmcomp.useTechnique", this.actor);
  }
}

export function registerPanel() {
  Hooks.on("pmcomp.openEmotionPanel", (actor) => openEmotionPanel(actor));

  Hooks.on("renderTokenHUD", (hud, element) => {
    const actor = hud.object?.actor;
    const root = element instanceof HTMLElement ? element : element?.[0];
    const col = root?.querySelector(".col.right");
    if (!actor || !col || !canHaveEmotion(actor) || !emotionActive()) return;
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "control-icon pmc-hud-emotion";
    btn.dataset.tooltip = EMOTION;
    btn.setAttribute("aria-label", EMOTION);
    btn.innerHTML = `<img src="${EMOTION_ICON}" alt=""><span class="pmc-hud-count">${getEmotion(actor)}</span>`;
    btn.addEventListener("click", () => openEmotionPanel(actor, btn.getBoundingClientRect()));
    col.prepend(btn);
  });

  const refresh = (doc) => refreshPanels(doc?.actor ?? doc);
  for (const hook of ["updateActor", "createItem", "updateItem", "deleteItem"]) Hooks.on(hook, refresh);
  Hooks.on("updateCombat", () => { for (const p of panels.values()) if (p.rendered) p.render(); });
}
