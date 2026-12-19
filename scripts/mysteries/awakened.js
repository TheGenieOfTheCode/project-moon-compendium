import { runAsOwnerOrGM } from "/systems/projectmoonttrpg/module/easy-effects/gm-route.js";
import { MODULE_ID, SP_ICON, isAwakened, mysteryOf, t } from "./common.js";

const esc = (s) => foundry.utils.escapeHTML(String(s ?? ""));

export function registerAwakened() {
  // Fires once per clash, on the client of whoever confirmed it.
  Hooks.on("pmttrpg.skillUseStart", ({ actor, skillItem } = {}) => {
    if (actor && isAwakened(skillItem)) void paySanity(actor, skillItem);
  });

  // The clash takes its damage type from the weapon; an Awakened Mystery picked its own.
  const setDamageType = (msg, data) => {
    const st = foundry.utils.getProperty(data, "flags.projectmoonttrpg.clashState") ?? msg.flags?.projectmoonttrpg?.clashState;
    if (!st?.attackerSkillId) return;
    // Unlinked tokens carry their own copy of the actor's items.
    const actor = canvas.tokens?.get(st.attackerTokenId)?.actor ?? game.actors.get(st.attackerActorId);
    const skill = actor?.items.get(st.attackerSkillId);
    const wanted = isAwakened(skill) ? mysteryOf(skill).damageType : null;
    if (!wanted || wanted === "weapon" || st.damageType === wanted) return;
    foundry.utils.setProperty(data, "flags.projectmoonttrpg.clashState.damageType", wanted);
  };
  Hooks.on("preCreateChatMessage", (msg, data) => setDamageType(msg, data));
  Hooks.on("preUpdateChatMessage", (msg, changes) => {
    if (foundry.utils.hasProperty(changes, "flags.projectmoonttrpg.clashState")) setDamageType(msg, changes);
  });

  Hooks.on("renderDialogV2", (app, element) => {
    const root = element instanceof HTMLElement ? element : element?.[0];
    if (root) markDialog(root);
  });
}

async function paySanity(actor, skill) {
  const sp = Number(actor.system.attributes.sp.value) || 0;
  const cost = Number(skill.system.mysterySpCost) || 0;
  const paid = Math.min(sp, cost);
  if (paid > 0) await runAsOwnerOrGM(actor, "applyActorUpdate", { update: { "system.attributes.sp.value": sp - paid } });
  const lines = [t("UsedMsg", { name: esc(actor.name), skill: esc(skill.name) })];
  if (sp - paid <= 0) lines.push(t(paid < cost ? "PanicMsg" : "PanicZeroMsg", { have: sp }));
  const content = await foundry.applications.handlebars.renderTemplate("systems/projectmoonttrpg/templates/chat/damage-taken.hbs", {
    statements: lines.join(" "),
    changes: paid ? [{ heal: false, amount: paid, label: "SP" }] : [],
    hasBreakdown: false,
    canUndoDamage: false,
  });
  await ChatMessage.create({ speaker: ChatMessage.getSpeaker({ actor }), content, flags: { [MODULE_ID]: { mystery: true } } });
}

// Choose a Skill (radio rows) and Retaliate (a select): show SP instead of Light, and lock the skill below 1 SP.
function markDialog(root) {
  const radios = [...root.querySelectorAll("input[name=skillId]")];
  const options = [...root.querySelectorAll("select[name=declaredSkillId] option, .clash-skill-option")];
  if (!radios.length && !options.length) return;
  const ids = [...radios.map((r) => r.value), ...options.map((o) => o.value ?? o.dataset.skillId)].filter(Boolean);
  const actor = [...(game.combat?.combatants.map((c) => c.actor) ?? []), ...canvas.tokens.controlled.map((tk) => tk.actor), ...game.actors]
    .find((a) => a && ids.some((id) => a.items.has(id)));
  if (!actor) return;
  const sp = Number(actor.system.attributes.sp.value) || 0;
  for (const radio of radios) {
    const skill = actor.items.get(radio.value);
    if (!isAwakened(skill)) continue;
    const row = radio.closest("label, li, .skill-option, .ammo-choice") ?? radio.parentElement;
    const cost = [...row.querySelectorAll("*")].find((el) => el.children.length === 0 && /Light/i.test(el.textContent));
    if (cost) cost.innerHTML = `<img class="pmc-inline-icon" src="${SP_ICON}" alt=""> ${t("SpShort", { n: skill.system.mysterySpCost })}`;
    if (sp < 1) {
      radio.disabled = true;
      row.classList.add("pmc-locked");
      row.dataset.tooltip = t("NeedsSp");
    }
  }
  for (const opt of options) {
    const skill = actor.items.get(opt.value ?? opt.dataset.skillId);
    if (!isAwakened(skill)) continue;
    if (opt.tagName === "OPTION") {
      opt.textContent = `${skill.name} (${t("SpShort", { n: skill.system.mysterySpCost })})`;
      if (sp < 1) opt.disabled = true;
    } else if (sp < 1) opt.remove();
  }
}
