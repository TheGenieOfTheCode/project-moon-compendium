import { runAsOwnerOrGM } from "/systems/projectmoonttrpg/module/easy-effects/gm-route.js";
import { CompendiumFlags } from "/systems/projectmoonttrpg/module/homebrew/compendium/compendium-flags.js";
import { alliesOf, pickAlly } from "./ally-picker.js";
import { registerEmotion } from "./emotion/index.js";
import { registerMysteries } from "./mysteries/index.js";

export const MODULE_ID = "project-moon-compendium";
// Packs whose items should win over the system's same-name copies, and whose statuses are looked up by name.
const OVERRIDE_PACKS = [`${MODULE_ID}.official-automated`, `${MODULE_ID}.emotion`, `${MODULE_ID}.mysteries`];

// `proc "Give Ally: (2) Strength, (2) Endurance next round"` from any Easy Effects script;
// "Give Self Or Ally:" also offers the giver. Easy Effects can't list characters, so the
// system's own choice dialog does the picking.
const GIVE_ALLY = /^Give (Self Or )?Ally:\s*(.+?)(?:\s+next\s+(round|turn))?\s*$/i;
const GRANT = /^\(?([\d\s+\-*/().]+?)\)?\s+(.+)$/;

// Priority 10 is what the system gives a homebrew pack so same-name entries win. Only set once,
// so a GM's own choice in the Homebrew menu stays.
Hooks.once("ready", async () => {
  if (!game.user.isGM) return;
  const stored = game.settings.get("projectmoonttrpg", "compendiumPackConfigs") ?? {};
  for (const pack of OVERRIDE_PACKS) {
    if (!game.packs.get(pack) || stored[pack]) continue;
    await CompendiumFlags.set(pack, { priority: 10 });
  }
});

registerEmotion();
registerMysteries();

Hooks.on("pmttrpg.procTriggered", (payload) => {
  void onProcTriggered(payload);
});

async function onProcTriggered({ procName, proccer, focus } = {}) {
  const match = GIVE_ALLY.exec(String(procName ?? "").trim());
  if (!match) return;

  const giver = proccer ?? focus;
  if (!giver) return;
  const grants = parseGrants(match[2]);
  if (!grants.length) {
    console.warn(`${MODULE_ID} | Could not read the statuses in proc '${procName}'`);
    return;
  }
  const arrival = match[3]?.toLowerCase() ?? null;
  const what = grants.map((g) => `${g.amount} ${g.status}`).join(" and ");
  const when = arrival ? ` next ${arrival}` : "";

  if (!match[1] && !alliesOf(giver).length) {
    ui.notifications?.info(game.i18n.format("PMCOMP.GiveAlly.NoAllies", { what, name: giver.name }));
    return;
  }
  const ally = await pickAlly(giver, {
    includeSelf: !!match[1],
    prompt: game.i18n.format("PMCOMP.GiveAlly.Prompt", { what, when }),
  });
  if (!ally) return;
  for (const grant of grants) {
    if (arrival) {
      await runAsOwnerOrGM(ally, "addPendingStatusStacks", {
        statusName: grant.status,
        amount: grant.amount,
        arrival,
        originUuid: giver.uuid,
      });
    } else {
      await runAsOwnerOrGM(ally, "addStatusStacks", {
        statusName: grant.status,
        amount: grant.amount,
        originUuid: giver.uuid,
      });
    }
  }
}

function parseGrants(text) {
  const grants = [];
  for (const part of String(text).split(",")) {
    const m = GRANT.exec(part.trim());
    if (!m) continue;
    let amount;
    try {
      amount = Math.trunc(Roll.safeEval(m[1]));
    } catch {
      continue;
    }
    if (amount > 0) grants.push({ amount, status: m[2].trim() });
  }
  return grants;
}
