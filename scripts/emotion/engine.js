import { pickAlly, sideOf } from "../ally-picker.js";
import {
  actionCount, canHaveEmotion, changeEmotion, dispositionState, eeGet, eePatch, emotionActive, getEmotion, holds, isImpassioned, isMarked,
  roundCounters, t,
} from "./common.js";

// Victim uuid to the hit about to land, so the update that follows can tell a stagger or takedown.
const pendingHits = new Map();

export function registerEngine() {
  Hooks.on("pmttrpg.clashResolved", (payload) => { void onClashResolved(payload); });

  Hooks.on("pmttrpg.takingDamage", ({ actor, damage, attacker } = {}) => {
    if (!actor || !attacker || !damage?.fromAttack) return;
    const a = actor.system.attributes;
    pendingHits.set(actor.uuid, { attacker, hp: a.hp.value, st: a.st.value });
  });

  Hooks.on("updateActor", (actor) => {
    const hit = pendingHits.get(actor.uuid);
    if (!hit) return;
    pendingHits.delete(actor.uuid);
    const a = actor.system.attributes;
    const takedown = hit.hp > 0 && a.hp.value <= 0;
    const stagger = hit.st > 0 && a.st.value <= 0;
    if (takedown || stagger) void onTakedown(hit.attacker, actor, takedown ? "Takedown" : "Stagger");
  });

  Hooks.on("pmttrpg.endOfRound", ({ actor } = {}) => { void onRoundEnd(actor); });

  // Since system 0.1.5 the Assist action and tool use name their target, so these gains no longer need a button.
  Hooks.on("pmttrpg.actionDeclared", (declaration) => {
    if (declaration?.kind === "assist") void onHelpedAlly(declaration.actor, declaration.target, "assist");
  });
  Hooks.on("pmttrpg.toolUsed", ({ actor, target } = {}) => { void onHelpedAlly(actor, target, "item"); });
}

async function onHelpedAlly(actor, target, how) {
  if (!emotionActive() || !actor || !target || target.uuid === actor.uuid || !canHaveEmotion(actor)) return;
  if (sideOf(actor) == null || sideOf(actor) !== sideOf(target)) return;
  const s = dispositionState(actor);
  if (!s) return;
  const reasons = [];
  let delta = 0;
  if (holds(s, "Generous")) {
    delta += 2;
    reasons.push(t(how === "assist" ? "R.GenerousAssist" : "R.GenerousItem", { name: target.name }));
  }
  if (how === "item" && holds(s, "Possessive") && s.bond && fromUuidSync(s.bond)?.id === target.id) {
    delta += 1;
    reasons.push(t("R.PossessiveItem", { name: target.name }));
  }
  if (delta) await changeEmotion(actor, delta, reasons);
}

const clashStateFor = (attacker, defender) => game.messages.contents.findLast((m) => {
  const st = m.flags?.projectmoonttrpg?.clashState;
  return !!st && st.attackerActorId === attacker?.id && st.retaliatorActorId === defender?.id;
})?.flags.projectmoonttrpg.clashState ?? null;

async function onClashResolved({ winner, loser, attacker, defender, attackerSkill, defenderSkill, retaliationType } = {}) {
  if (!emotionActive() || !winner || !loser) return;
  const st = clashStateFor(attacker, defender);
  const intercepted = !!st?.targetActorId && st.targetActorId !== st.retaliatorActorId;
  const protectedActor = intercepted ? (canvas.tokens.get(st.targetTokenId)?.actor ?? game.actors.get(st.targetActorId)) : null;
  const oneSided = retaliationType === "onesided";

  // Masochistic's damage reduction (a status script) needs to know the hit about to land is one-sided.
  if (defender) await eePatch(defender, { emotion_onesided: oneSided ? 1 : 0 });

  for (const [actor, won] of [[winner, true], [loser, false]]) {
    if (!canHaveEmotion(actor) || !dispositionState(actor)) continue;
    await applyClashRules(actor, {
      won,
      opponent: won ? loser : winner,
      isAttacker: actor === attacker,
      skillUsed: !!(actor === attacker ? attackerSkill : defenderSkill),
      oneSided,
      intercepted: actor === defender && intercepted,
      protectedUuid: protectedActor?.uuid ?? null,
    });
  }
  // Possessive reads this from the bond, which can be on another client.
  if (attacker && defender) await eePatch(attacker, { emotion_last_target: defender.uuid });
}

