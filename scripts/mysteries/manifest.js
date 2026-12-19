import { runAsOwnerOrGM } from "/systems/projectmoonttrpg/module/easy-effects/gm-route.js";
import { promptChoiceDialog } from "/systems/projectmoonttrpg/module/easy-effects/choice-dialog.js";
import { EGO_ICON, MANIFESTED, MODULE_ID, activeManifest, kindsOf, manifestedItems, mysteryOf, t } from "./common.js";

const REQUIREMENTS = ["Reaction Cost", "Action Cost", "Sanity Cost", "Sanity Drain", "Health Threshold", "Reverse Threshold", "Delay Activation"];
const ENDS_ON = /^(Staggered|Panic\b)/;

export async function toggleManifest(actor, item = null) {
  if (!actor?.isOwner) return;
  const current = activeManifest(actor);
  if (current && (!item || current.itemId === item.id)) return endManifest(actor);
  if (current) await endManifest(actor, { quiet: true });
  if (!item) {
    const options = manifestedItems(actor);
    if (!options.length) return;
    item = options.length === 1 ? options[0]
      : actor.items.get(await promptChoiceDialog({ prompt: t("PickManifest"), choices: options.map((i) => ({ id: i.id, label: i.name })), actor }));
    if (!item) return;
  }
  return startManifest(actor, item);
}

async function startManifest(actor, item) {
  const m = mysteryOf(item) ?? {};
  const tokens = actor.getActiveTokens(false, true);
  const saved = {
    itemId: item.id,
    round: game.combat?.round ?? null,
    name: actor.name,
    tokens: tokens.map((td) => ({ uuid: td.uuid, name: td.name, src: td.texture.src, subject: td.ring?.subject?.texture ?? null })),
  };
  await actor.update({ [`flags.${MODULE_ID}.manifest`]: saved, ...(m.name ? { name: m.name } : {}) });
  for (const td of tokens) {
    const update = {};
    if (m.name) update.name = m.name;
    if (m.token) {
      update["texture.src"] = m.token;
      if (td.ring?.enabled) update["ring.subject.texture"] = m.token;
    }
    if (Object.keys(update).length) await td.update(update);
  }
  await runAsOwnerOrGM(actor, "addStatusStacks", { statusName: MANIFESTED, amount: 1 });
  const reminders = item.system.effects
    .filter((e) => e.mode === "negative" && REQUIREMENTS.includes(e.name))
    .map((e) => `${e.name}${(e.stack ?? 1) > 1 ? ` ×${e.stack}` : ""}`);
  await post(actor, [
    t("ManifestedMsg", { name: esc(saved.name), mystery: esc(item.name) }),
    reminders.length ? t("RequirementsMsg", { list: reminders.join(", ") }) : null,
    t("EndsOnMsg"),
  ]);
}

export async function endManifest(actor, { quiet = false } = {}) {
  const saved = activeManifest(actor);
  if (!saved) return;
  for (const tok of saved.tokens ?? []) {
    const td = fromUuidSync(tok.uuid);
    if (!td) continue;
    const update = { name: tok.name, "texture.src": tok.src };
    if (tok.subject && td.ring?.enabled) update["ring.subject.texture"] = tok.subject;
    await td.update(update);
  }
  await actor.update({ name: saved.name, [`flags.${MODULE_ID}.manifest`]: new foundry.data.operators.ForcedDeletion() });
  await runAsOwnerOrGM(actor, "setStatusStacks", { statusName: MANIFESTED, amount: 0 });
  if (!quiet) await post(actor, [t("EndedMsg", { name: esc(saved.name) })]);
}

const esc = (s) => foundry.utils.escapeHTML(String(s ?? ""));

async function post(actor, lines) {
  const content = `<div class="pmc-mystery-msg"><img src="${EGO_ICON}" alt=""><div>${lines.filter(Boolean).map((l) => `<p>${l}</p>`).join("")}</div></div>`;
  await ChatMessage.create({ speaker: ChatMessage.getSpeaker({ actor }), content, flags: { [MODULE_ID]: { mystery: true } } });
}

export function registerManifest() {
  // Staggered or Panic ends a Manifested Mystery; Mira wants a reminder, not an automatic switch-off.
  Hooks.on("createItem", (item) => {
    const actor = item.parent;
    if (!game.user.isGM || item.type !== "status" || !ENDS_ON.test(item.name) || !activeManifest(actor)) return;
    void post(actor, [t("EndsNowMsg", { name: esc(actor.name), status: esc(item.name) })]);
  });

  Hooks.on("pmttrpg.endOfRound", ({ actor } = {}) => {
    const saved = activeManifest(actor);
    const item = saved && actor.items.get(saved.itemId);
    const drain = item?.system.effects.find((e) => e.name === "Sanity Drain" && e.mode === "negative");
    if (drain) void post(actor, [t("DrainMsg", { name: esc(actor.name), sp: 2 * (drain.stack ?? 1) })]);
  });

  Hooks.on("renderTokenHUD", (hud, element) => {
    const actor = hud.object?.actor;
    const root = element instanceof HTMLElement ? element : element?.[0];
    const col = root?.querySelector(".col.right");
    if (!actor?.isOwner || !col || !kindsOf(actor).manifested || !manifestedItems(actor).length) return;
    const on = !!activeManifest(actor);
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = `control-icon pmc-hud-manifest ${on ? "active" : ""}`;
    btn.dataset.tooltip = t(on ? "EndManifest" : "Manifest");
    btn.setAttribute("aria-label", t(on ? "EndManifest" : "Manifest"));
    btn.innerHTML = `<img src="${EGO_ICON}" alt="">`;
    btn.addEventListener("click", async () => {
      await toggleManifest(actor);
      hud.render();
    });
    col.prepend(btn);
  });
}
