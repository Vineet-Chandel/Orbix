import test from "node:test";
import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
const source = readFileSync(new URL("../public/orbix-intro.js", import.meta.url), "utf8");
function harness(reducedMotion = false, hidden = false, { onIntroTimeout } = {}) {
  const listeners = new Map(), timers = new Map(), appended = [], attrs = new Map();
  let removed = false, leaving = false, nextTimer = 0, nextFrame = 0;
  const counter = { textContent: "000" };
  const makeNode = (tagName = "div") => {
    const node = {
      tagName,
      className: "",
      textContent: "",
      children: [],
      attributes: new Map(),
      setAttribute: (k, v) => node.attributes.set(k, v),
      append: (...children) => node.children.push(...children),
      addEventListener() {},
    };
    return node;
  };
  const intro = {
    querySelector: () => counter,
    remove: () => { removed = true; },
    setAttribute: (k, v) => attrs.set(k, v),
    appendChild: (node) => appended.push(node),
    classList: { add: name => { if (name === "is-leaving") leaving = true; } },
    addEventListener() {},
  };
  const window = {
    matchMedia: () => ({ matches: reducedMotion }),
    addEventListener: (name, fn) => listeners.set(name, fn),
    removeEventListener: name => listeners.delete(name),
    dispatchEvent: (ev) => {
      if (ev.type === "orbix:intro-timeout" && onIntroTimeout) {
        onIntroTimeout(ev);
      }
      return !ev.defaultPrevented;
    },
    setTimeout: (fn, ms) => { const id = ++nextTimer; timers.set(id, { fn, ms }); return id; },
  };
  const document = {
    hidden,
    getElementById: () => intro,
    createElement: makeNode,
    addEventListener() {},
    removeEventListener() {},
  };
  class MockCustomEvent {
    constructor(type, init = {}) {
      this.type = type;
      this.cancelable = Boolean(init.cancelable);
      this.defaultPrevented = false;
    }
    preventDefault() {
      if (this.cancelable) this.defaultPrevented = true;
    }
  }
  runInNewContext(source, { window, document, CustomEvent: MockCustomEvent, performance: { now: () => 0 }, requestAnimationFrame: () => ++nextFrame, cancelAnimationFrame() {},
    clearTimeout: id => timers.delete(id), String, Math });
  return { ready: () => listeners.get("orbix:ready")(), removed: () => removed, leaving: () => leaving, counter, timers, appended, attrs };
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
test("timeout delegates recovery to ToastProvider when mounted and falls back cleanly before React boots", () => {
  let handledCount = 0;
  const handledRun = harness(false, false, {
    onIntroTimeout: (ev) => {
      handledCount += 1;
      ev.preventDefault();
    },
  });
  const watchdog = [...handledRun.timers.values()].find(t => t.ms === 15000);
  assert.ok(watchdog);
  watchdog.fn();
  assert.equal(handledCount, 1);
  assert.equal(handledRun.attrs.get("data-orbix-intro-timed-out"), "true");
  assert.equal(handledRun.appended.length, 0);

  const fallbackRun = harness();
  const fallbackWatchdog = [...fallbackRun.timers.values()].find(t => t.ms === 15000);
  assert.ok(fallbackWatchdog);
  fallbackWatchdog.fn();
  assert.equal(fallbackRun.appended.length, 1);
  assert.equal(fallbackRun.appended[0].className, "orbix-intro__recovery");
  const allText = JSON.stringify(fallbackRun.appended[0]);
  assert.match(allText, /Orbix is taking longer than expected\./);
  assert.match(allText, /Reload page/);
  assert.doesNotMatch(allText, /Orvix/i);
});
