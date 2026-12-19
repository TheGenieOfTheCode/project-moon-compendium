import { runAsOwnerOrGM } from "/systems/projectmoonttrpg/module/easy-effects/gm-route.js";
import { stampEffectEasyEffects } from "/systems/projectmoonttrpg/module/easy-effects/sync-from-effects.js";
import {
  EMOTION_ICON, FERVOR, MODULE_ID, canHaveEmotion, changeEmotion, dispositionState, eeGet, eePatch, emotionActive, getEmotion,
  hasAugmentEffect, isImpassioned, isMarked, postEmotionMessage, t,
} from "./common.js";
import { emotionLevelCost, changeDisposition } from "./panel.js";
import { shove } from "./shove.js";

const PACK = `${MODULE_ID}.emotion`;
const RUNTIME_PREFIX = "Technique: ";
const REMINDERS = ["Quick Step", "Sleight of Hand", "Adaptability", "Shrug Off", "Headlock", "Toughen Up", "Upheaval", "Create Barrier", "Overextension", "Versatility", "Full Reversal"];
let catalog = null;

async function techniques() {
  if (catalog) return catalog;
  const docs = await game.packs.get(PACK)?.getDocuments() ?? [];
  catalog = docs.filter((d) => d.flags?.[MODULE_ID]?.technique).map((d) => ({ doc: d, ...d.flags[MODULE_ID].technique }))
    .sort((a, b) => a.doc.sort - b.doc.sort);
  return catalog;
}

const textOf = (tech, n) => tech.doc.system.positive.replace(/<[^>]+>/g, "").replace(/\[([^\]]+)\]/g, (m, expr) => {
  try { return String(Roll.safeEval(expr.replace(/\bN\b/g, String(n)))); } catch { return m; }
});

function costOf(tech, n, actor, { asAction = false } = {}) {
  if (tech.doc.name === "Emotion Level") return emotionLevelCost(actor) + (asAction ? 2 : 0);
  return tech.per * (tech.stack ? n : 1);
}

const procLabel = (tech) => t(`Proc.${tech.proc}`);

function findActorByItemIds(ids) {
  const wanted = ids.filter(Boolean);
  if (!wanted.length) return null;
  const pool = [...canvas.tokens.controlled.map((tk) => tk.actor), ...(game.combat?.combatants.map((c) => c.actor) ?? []), ...game.actors];
  return pool.find((a) => a && wanted.some((id) => a.items.has(id))) ?? null;
}

// Focused (Impassioned) against a Marked target: -1 per unique Technique; the caller keeps the total at 1 or more.
function focusedDiscount(actor, targetActor, count) {
  if (!count || dispositionState(actor)?.primary !== "Focused" || !isImpassioned(actor)) return 0;
  return isMarked(targetActor) ? count : 0;
}

const stepperHtml = () => `<span class="pmc-step"><button type="button" data-step="-1" aria-label="${t("Fewer")}">−</button><span class="pmc-n">1</span><button type="button" data-step="1" aria-label="${t("More")}">+</button></span>`;

// On a 1080p screen the Retaliate dialog plus the list is taller than the window and Confirm drops off the bottom.
function keepOnScreen(app, list) {
  // The system caps its dialogs with a max-height, and the content past it is hidden, not scrolled.
  const room = Math.min(window.innerHeight - 16, parseFloat(getComputedStyle(app.element).maxHeight) || Infinity);
  const content = app.element.querySelector(".window-content");
  const needed = () => app.element.getBoundingClientRect().height + content.scrollHeight - content.clientHeight;
  if (needed() > room) list.style.maxHeight = `${Math.max(120, list.getBoundingClientRect().height - (needed() - room))}px`;
  app.setPosition({ top: Math.max(8, Math.round((window.innerHeight - Math.min(needed(), room)) / 2)), height: "auto" });
}

function bindSteppers(root, list, refresh) {
  root.addEventListener("click", (event) => {
    const step = event.target.closest("[data-step]");
    if (!step) return;
    event.preventDefault();
    const row = step.closest(".pmc-tech-row");
    const tech = list[Number(row.dataset.index)];
    const nEl = row.querySelector(".pmc-n");
    nEl.textContent = Math.min(tech.max, Math.max(1, Number(nEl.textContent) + Number(step.dataset.step)));
    refresh();
  });
}

