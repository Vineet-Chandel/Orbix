import assert from "node:assert/strict";
import { test } from "node:test";
import { increment, transform, type Quaternion, type Vec } from "./adminOrbitalMath";

const identity: Quaternion = [0, 0, 0, 1];
const near = (actual: number, expected: number) => assert.ok(Math.abs(actual - expected) < 1e-9);

test("horizontal and vertical rotation share one normalized 3D orientation", () => {
    const q = increment(identity, 0, Math.PI / 2);
    const front = transform([0, 0, 1], q);
    near(front[0], 1); near(front[2], 0);
    const tilted = transform(front, increment(identity, Math.PI / 2, 0));
    near(Math.hypot(...tilted), 1);
});

test("a half turn moves the front branding to the occluded hemisphere", () => {
    const back = transform([0, 0, 1], increment(identity, 0, Math.PI));
    near(back[2], -1);
});

test("repeated mixed-axis drag does not accumulate scale or quaternion drift", () => {
    let q = identity;
    for (let i = 0; i < 10_000; i++) q = increment(q, .013, -.007);
    near(Math.hypot(...q), 1);
    const a: Vec = transform([1, 0, 0], q);
    const b: Vec = transform([0, 1, 0], q);
    near(Math.hypot(...a), 1); near(Math.hypot(...b), 1);
    near(a[0] * b[0] + a[1] * b[1] + a[2] * b[2], 0);
});
