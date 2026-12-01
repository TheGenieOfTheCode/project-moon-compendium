import { registerSettings } from "./common.js";
import { registerDispositions } from "./dispositions.js";
import { registerEngine } from "./engine.js";
import { registerPanel } from "./panel.js";
import { registerShoveSocket } from "./shove.js";
import { registerTechniques } from "./techniques.js";

export function registerEmotion() {
  Hooks.once("init", () => registerSettings());
  Hooks.once("ready", () => registerShoveSocket());
  registerDispositions();
  registerEngine();
  registerPanel();
  registerTechniques();
}
