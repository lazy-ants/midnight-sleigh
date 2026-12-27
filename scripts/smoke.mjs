// Loads the built game.wasm in Node and plays a few frames through the same
// functions the page uses. It catches a broken build or a changed JSON shape
// that the Go unit tests cannot see.
import { readFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { dirname, join } from "node:path";
import assert from "node:assert/strict";

const dist = join(dirname(fileURLToPath(import.meta.url)), "..", "dist");
await import(join(dist, "wasm_exec.js"));

const go = new Go();
const ready = new Promise(resolve => { globalThis.onGameReady = resolve; });
const { instance } = await WebAssembly.instantiate(readFileSync(join(dist, "game.wasm")), go.importObject);
go.run(instance);
await ready;

for (const name of ["newGame", "setBest", "setViewWidth", "step"]) {
  assert.equal(typeof globalThis[name], "function", `${name} is exported`);
}

assert.equal(globalThis.step(0.016, false, false, false), "{}", "step before newGame is an empty view");

globalThis.newGame(42);
globalThis.setBest(300);
globalThis.setViewWidth(1200);
let view = JSON.parse(globalThis.step(0, false, false, false));
for (const key of ["phase", "score", "lives", "ammo", "newBest", "sleighY", "houses", "hazards", "presents", "events"]) {
  assert.ok(key in view, `the view has "${key}"`);
}
assert.equal(view.phase, "playing");
assert.equal(view.lives, 5);

for (let i = 0; i < 300; i++) view = JSON.parse(globalThis.step(1 / 60, false, i % 2 === 0, i % 30 === 0));
assert.equal(view.phase, "playing", "five seconds of play do not end the night");
assert.ok(view.time > 4, "the clock runs");

const again = (seed) => { globalThis.newGame(seed); let v; for (let i = 0; i < 120; i++) v = globalThis.step(1 / 60, false, false, i % 20 === 0); return v; };
assert.equal(again(7), again(7), "the same seed plays out the same way");
console.log("smoke test passed");
