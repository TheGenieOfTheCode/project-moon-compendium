import { registerActorSheet } from "./actor-sheet.js";
import { registerAwakened } from "./awakened.js";
import { registerItemSheet } from "./item-sheet.js";
import { registerManifest } from "./manifest.js";
import { registerPrepare } from "./prepare.js";

// Maxo's Abnormal Mystery Research, pages 10 to 13: Awakened, Permanent and Manifested Mysteries.
export function registerMysteries() {
  Hooks.once("init", () => registerPrepare());
  registerActorSheet();
  registerItemSheet();
  registerAwakened();
  registerManifest();
}
