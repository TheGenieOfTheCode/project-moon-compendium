import { MODULE_ID, postEmotionMessage, t } from "./common.js";

const SOCKET = `module.${MODULE_ID}`;

export function registerShoveSocket() {
  game.socket.on(SOCKET, async (data) => {
    if (data?.type !== "shove" || !game.user.isGM || game.users.activeGM?.id !== game.user.id) return;
    const doc = await fromUuid(data.tokenUuid);
    if (doc) await doc.update({ x: data.x, y: data.y });
  });
}

/** Pushes the target straight away from the pusher, one square at a time, stopping at walls and tokens. */
export async function shove(pusher, target, n) {
  const from = pusher?.getActiveTokens()[0];
  const tok = target?.getActiveTokens()[0];
  if (!from || !tok || !n) return;
  const size = canvas.grid.size;
  const dx = Math.sign(Math.round((tok.center.x - from.center.x) / size));
  const dy = Math.sign(Math.round((tok.center.y - from.center.y) / size));
  if (!dx && !dy) return;
  const rect = canvas.dimensions.sceneRect;
  let { x, y } = tok.document;
  let center = { x: tok.center.x, y: tok.center.y };
  let moved = 0;
  for (let i = 0; i < n; i++) {
    const nx = x + dx * size;
    const ny = y + dy * size;
    const next = { x: center.x + dx * size, y: center.y + dy * size };
    if (nx < rect.x || ny < rect.y || nx + tok.w > rect.right || ny + tok.h > rect.bottom) break;
    if (CONFIG.Canvas.polygonBackends.move.testCollision(center, next, { type: "move", mode: "any" })) break;
    if (canvas.tokens.placeables.some((o) => o !== tok && o.bounds.contains(next.x, next.y))) break;
    x = nx;
    y = ny;
    center = next;
    moved += 1;
  }
  if (moved) {
    if (tok.document.isOwner) await tok.document.update({ x, y });
    else game.socket.emit(SOCKET, { type: "shove", tokenUuid: tok.document.uuid, x, y });
  }
  await postEmotionMessage(pusher, 0, [t(moved === n ? "ShoveDone" : "ShoveBlocked", { name: target.name, n: moved, want: n })]);
}
