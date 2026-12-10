import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import { runInNewContext } from "node:vm";
import { test } from "node:test";
import {
    isLandingPreloaderPath,
    normalizeBootPath,
} from "./landingBootReadiness";

test("isLandingPreloaderPath enables preloader gating only on landing pages", () => {
    assert.equal(normalizeBootPath("/"), "/");
    assert.equal(normalizeBootPath("/clubs/"), "/clubs");

    assert.equal(isLandingPreloaderPath("/"), true);
    assert.equal(isLandingPreloaderPath("/clubs"), true);
    assert.equal(isLandingPreloaderPath("/clubs/"), true);

    assert.equal(isLandingPreloaderPath("/auth/signin"), false);
    assert.equal(isLandingPreloaderPath("/dashboard"), false);
    assert.equal(isLandingPreloaderPath("/docs"), false);
    assert.equal(isLandingPreloaderPath("/profile/u/Vineet-Chandel"), false);
});

test("orbix-intro.js immediately removes preloader on non-landing routes and tracks 0-100 progress on landing routes", () => {
    const source = readFileSync(new URL("../../public/orbix-intro.js", import.meta.url), "utf8");

    function bootWithPath(pathname: string) {
        const listeners = new Map<string, (e?: unknown) => void>();
        const frames = new Map<number, (now: number) => void>();
        let removed = false;
        let nextFrame = 0;
        const counter = { textContent: "000" };
        const intro = {
            querySelector: () => counter,
            remove: () => { removed = true; },
            classList: { add: () => {} },
            addEventListener: () => {},
        };
        const windowObj = {
            location: { pathname },
            matchMedia: () => ({ matches: false }),
            addEventListener: (name: string, fn: (e?: unknown) => void) => listeners.set(name, fn),
            removeEventListener: (name: string) => listeners.delete(name),
            setTimeout: () => 1,
        };
        const documentObj = {
            hidden: false,
            getElementById: () => intro,
            addEventListener: () => {},
            removeEventListener: () => {},
        };
        runInNewContext(source, {
            window: windowObj,
            document: documentObj,
            performance: { now: () => 0 },
            requestAnimationFrame: (fn: (now: number) => void) => {
                const id = ++nextFrame;
                frames.set(id, fn);
                return id;
            },
            cancelAnimationFrame: (id: number) => frames.delete(id),
            clearTimeout: () => {},
            String,
            Math,
        });
        const flushFrames = (count = 24, stepMs = 16) => {
            for (let i = 0; i < count; i++) {
                const entries = [...frames.entries()];
                frames.clear();
                for (const [, fn] of entries) {
                    fn((i + 1) * stepMs);
                }
            }
        };
        return {
            removed: () => removed,
            counter,
            emitProgress: (progress: number) => listeners.get("orbix:progress")?.({ detail: { progress } }),
            emitReady: () => listeners.get("orbix:ready")?.(),
            flushFrames,
        };
    }

    // Non-landing route immediately removes preloader without blocking
    const docsBoot = bootWithPath("/docs");
    assert.equal(docsBoot.removed(), true);

    // Landing route stays open and follows real milestones from 0 -> 100
    const homeBoot = bootWithPath("/");
    assert.equal(homeBoot.removed(), false);
    homeBoot.flushFrames(30, 50);
    // Without real milestones, counter does not jump falsely to 94
    assert.ok(Number(homeBoot.counter.textContent) <= 20);

    homeBoot.emitProgress(56);
    homeBoot.flushFrames(12);
    assert.equal(homeBoot.counter.textContent, "056");

    homeBoot.emitProgress(100);
    // Single frame climbs smoothly rather than snapping abruptly from 56 -> 100
    homeBoot.flushFrames(1);
    assert.ok(Number(homeBoot.counter.textContent) > 56 && Number(homeBoot.counter.textContent) < 70);

    homeBoot.flushFrames(20);
    assert.equal(homeBoot.counter.textContent, "100");
    assert.equal(homeBoot.removed(), false);

    homeBoot.emitReady();
    assert.equal(homeBoot.counter.textContent, "100");
});