async function injectSection(app, element, { actor, mode, targetActor }) {
  const list = (await techniques()).filter((tch) => !tch.actionOnly && (mode === "attack" || !tch.attackOnly));
  const have = getEmotion(actor);
  const section = document.createElement("div");
  section.className = "pmc-techniques";
  section.innerHTML = `<h4 class="pmc-tech-title"><span>${t("Techniques")}</span><span class="pmc-have"><img src="${EMOTION_ICON}" alt=""> ${t("EmotionCount", { n: have })}</span></h4>
    <div class="ammo-choice-list pmc-tech-list">${list.map((tch, i) => `
      <label class="ammo-choice pmc-tech-row" data-index="${i}">
        <input type="checkbox" name="pmcTech" value="${i}">
        <div class="ammo-choice__content">
          <div class="ammo-choice__header">
            <span class="ammo-choice__name">${tch.doc.name}</span>
            <span class="tag">${procLabel(tch)}</span>
            ${tch.stack ? stepperHtml() : ""}
            <span class="tag pmc-cost"></span>
          </div>
          <div class="pmc-tech-text"></div>
        </div>
      </label>`).join("")}</div>
    <div class="pmc-total"><span>${t("SpentOnConfirm")}</span><span>${t("Total")} <b class="pmc-sum">0</b> / ${have}</span></div>`;

  const anchor = element.querySelector(".consume-toggle:not([style*='none'])") ?? element.querySelector(".form-footer, footer");
  anchor?.before(section);
  const rows = [...section.querySelectorAll(".pmc-tech-row")];
  const state = () => rows.map((row) => ({ tech: list[Number(row.dataset.index)], on: row.querySelector("input").checked, n: Number(row.querySelector(".pmc-n")?.textContent ?? 1), row }));
  const refresh = () => {
    const st = state();
    const picked = st.filter((s) => s.on);
    const raw = picked.reduce((sum, s) => sum + costOf(s.tech, s.n, actor), 0);
    const discount = focusedDiscount(actor, targetActor, picked.length);
    const total = picked.length ? Math.max(1, raw - discount) : 0;
    for (const s of st) {
      s.row.querySelector(".pmc-cost").textContent = costOf(s.tech, s.n, actor);
      s.row.querySelector(".pmc-tech-text").textContent = textOf(s.tech, s.n);
      const tooMuch = !s.on && total + costOf(s.tech, s.n, actor) > have;
      s.row.classList.toggle("pmc-on", s.on);
      s.row.classList.toggle("pmc-off", tooMuch);
      s.row.querySelector("input").disabled = tooMuch;
    }
    section.querySelector(".pmc-sum").textContent = discount ? `${total} (${t("FocusedDiscount", { n: discount })})` : total;
    section.dataset.total = total;
  };
  section.addEventListener("change", refresh);
  bindSteppers(section, list, refresh);
  refresh();
  // The system's dialog is sized for its own list; the Technique rows need a little more room.
  const width = app.element.getBoundingClientRect().width;
  app.setPosition(width < 520 ? { width: 520, height: "auto" } : { height: "auto" });
  keepOnScreen(app, section.querySelector(".pmc-tech-list"));

  // Read the picks before the system's own button handler closes the dialog.
  element.addEventListener("click", (event) => {
    const btn = event.target.closest("button[data-action]");
    if (!btn || (!["confirm", "ok", "roll", "submit"].includes(btn.dataset.action) && btn.type !== "submit")) return;
    const picks = state().filter((s) => s.on).map((s) => ({ tech: s.tech, n: s.tech.stack ? s.n : 1 }));
    if (picks.length) void declare(actor, picks, Number(section.dataset.total) || 0, { mode });
  }, true);
}

async function declare(actor, picks, total, { mode }) {
  if (total > getEmotion(actor)) return ui.notifications.warn(t("NotEnough"));
  const names = picks.map((p) => (p.tech.stack ? `${p.tech.doc.name} ×${p.n}` : p.tech.doc.name));
  await changeEmotion(actor, -total, [t("Declared", { list: names.join(", ") })]);
  // A shared flag: the clash may resolve on another player's client.
  await eePatch(actor, { emotion_spent: (eeGet(actor, "emotion_spent") ?? 0) + total });
  for (const p of picks) {
    const script = stampEffectEasyEffects(p.tech.doc.system.easyEffects ?? "", { mode: "positive", n: p.n, procResult: "none", procChoice: "none" });
    if (script.trim()) {
      const data = {
        name: RUNTIME_PREFIX + p.tech.doc.name, type: "status", img: p.tech.doc.img,
        system: { description: p.tech.doc.system.positive, stacks: 1, stackMax: 1, easyEffects: script },
        flags: { [MODULE_ID]: { runtimeTechnique: true } },
      };
      await actor.addStatusStacks(data.name, 1, data);
    }
    if (p.tech.proc === "always" && REMINDERS.includes(p.tech.doc.name)) await remind(actor, p.tech.doc.name, p.n, mode);
  }
}

