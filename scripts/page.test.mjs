// Runs web/game.js against a stub page and a stub game, to test what the Go
// tests cannot see: keys, the cards over the game and what the page stores.
import { test } from "node:test";
import { readFileSync } from "node:fs";
import assert from "node:assert/strict";
import vm from "node:vm";

const source = readFileSync(new URL("../web/game.js", import.meta.url), "utf8");

/** Anything the renderer touches: every property is callable and returns the same again. */
const anything = new Proxy(function () {}, { get: (_, key) => (key === Symbol.toPrimitive ? () => 0 : anything), set: () => true, apply: () => anything });

function element(id) {
  const listeners = {};
  return {
    id, hidden: false, textContent: "", style: {}, classList: { add() {}, remove() {} },
    addEventListener: (type, fn) => (listeners[type] ??= []).push(fn),
    click: () => listeners.click?.forEach(fn => fn({})),
    closest: () => (id === "go" ? {} : null),
    getContext: () => anything, appendChild() {}, remove() {}, getBoundingClientRect: () => ({ top: 0, height: 540 }),
  };
}

function openPage({ localStorage } = {}) {
  const elements = {}, listeners = {}, timers = [], stored = new Map();
  const state = { phase: "playing", nights: 0 };
  const page = {
    document: {
      body: element("body"), documentElement: { clientWidth: 960, clientHeight: 540 },
      getElementById: id => (elements[id] ??= element(id)), createElement: () => element(), addEventListener() {},
    },
    addEventListener: (type, fn) => (listeners[type] ??= []).push(fn),
    matchMedia: () => ({ matches: false }), getComputedStyle: () => ({}), navigator: { userAgent: "" }, performance, console, Math,
    requestAnimationFrame: fn => { page.nextFrame = fn; },
    setTimeout: fn => timers.push(fn), clearTimeout: n => { timers[n - 1] = undefined; },
    Go: class {}, WebAssembly: { instantiateStreaming: () => new Promise(() => {}) }, fetch() {},
    newGame: () => { state.nights++; state.phase = "playing"; }, setBest() {}, setViewWidth() {},
    step: (dt, up, down, drop) => {
      state.input = { up, down, drop };
      return JSON.stringify({ phase: state.phase, score: 120, best: 120, houses: [], presents: [], hazards: [], events: [], lives: 5, left: 1, scroll: 0, sleighY: 160 });
    },
  };
  Object.defineProperty(page, "localStorage", { get: localStorage ?? (() => ({ getItem: k => stored.get(k) ?? null, setItem: (k, v) => stored.set(k, v) })) });
  page.window = page;
  vm.runInNewContext(source, page);
  page.onGameReady();
  let now = 0;
  return {
    state, stored, go: page.document.getElementById("go"), overlay: page.document.getElementById("overlay"),
    frame: () => page.nextFrame((now += 16)),
    runTimers: () => timers.splice(0).forEach(fn => fn?.()),
    key: (type, key, code = key, target = null) => {
      const event = { key, code, target, repeat: false, prevented: false, preventDefault() { this.prevented = true; } };
      listeners[type].forEach(fn => fn(event));
      return event;
    },
  };
}

test("a new night started before the end card appears is not covered by it", () => {
  const page = openPage();
  page.go.click();
  page.state.phase = "won";
  page.frame();
  page.key("keydown", "Enter");
  assert.equal(page.state.nights, 2);
  page.runTimers();
  assert.equal(page.overlay.hidden, true);
});

test("the end card still appears when nothing is pressed", () => {
  const page = openPage();
  page.go.click();
  page.state.phase = "lost";
  page.frame();
  page.runTimers();
  assert.equal(page.overlay.hidden, false);
});

test("Enter on the focused Resume button goes on with the night", () => {
  const page = openPage();
  page.go.click();
  page.key("keydown", "Escape");
  const enter = page.key("keydown", "Enter", "Enter", page.go);
  if (!enter.prevented) page.go.click(); // what a browser does next
  assert.equal(page.state.nights, 1);
  assert.equal(page.overlay.hidden, true);
});

test("Enter without focus starts a night and resumes it", () => {
  const page = openPage();
  page.key("keydown", "Enter");
  page.key("keydown", "Escape");
  page.key("keydown", "Enter");
  assert.equal(page.state.nights, 1);
  assert.equal(page.overlay.hidden, true);
});

test("the letter keys work on a non-Latin keyboard layout", () => {
  const page = openPage();
  page.go.click();
  page.key("keydown", "ц", "KeyW");
  page.frame();
  assert.equal(page.state.input.up, true);
  page.key("keyup", "ц", "KeyW");
  page.key("keydown", "ы", "KeyS");
  page.frame();
  assert.deepEqual([page.state.input.up, page.state.input.down], [false, true]);
  page.key("keydown", "з", "KeyP");
  assert.equal(page.overlay.hidden, false);
});

test("a Latin layout keeps its own letters", () => {
  const page = openPage();
  page.go.click();
  page.key("keydown", "z", "KeyW"); // AZERTY: Z is where W is on QWERTY
  page.frame();
  assert.equal(page.state.input.up, false);
  page.key("keydown", "w", "KeyZ");
  page.frame();
  assert.equal(page.state.input.up, true);
});

test("a key pressed before Shift and released after it does not stick", () => {
  const page = openPage();
  page.go.click();
  page.key("keydown", "w", "KeyW");
  page.key("keyup", "W", "KeyW");
  page.frame();
  assert.equal(page.state.input.up, false);
});

test("the game runs when the browser refuses to store anything", () => {
  const page = openPage({ localStorage: () => { throw new Error("SecurityError"); } });
  assert.equal(page.go.disabled, false);
  page.go.click();
  page.state.phase = "won";
  page.frame();
  page.runTimers();
  assert.equal(page.overlay.hidden, false);
  page.go.click();
  page.frame();
  assert.equal(page.state.nights, 2);
});

test("the best score is stored", () => {
  const page = openPage();
  page.go.click();
  page.state.phase = "won";
  page.frame();
  assert.equal(page.stored.get("midnight-sleigh-best"), "120");
});
