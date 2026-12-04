import assert from "node:assert/strict";
import { test } from "node:test";
import { createOrbitalMaterial } from "./adminOrbitalMaterial";

test("missing WebGL returns null so the existing Canvas renderer can paint", () => {
    const previous = Object.getOwnPropertyDescriptor(globalThis, "document");
    Object.defineProperty(globalThis, "document", { configurable: true, value: {
        createElement: () => ({ getContext: () => null }),
    } });
    try {
        assert.equal(createOrbitalMaterial({} as HTMLCanvasElement, 384), null);
    } finally {
        if (previous) Object.defineProperty(globalThis, "document", previous);
        else Reflect.deleteProperty(globalThis, "document");
    }
});

test("failed shader compilation releases allocated GPU resources", () => {
    const previous = Object.getOwnPropertyDescriptor(globalThis, "document");
    const deleted: string[] = [];
    const gl = {
        createProgram: () => ({}), createBuffer: () => ({}), createTexture: () => ({}),
        createShader: () => ({}), shaderSource: () => {}, compileShader: () => {},
        getShaderParameter: () => false,
        deleteShader: () => deleted.push("shader"), deleteProgram: () => deleted.push("program"),
        deleteBuffer: () => deleted.push("buffer"), deleteTexture: () => deleted.push("texture"),
    };
    Object.defineProperty(globalThis, "document", { configurable: true, value: {
        createElement: () => ({ getContext: () => gl, addEventListener: () => {}, removeEventListener: () => {} }),
    } });
    try {
        assert.equal(createOrbitalMaterial({} as HTMLCanvasElement, 384), null);
        assert.deepEqual(deleted.sort(), ["buffer", "program", "shader", "shader", "texture"]);
    } finally {
        if (previous) Object.defineProperty(globalThis, "document", previous);
        else Reflect.deleteProperty(globalThis, "document");
    }
});
