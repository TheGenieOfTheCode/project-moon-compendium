import { runAsOwnerOrGM, runEEMetaPatch } from "/systems/projectmoonttrpg/module/easy-effects/gm-route.js";
import { itemIsLoadoutActive } from "/systems/projectmoonttrpg/module/easy-effects/registry.js";

export const MODULE_ID = "project-moon-compendium";
export const EMOTION = "Emotion";
export const EMOTION_ICON = `modules/${MODULE_ID}/icons/emotion.webp`;
export const DISPOSITIONS = ["Anxious", "Focused", "Generous", "Gloomy", "Masochistic", "Possessive", "Protective", "Tenacious", "Wrathful", "Vengeful"];
export const MARKS = ["Mark [Aid]", "Mark [Analysis]", "Mark [Assassination]", "Mark [Encirclement]", "Mark [Exploitation]", "Mark [Fanaticism]", "Mark [Subjugation]", "Mark [Tending]"];

export const t = (key, data) => (data ? game.i18n.format(`PMCOMP.Emotion.${key}`, data) : game.i18n.localize(`PMCOMP.Emotion.${key}`));

export function registerSettings() {
  game.settings.register(MODULE_ID, "emotionWho", {
    name: "PMCOMP.Emotion.Settings.Who.Name",
    hint: "PMCOMP.Emotion.Settings.Who.Hint",
    scope: "world",
    config: true,
    type: String,
    choices: { everyone: "PMCOMP.Emotion.Settings.Who.Everyone", players: "PMCOMP.Emotion.Settings.Who.Players" },
    default: "everyone",
  });
}

/** Augment effect rows on the actor's active augments, by name and polarity. */
export function hasAugmentEffect(actor, name, mode = "positive") {
  for (const item of actor?.items ?? []) {
    if (item.type !== "augment" || !itemIsLoadoutActive(item, actor)) continue;
    if ((item.system.effects ?? []).some((e) => e.name === name && (e.mode ?? "positive") === mode)) return true;
  }
  return false;
}

export const isImpassioned = (actor) => hasAugmentEffect(actor, "Impassioned", "positive");

export function emotionActive(combat = game.combat) {
  return !!combat?.started && !combat.getFlag(MODULE_ID, "noEmotion");
}

/** Who builds Emotion: the world setting, minus anyone carrying Impassioned as a penalty. */
export function canHaveEmotion(actor) {
  if (!actor) return false;
  if (hasAugmentEffect(actor, "Impassioned", "negative")) return false;
  if (game.settings.get(MODULE_ID, "emotionWho") === "players") return actor.hasPlayerOwner;
  return true;
}

export const getEmotion = (actor) => actor?.getStatusStacks?.(EMOTION) ?? 0;

// Combat state lives in the system's Easy Effects flags: the system routes their writes through the GM
// (its actor-update route drops other modules' flags), and scripts can read them as self.flag.emotion_*.
export const eeGet = (actor, key) => (actor ? game.projectmoonttrpg.eeFlags.get(actor, key) : undefined);
export async function eePatch(actor, set = {}, unset = []) {
  const changed = Object.entries(set).filter(([k, v]) => eeGet(actor, k) !== v);
  const gone = unset.filter((k) => eeGet(actor, k) !== undefined);
  if (!changed.length && !gone.length) return;
  await runEEMetaPatch(actor, { set: Object.fromEntries(changed), unset: gone });
}

/** The actor's current Dispositions, as stored by setDisposition. */
export function dispositionState(actor) {
  const primary = eeGet(actor, "emotion_disposition");
  if (!primary) return null;
  return {
    primary,
    secondary: eeGet(actor, "emotion_secondary") || null,
    tenacious: eeGet(actor, "emotion_tenacious") || "above",
    bond: eeGet(actor, "emotion_bond") || null,
    rolled: !!eeGet(actor, "emotion_rolled"),
  };
}

export function holdsDisposition(actor, name) {
  const s = dispositionState(actor);
  return !!s && (s.primary === name || s.secondary === name);
}

/**
 * Changes Emotion (never below 0) and posts it with the system's own damage-taken message.
 * @returns {Promise<number>} the change actually applied
 */
export async function changeEmotion(actor, delta, reasons, { announceZero = false } = {}) {
  if (!actor) return 0;
  const before = getEmotion(actor);
  const applied = Math.max(-before, delta);
  if (applied > 0) await runAsOwnerOrGM(actor, "addStatusStacks", { statusName: EMOTION, amount: applied });
  if (applied < 0) await runAsOwnerOrGM(actor, "removeStatusStacks", { statusName: EMOTION, amount: -applied });
  if (applied || announceZero) await postEmotionMessage(actor, applied, reasons);
  return applied;
}

export async function postEmotionMessage(actor, applied, reasons) {
  const list = (Array.isArray(reasons) ? reasons : [reasons]).filter(Boolean);
  const statements = `${foundry.utils.escapeHTML(actor.name)}: ${list.join(", ")}`;
  const content = await foundry.applications.handlebars.renderTemplate("systems/projectmoonttrpg/templates/chat/damage-taken.hbs", {
    statements,
    changes: applied ? [{ heal: applied > 0, amount: Math.abs(applied), label: EMOTION }] : [],
    hasBreakdown: false,
    canUndoDamage: false,
  });
  await ChatMessage.create({ speaker: ChatMessage.getSpeaker({ actor }), content, flags: { [MODULE_ID]: { emotion: true } } });
}

/** Per-round counters on the actor (ignored losses, free conversions); reset when the round changes. */
export function roundCounters(actor) {
  const round = game.combat?.round ?? 0;
  if (eeGet(actor, "emotion_round") !== round) return { round, ignored: 0, conversions: 0 };
  return { round, ignored: eeGet(actor, "emotion_ignored") ?? 0, conversions: eeGet(actor, "emotion_conversions") ?? 0 };
}

export async function setRoundCounters(actor, c) {
  await eePatch(actor, { emotion_round: c.round, emotion_ignored: c.ignored, emotion_conversions: c.conversions });
}

export const EMOTION_FLAGS = [
  "emotion_disposition", "emotion_secondary", "emotion_tenacious", "emotion_bond", "emotion_rolled",
  "emotion_round", "emotion_ignored", "emotion_conversions", "emotion_level_uses", "emotion_onesided", "emotion_impassioned", "emotion_spent",
];

export const actionCount = (actor) => Math.max(1, Number(actor?.system?.attributes?.actions?.max ?? 1) || 1);
