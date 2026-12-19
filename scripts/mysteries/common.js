import { getRankFromLevel } from "/systems/projectmoonttrpg/module/actor/progression.js";

export const MODULE_ID = "project-moon-compendium";
export const MANIFESTED = "Manifested E.G.O";
export const EGO_ICON = `modules/${MODULE_ID}/icons/manifested-ego.png`;
export const SP_ICON = "systems/projectmoonttrpg/assets/icons/sheet/SanityIcons_SanityDegrade1.webp";
export const KINDS = ["awakened", "permanent", "manifested"];
export const MAX_SP_STEPS = 5;

export const t = (key, data) => (data ? game.i18n.format(`PMCOMP.Mystery.${key}`, data) : game.i18n.localize(`PMCOMP.Mystery.${key}`));

// Maxo's Awakened Mystery table. Attack rolls get the Rank as Dice Power from the system already; defense rolls don't.
export const AWAKENED = {
  melee: { skillType: "attack", die: "attack", sides: 16, power: () => 0, range: 2 },
  ranged: { skillType: "attack", die: "attack", sides: 14, power: () => 0, range: 10 },
  mass: { skillType: "attack", die: "attack", sides: 12, power: () => 0, range: 4 },
  block: { skillType: "block", die: "block", sides: 8, power: (rank) => 2 + rank, range: null },
  evade: { skillType: "evade", die: "evade", sides: 12, power: (rank) => rank, range: null },
};

export const mysteryOf = (item) => item?.flags?.[MODULE_ID]?.mystery ?? null;
export const kindOf = (item) => mysteryOf(item)?.kind ?? null;
export const isAwakened = (item) => item?.type === "skill" && kindOf(item) === "awakened";
export const isManifestedItem = (item) => item?.type === "augment" && kindOf(item) === "manifested";
export const isPermanent = (item) => ["permanent", "dual"].includes(kindOf(item)) && ["weapon", "outfit", "tool"].includes(item?.type);

export function kindsOf(actor) {
  const stored = actor?.flags?.[MODULE_ID]?.mysteryKinds ?? {};
  return Object.fromEntries(KINDS.map((k) => [k, !!stored[k]]));
}

// The Mystery's Rank is always the character's.
export function rankOf(item) {
  const level = item?.actor?.system?.attributes?.level?.value;
  if (level != null) return Math.max(0, getRankFromLevel(Number(level) || 0));
  return Math.max(0, Number(item?.system?.rank ?? 0) || 0);
}

export const spSteps = (item) => Math.min(MAX_SP_STEPS, Math.max(0, Math.trunc(Number(mysteryOf(item)?.steps) || 0)));
export const spCostOf = (item) => 10 + 5 * spSteps(item);

export function epMaxOf(item) {
  const m = mysteryOf(item);
  const r = rankOf(item);
  const s = item.system;
  if (m?.kind === "awakened") return (r + 3) * 2 + r * spSteps(item);
  if (m?.kind === "manifested") return r * 2 + 4;
  if (m?.kind === "dual") return r * 4 + (Number(s.bonusEP) || 0);
  if (m?.kind !== "permanent") return null;
  if (item.type === "weapon") return r * 4 + 4 + (["off2h", "def2h"].includes(s.handProperty) ? 2 : 0) + (Number(s.bonusEP) || 0);
  if (item.type === "outfit") return r * 4 + 4 + (s.outfitProperty === "balanced" ? 2 : 0);
  if (item.type === "tool") return r * 4;
  return null;
}

export const activeManifest = (actor) => actor?.flags?.[MODULE_ID]?.manifest ?? null;
export const isManifested = (actor) => !!activeManifest(actor);
export const manifestedItems = (actor) => actor?.items?.filter(isManifestedItem) ?? [];
