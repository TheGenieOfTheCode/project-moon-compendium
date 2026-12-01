import { pickAlly, sideOf } from "../ally-picker.js";
import {
  MARKS, actionCount, canHaveEmotion, changeEmotion, dispositionState, eePatch, emotionActive, isImpassioned, roundCounters,
  setRoundCounters, t,
} from "./common.js";

// Who each attacker last went for (Possessive), and how each actor's last clash went (refunds, takedowns).
const lastTarget = new Map();
export const lastClash = new Map();
// Victim uuid -> hit about to land, so the update that follows can tell a stagger or takedown.
const pendingHits = new Map();

const isMarked = (actor) => MARKS.some((m) => (actor?.getStatusStacks?.(m) ?? 0) > 0);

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
}

function clashStateFor(attacker, defender) {
  for (const m of [...game.messages.contents].reverse()) {
    const st = m.flags?.projectmoonttrpg?.clashState;
    if (st && st.attackerActorId === attacker?.id && st.retaliatorActorId === defender?.id) return st;
  }
  return null;
}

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
  if (attacker && defender) lastTarget.set(attacker.uuid, defender.uuid);
}

async function applyClashRules(actor, c) {
  const s = dispositionState(actor);
  const holds = (n) => s.primary === n || s.secondary === n;
  const impassioned = isImpassioned(actor);
  const counters = roundCounters(actor);
  const ignoreCap = holds("Tenacious") || holds("Gloomy") ? actionCount(actor) : 0;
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
  } else if (holds("Protective") && c.intercepted) {
    reasons.push(t("R.ProtectiveNoLoss"));
  } else {
    loss(t("R.ClashLose"));
  }

  if (c.won && holds("Focused") && c.isAttacker && isMarked(c.opponent)) { delta += 1; reasons.push(t("R.Focused")); }
  if (c.won && holds("Wrathful") && c.skillUsed) { delta += 1; reasons.push(t("R.Wrathful")); }
  if (c.won && holds("Possessive") && s.bond && lastTarget.get(s.bond) === c.opponent?.uuid) { delta += 1; reasons.push(t("R.PossessiveTarget")); }
  if (c.intercepted && holds("Protective")) { delta += 1; reasons.push(t("R.Protective")); }
  if (c.intercepted && holds("Possessive") && c.protectedUuid && c.protectedUuid === s.bond) { delta += 1; reasons.push(t("R.PossessiveProtect")); }
  if (!c.isAttacker && c.oneSided && holds("Masochistic")) { delta += 3; reasons.push(t("R.Masochistic")); }

  lastClash.set(actor.uuid, { won: c.won, lossTaken, gloomyLoss: s.primary === "Gloomy" && c.won && lossTaken, skillUsed: c.skillUsed });
  const ignoredNow = counters.ignored !== roundCounters(actor).ignored;
  if (ignoredNow) await setRoundCounters(actor, counters);
  // A loss that was ignored or prevented is worth a line even when the total doesn't move.
  await changeEmotion(actor, delta, reasons, { announceZero: ignoredNow || (!c.won && !lossTaken) });
}

async function onTakedown(attacker, victim, kind) {
  if (!emotionActive() || !canHaveEmotion(attacker) || !dispositionState(attacker)) return;
  if (sideOf(attacker) != null && sideOf(attacker) === sideOf(victim)) return;
  const s = dispositionState(attacker);
  const holds = (n) => s.primary === n || s.secondary === n;
  const what = t(`R.${kind}`, { name: victim.name });

  if (s.primary === "Gloomy") {
    const last = lastClash.get(attacker.uuid);
    if (last?.gloomyLoss) {
      last.gloomyLoss = false;
      await changeEmotion(attacker, 1, [what, t("R.GloomyNullify")]);
    }
    return;
  }

  const extras = [];
  if (holds("Focused") && isMarked(victim)) extras.push(t("R.Focused"));
  if (holds("Wrathful") && lastClash.get(attacker.uuid)?.skillUsed) extras.push(t("R.Wrathful"));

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
  if (!s || !(s.primary === "Tenacious" || s.secondary === "Tenacious")) return;
  const { value, max } = actor.system.attributes.hp;
  if (value <= 0) return;
  const reasons = [t("R.TenaciousRound")];
  let delta = 1;
  const above = value > max / 2;
  if ((s.tenacious === "below" && !above) || (s.tenacious !== "below" && above)) {
    delta += 1;
    reasons.push(t(s.tenacious === "below" ? "R.TenaciousBelow" : "R.TenaciousAbove"));
  }
  await changeEmotion(actor, delta, reasons);
}
