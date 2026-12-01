import { promptChoiceDialog } from "/systems/projectmoonttrpg/module/easy-effects/choice-dialog.js";

// Same rule as the system's `allies`: same token disposition, never the giver.
export function alliesOf(giver) {
  const side = sideOf(giver);
  if (side == null) return [];
  const pool = game.combat
    ? game.combat.combatants.map((c) => c.actor)
    : (canvas.scene?.tokens.map((t) => t.actor) ?? []);
  const seen = new Set([giver.uuid]);
  const out = [];
  for (const actor of pool) {
    if (!actor || seen.has(actor.uuid)) continue;
    seen.add(actor.uuid);
    if (sideOf(actor) !== side) continue;
    if ((actor.getStatusStacks?.("Defeated") ?? 0) > 0) continue;
    out.push(actor);
  }
  return out;
}

export function sideOf(actor) {
  if (!actor) return null;
  if (actor.isToken) return actor.token?.disposition ?? null;
  return actor.getActiveTokens?.(true)?.[0]?.document?.disposition ?? null;
}

/**
 * Asks the giver's player (through the system's choice dialog) to pick an ally.
 * @returns {Promise<Actor|null>} null when cancelled or there is nobody to pick
 */
export async function pickAlly(giver, { includeSelf = false, prompt }) {
  const allies = [...(includeSelf ? [giver] : []), ...alliesOf(giver)];
  if (!allies.length) return null;
  if (allies.length === 1 && includeSelf) return giver;
  const choices = allies.map((actor, i) => ({
    id: `ally${i}`,
    label: actor === giver ? game.i18n.format("PMCOMP.GiveAlly.Self", { name: actor.name }) : actor.name,
  }));
  const picked = await promptChoiceDialog({ prompt, choices, actor: giver });
  const index = choices.findIndex((c) => c.id === picked);
  return index < 0 ? null : allies[index];
}