async function applyClashRules(actor, c) {
  const s = dispositionState(actor);
  const impassioned = isImpassioned(actor);
  const counters = roundCounters(actor);
  const ignoreCap = holds(s, "Tenacious") || holds(s, "Gloomy") ? actionCount(actor) : 0;
  const ignoredBefore = counters.ignored;
  const reasons = [];
  let delta = 0;
  let lossTaken = false;

  const loss = (why) => {
    if (counters.ignored < ignoreCap) {
      counters.ignored += 1;
      reasons.push(t("LossIgnored", { why, used: counters.ignored, cap: ignoreCap }));
      return;
    }
    delta -= 1;
    lossTaken = true;
    reasons.push(why);
  };

  if (s.primary === "Gloomy") {
    if (!c.won) { delta += 1; reasons.push(t("R.GloomyLose")); }
    else if (impassioned && c.isAttacker && c.oneSided) reasons.push(t("R.GloomyOneSided"));
    else loss(t("R.GloomyWin"));
  } else if (c.won) {
    delta += 1;
    reasons.push(t("R.ClashWin"));
  } else if (holds(s, "Protective") && c.intercepted) {
    reasons.push(t("R.ProtectiveNoLoss"));
  } else {
    loss(t("R.ClashLose"));
  }

  const bond = s.bond ? fromUuidSync(s.bond) : null;
  if (c.won && holds(s, "Focused") && c.isAttacker && isMarked(c.opponent)) { delta += 1; reasons.push(t("R.Focused")); }
  if (c.won && holds(s, "Wrathful") && c.skillUsed) { delta += 1; reasons.push(t("R.Wrathful")); }
  if (c.won && holds(s, "Possessive") && bond && eeGet(bond, "emotion_last_target") === c.opponent?.uuid) { delta += 1; reasons.push(t("R.PossessiveTarget")); }
  if (c.intercepted && holds(s, "Protective")) { delta += 1; reasons.push(t("R.Protective")); }
  if (c.intercepted && holds(s, "Possessive") && c.protectedUuid && c.protectedUuid === s.bond) { delta += 1; reasons.push(t("R.PossessiveProtect")); }
  if (!c.isAttacker && c.oneSided && holds(s, "Masochistic")) { delta += 3; reasons.push(t("R.Masochistic")); }

  const ignoredNow = counters.ignored !== ignoredBefore;
  // At 0 Emotion a loss takes nothing, so there is nothing for a refund to give back.
  const lossApplied = lossTaken && getEmotion(actor) + delta >= 0;
  await eePatch(actor, {
    emotion_loss_taken: lossApplied ? 1 : 0,
    emotion_gloomy_loss: s.primary === "Gloomy" && c.won && lossApplied ? 1 : 0,
    emotion_skill_used: c.skillUsed ? 1 : 0,
    ...(ignoredNow ? { emotion_round: counters.round, emotion_ignored: counters.ignored, emotion_conversions: counters.conversions } : {}),
  });
  // A loss that was ignored or prevented is worth a line even when the total doesn't move.
  await changeEmotion(actor, delta, reasons, { announceZero: ignoredNow || (!c.won && !lossTaken) });
}

async function onTakedown(attacker, victim, kind) {
  if (!emotionActive() || !canHaveEmotion(attacker) || !dispositionState(attacker)) return;
  if (sideOf(attacker) != null && sideOf(attacker) === sideOf(victim)) return;
  const s = dispositionState(attacker);
  const what = t(`R.${kind}`, { name: victim.name });

  if (s.primary === "Gloomy") {
    if (eeGet(attacker, "emotion_gloomy_loss")) {
      await eePatch(attacker, { emotion_gloomy_loss: 0 });
      await changeEmotion(attacker, 1, [what, t("R.GloomyNullify")]);
    }
    return;
  }

  const extras = [];
  if (holds(s, "Focused") && isMarked(victim)) extras.push(t("R.Focused"));
  if (holds(s, "Wrathful") && eeGet(attacker, "emotion_skill_used")) extras.push(t("R.Wrathful"));

  const recipient = (await pickAlly(attacker, { includeSelf: true, prompt: t("SharePrompt", { what }) })) ?? attacker;
  if (recipient === attacker) {
    await changeEmotion(attacker, 1 + extras.length, [what, ...extras]);
  } else {
    await changeEmotion(recipient, 1, [t("R.SharedFrom", { what, name: attacker.name })]);
    if (extras.length) await changeEmotion(attacker, extras.length, [what, ...extras]);
  }
}

async function onRoundEnd(actor) {
  if (!emotionActive() || !actor || !canHaveEmotion(actor)) return;
  const s = dispositionState(actor);
  if (!holds(s, "Tenacious")) return;
  const { value, max } = actor.system.attributes.hp;
  if (value <= 0) return;
  const reasons = [t("R.TenaciousRound")];
  let delta = 1;
  const above = value > max / 2;
  if ((s.tenacious === "below") !== above) {
    delta += 1;
    reasons.push(t(s.tenacious === "below" ? "R.TenaciousBelow" : "R.TenaciousAbove"));
  }
  await changeEmotion(actor, delta, reasons);
}