async function remind(actor, name, n, mode = "clash") {
  const key = name === "Upheaval" && mode === "action" ? "UpheavalAction" : name.replace(/ /g, "");
  await postEmotionMessage(actor, 0, [`${name}: ${t(`Remind.${key}`, { n, n2: 2 * n, n3: 3 * n })}`]);
}

async function onProc({ procName, proc, proccer, focus, target } = {}) {
  const name = String(procName ?? "");
  if (!name.startsWith(RUNTIME_PREFIX)) return;
  const tech = name.slice(RUNTIME_PREFIX.length);
  const actor = proccer ?? focus;
  const n = Number(proc?.binds?.n ?? 1) || 1;
  if (!actor) return;
  if (tech === "Shove") return shove(actor, target, n);
  if (tech === "Emotion Level") return emotionLevel(actor);
  if (tech === "Mood Swing") return changeDisposition(actor, "Mood Swing");
  if (REMINDERS.includes(tech)) return remind(actor, tech, n);
}

async function emotionLevel(actor, { asAction = false } = {}) {
  await runAsOwnerOrGM(actor, "recoverPool", { noun: "light", amount: 1 });
  const uses = (eeGet(actor, "emotion_level_uses") ?? 0) + 1;
  await eePatch(actor, { emotion_level_uses: uses });
  if (hasAugmentEffect(actor, FERVOR)) await runAsOwnerOrGM(actor, "setStatusStacks", { statusName: FERVOR, amount: Math.min(uses, 3) });
  await postEmotionMessage(actor, 0, [t(asAction ? "EmotionLevelAction" : "EmotionLevelDone", { uses })]);
}

async function onClashResolved({ winner, attacker, defender } = {}) {
  for (const actor of [attacker, defender].filter(Boolean)) {
    const armed = actor.items.filter((i) => i.type === "status" && i.flags?.[MODULE_ID]?.runtimeTechnique);
    if (armed.length && actor.isOwner) await actor.deleteEmbeddedDocuments("Item", armed.map((i) => i.id));
    else for (const i of armed) await runAsOwnerOrGM(actor, "setStatusStacks", { statusName: i.name, amount: 0 });
    const spent = eeGet(actor, "emotion_spent") ?? 0;
    if (spent) await eePatch(actor, {}, ["emotion_spent"]);
    // Tenacious (Impassioned): a successful Technique use regens 3 HP per Emotion spent.
    if (spent && actor === winner && dispositionState(actor)?.primary === "Tenacious" && isImpassioned(actor)) {
      await runAsOwnerOrGM(actor, "recoverPool", { noun: "hp", amount: 3 * spent });
      await postEmotionMessage(actor, 0, [t("TenaciousHeal", { hp: 3 * spent })]);
    }
  }
}

