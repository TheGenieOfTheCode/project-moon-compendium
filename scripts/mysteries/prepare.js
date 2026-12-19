import { computeEffectSummary } from "/systems/projectmoonttrpg/module/effects/effect-summary.js";
import { subTypes } from "/systems/projectmoonttrpg/module/item/item-types.js";
import { PMTTRPGItemSheet } from "/systems/projectmoonttrpg/module/item/item-sheet.js";
import { AWAKENED, epMaxOf, isManifestedItem, mysteryOf, rankOf, spCostOf } from "./common.js";

// The subtype the system reserved for Manifested Mysteries. Mystery Effects whitelist it, so they only show up there.
const MANIFESTED_SUBTYPE = "maxo_mystery";

export function registerPrepare() {
  subTypes.augment[MANIFESTED_SUBTYPE] = "PMCOMP.Mystery.SubtypeManifested";

  const proto = CONFIG.Item.documentClass.prototype;
  const prepareData = proto.prepareData;
  proto.prepareData = function (...args) {
    const out = prepareData.apply(this, args);
    try {
      applyMystery(this);
    } catch (err) {
      console.error(`project-moon-compendium | Mystery preparation failed for ${this.name}`, err);
    }
    return out;
  };

  // A Manifested augment keeps the regular subtype so every Augmentation Effect stays available (Mysterious
  // Function); the Mystery Effects are added by asking the catalog a second time as the reserved subtype.
  const hostSubtype = PMTTRPGItemSheet.prototype._effectHostSubtype;
  PMTTRPGItemSheet.prototype._effectHostSubtype = function (...args) {
    if (this._pmcMysteryPass) return [MANIFESTED_SUBTYPE, "regular"];
    return hostSubtype.apply(this, args);
  };
  const catalog = PMTTRPGItemSheet.prototype._getEffectCatalog;
  PMTTRPGItemSheet.prototype._getEffectCatalog = async function (...args) {
    const base = await catalog.apply(this, args);
    if (!isManifestedItem(this.document)) return base;
    this._pmcMysteryPass = true;
    let extra = [];
    try {
      extra = await catalog.apply(this, args);
    } finally {
      this._pmcMysteryPass = false;
    }
    return [...extra, ...base];
  };
}

function applyMystery(item) {
  const m = mysteryOf(item);
  if (!m) return;
  const d = item.system;
  const epMax = epMaxOf(item);
  if (epMax == null) return;
  d.rank = rankOf(item);

  if (m.kind === "awakened" && item.type === "skill") {
    const type = AWAKENED[m.type] ?? AWAKENED.melee;
    d.skillType = type.skillType;
    // Paid in SP instead: a 0 Light cost makes the system skip its Light spend.
    d.lightCost = 0;
    d.mysterySpCost = spCostOf(item);
    d.mysteryRange = type.range;
    const mods = (d.alwaysActiveCombatMods ??= {});
    mods.diceFormulas = { ...(mods.diceFormulas ?? {}), [type.die]: { count: 1, sides: type.sides, power: type.power(d.rank), flavor: null } };
  }
  if (m.kind === "permanent" && item.type === "tool") {
    d.compact = true;
    d.slotCost = 0;
    d.form = "reusable";
  }
  // Its own switch turns it on; the augment itself stays active so the Mystery Effects can run.
  if (m.kind === "manifested" && item.type === "augment") d.active = true;

  d.epMax = epMax;
  d.effectsSummary = computeEffectSummary(d.effects, epMax);
}
