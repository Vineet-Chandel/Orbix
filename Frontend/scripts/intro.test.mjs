import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
const source = readFileSync(new URL("../public/orbix-intro.js", import.meta.url), "utf8");
function harness(reducedMotion = false, hidden = false) {
  const listeners = new Map(), timers = new Map();
  let removed = false, leaving = false, nextTimer = 0, nextFrame = 0;
  const counter = { textContent: "000" };
  const intro = { querySelector: () => counter, remove: () => { removed = true; }, classList: { add: name => { if (name === "is-leaving") leaving = true; } }, addEventListener() {} };
  const window = { matchMedia: () => ({ matches: reducedMotion }), addEventListener: (name, fn) => listeners.set(name, fn),
    removeEventListener: name => listeners.delete(name), setTimeout: (fn, ms) => { const id = ++nextTimer; timers.set(id, { fn, ms }); return id; } };
  const document = { hidden, getElementById: () => intro, addEventListener() {}, removeEventListener() {} };
  runInNewContext(source, { window, document, performance: { now: () => 0 }, requestAnimationFrame: () => ++nextFrame, cancelAnimationFrame() {},
    clearTimeout: id => timers.delete(id), String, Math });
  return { ready: () => listeners.get("orbix:ready")(), removed: () => removed, leaving: () => leaving, counter, timers };
}
test("ready starts the exit immediately, without artificial minimum or completion timer", () => {
  const run = harness();
  run.ready();
  assert.equal(run.counter.textContent, "100");
  assert.equal(run.leaving(), true);
  assert.deepEqual([...run.timers.values()].map(t => t.ms), [1000]);
  [...run.timers.values()][0].fn();
  assert.equal(run.removed(), true);
});
test("reduced motion and hidden tabs remove the intro immediately on readiness", () => {
  for (const run of [harness(true), harness(false, true)]) {
    run.ready();
    assert.equal(run.removed(), true);
    assert.equal(run.timers.size, 0);
  }
});