async function useAsAction(actor) {
  if (!actor?.isOwner || !emotionActive() || !canHaveEmotion(actor)) return;
  const list = (await techniques()).filter((tch) => tch.onAction);
  const meditation = hasAugmentEffect(actor, "Meditation");
  const have = getEmotion(actor);
  const rows = list.map((tch, i) => `
    <label class="ammo-choice pmc-tech-row" data-index="${i}">
      <input type="radio" name="pmcAction" value="${i}">
      <div class="ammo-choice__content">
        <div class="ammo-choice__header"><span class="ammo-choice__name">${tch.doc.name}</span>
          ${tch.stack ? stepperHtml() : ""}
          <span class="tag pmc-cost"></span></div>
        <div class="pmc-tech-text"></div>
      </div></label>`).join("") + (meditation ? `
    <label class="ammo-choice pmc-tech-row" data-index="meditation">
      <input type="radio" name="pmcAction" value="meditation">
      <div class="ammo-choice__content"><div class="ammo-choice__header"><span class="ammo-choice__name">Meditation</span><span class="tag pmc-cost">0</span></div>
        <div class="pmc-tech-text">${t("MeditationText")}</div></div></label>` : "");
  const content = `<div class="weapon-ammo-dialog pmc-techniques pmc-actions-list"><h4 class="pmc-tech-title"><span>${t("AsAction")}</span><span class="pmc-have"><img src="${EMOTION_ICON}" alt=""> ${t("EmotionCount", { n: have })}</span></h4>
    <div class="ammo-choice-list pmc-tech-list">${rows}</div><div class="pmc-total"><span>${t("UsesAction")}</span></div></div>`;

  const onPick = async (pick) => {
    // DialogV2 hands back the button's action name when its callback returns nothing.
    if (!pick || typeof pick !== "object") return;
    if (pick.meditation) {
      await actor.addStatusStacks("Staggered", 1);
      await changeEmotion(actor, 8, [t("MeditationReason")]);
      return;
    }
    const cost = costOf(pick.tech, pick.n, actor, { asAction: true });
    if (cost > getEmotion(actor)) return ui.notifications.warn(t("NotEnough"));
    const label = pick.tech.stack ? `${pick.tech.doc.name} ×${pick.n}` : pick.tech.doc.name;
    await changeEmotion(actor, -cost, [t("UsedAsAction", { name: label })]);
    const name = pick.tech.doc.name;
    if (name === "Emotion Level") return emotionLevel(actor, { asAction: true });
    if (name === "Mood Swing") return changeDisposition(actor, "Mood Swing");
    return remind(actor, name, pick.n, "action");
  };

  const dialog = new foundry.applications.api.DialogV2({
    submit: (result) => onPick(result),
    window: { title: t("UseTechniqueTitle", { name: actor.name }), icon: "fa-solid fa-hand-sparkles" },
    classes: ["projectmoonttrpg", "PMTTRPG-dialog"],
    position: { width: 520 },
    content,
    buttons: [
      { action: "cancel", label: t("Cancel") },
      { action: "use", label: t("Use"), icon: "fa-solid fa-hand-sparkles", default: true, callback: (event, button) => {
        const form = button.form;
        const v = form.querySelector("input[name=pmcAction]:checked")?.value;
        if (v == null) return null;
        if (v === "meditation") return { meditation: true };
        const row = form.querySelector(`.pmc-tech-row[data-index="${v}"]`);
        return { tech: list[Number(v)], n: Number(row.querySelector(".pmc-n")?.textContent ?? 1) };
      } },
    ],
    rejectClose: false,
  });
  await dialog.render({ force: true });
  const el = dialog.element;
  const refresh = () => {
    for (const row of el.querySelectorAll(".pmc-tech-row[data-index]:not([data-index=meditation])")) {
      const tech = list[Number(row.dataset.index)];
      const n = Number(row.querySelector(".pmc-n")?.textContent ?? 1);
      const cost = costOf(tech, n, actor, { asAction: true });
      row.querySelector(".pmc-cost").textContent = cost;
      row.querySelector(".pmc-tech-text").textContent = tech.doc.name === "Upheaval" ? t("Remind.UpheavalAction", { n3: 3 * n }) : textOf(tech, n);
      const tooMuch = cost > have;
      row.classList.toggle("pmc-off", tooMuch);
      row.querySelector("input").disabled = tooMuch;
    }
    el.querySelectorAll(".pmc-tech-row").forEach((r) => r.classList.toggle("pmc-on", r.querySelector("input").checked));
    el.querySelector("button[data-action=use]").disabled = !el.querySelector("input[name=pmcAction]:checked:not(:disabled)");
  };
  el.addEventListener("change", refresh);
  bindSteppers(el, list, refresh);
  refresh();
  keepOnScreen(dialog, el.querySelector(".pmc-tech-list"));
}

export function registerTechniques() {
  Hooks.on("renderDialogV2", (app, element) => {
    const root = element instanceof HTMLElement ? element : element?.[0];
    if (!root || root.querySelector(".pmc-techniques") || !emotionActive()) return;
    if (root.querySelector("input[name=skillId]")) {
      const ids = [...root.querySelectorAll("input[name=skillId]")].map((i) => i.value);
      const actor = findActorByItemIds(ids);
      if (actor && canHaveEmotion(actor)) void injectSection(app, root, { actor, mode: "attack", targetActor: game.user.targets.first()?.actor ?? null });
    } else if (root.querySelector("input[name=retaliationType]")) {
      const ids = [...root.querySelectorAll("select[name=retaliationItemId] option")].map((o) => o.value);
      const actor = findActorByItemIds(ids);
      if (actor && canHaveEmotion(actor)) void injectSection(app, root, { actor, mode: "defense", targetActor: null });
    }
  });
  Hooks.on("pmttrpg.procTriggered", (payload) => { void onProc(payload); });
  Hooks.on("pmttrpg.clashResolved", (payload) => { void onClashResolved(payload); });
  Hooks.on("pmcomp.useTechnique", (actor) => { void useAsAction(actor); });
}
