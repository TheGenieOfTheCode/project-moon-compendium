// The system's skill dialogs only carry item ids; the actor is whoever owns them.
export function findActorByItemIds(ids) {
  const wanted = ids.filter(Boolean);
  if (!wanted.length) return null;
  const pool = [...canvas.tokens.controlled.map((tk) => tk.actor), ...(game.combat?.combatants.map((c) => c.actor) ?? []), ...game.actors];
  return pool.find((a) => a && wanted.some((id) => a.items.has(id))) ?? null;
}
