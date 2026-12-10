import assert from "node:assert/strict";
import { test } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import {
    PIXEL_BUTTON_ANIMATIONS,
    PIXEL_BUTTON_COLORS,
    PixelButton,
    PixelPromptButton,
    resolvePixelPalette,
} from "./index";

test("resolvePixelPalette provides high-contrast themes for blue, green, red, yellow, black, and custom hex", () => {
    for (const color of PIXEL_BUTTON_COLORS) {
        const palette = resolvePixelPalette(color);
        assert.equal(palette.id, color);
        assert.ok(palette.pixelBaseColors.length >= 4, `${color} should have base mosaic shades`);
        assert.ok(palette.pixelGlowColors.length >= 3, `${color} should have glow shades`);
        assert.ok(palette.pixelSparkColor.startsWith("#"));
    }

    // Light surfaces must select black foreground text; dark/vibrant surfaces select white text
    assert.equal(resolvePixelPalette("yellow").text, "#000000");
    assert.equal(resolvePixelPalette("lime").text, "#000000");
    assert.equal(resolvePixelPalette("white").text, "#000000");

    assert.equal(resolvePixelPalette("blue").text, "#FFFFFF");
    assert.equal(resolvePixelPalette("green").text, "#FFFFFF");
    assert.equal(resolvePixelPalette("red").text, "#FFFFFF");
    assert.equal(resolvePixelPalette("black").text, "#FFFFFF");

    // Arbitrary hex support
    const customLight = resolvePixelPalette("#FEF08A");
    assert.equal(customLight.text, "#000000");
    assert.equal(customLight.base, "#fef08a");

    const customDark = resolvePixelPalette("#1E293B");
    assert.equal(customDark.text, "#FFFFFF");
    assert.equal(customDark.base, "#1e293b");
});

test("PixelButton renders SSR-safe markup across color presets and animation variants", () => {
    for (const color of ["blue", "green", "red", "yellow", "black"] as const) {
        for (const animation of PIXEL_BUTTON_ANIMATIONS) {
            const html = renderToStaticMarkup(
                <PixelButton color={color} animation={animation}>
                    <span>Launch</span>
                </PixelButton>
            );
            assert.match(html, /<button/);
            assert.match(html, /type="button"/);
            assert.match(html, new RegExp(`data-pixel-color="${color}"`));
            assert.match(html, new RegExp(`data-pixel-animation="${animation}"`));
            assert.match(html, /<canvas/);
            assert.match(html, />Launch</);
        }
    }
});

test("PixelPromptButton renders live status region outside the button and prompt label", () => {
    const html = renderToStaticMarkup(
        <PixelPromptButton color="green" animation="gather" prompt="Build a pixel pill">
            Generate &amp; copy prompt
        </PixelPromptButton>
    );

    assert.match(html, /Generate &amp; copy prompt/);
    assert.match(html, /data-pixel-color="green"/);
    assert.match(html, /data-pixel-animation="gather"/);
    // Live status region must live outside the <button> element
    assert.match(html, /<\/button><span[^>]*role="status"/);
});

test("PixelButton supports rounded-xl brutal tag sizing without rounded-full clipping", () => {
    const html = renderToStaticMarkup(
        <PixelButton color="yellow" animation="sparkle" surface="brutal" size="tag" rounded="xl">
            <span>3,049</span>
        </PixelButton>
    );

    assert.match(html, /data-pixel-color="yellow"/);
    assert.match(html, /data-pixel-animation="sparkle"/);
    assert.match(html, /min-h-\[34px\]/);
    assert.match(html, /rounded-xl/);
    assert.doesNotMatch(html, /rounded-full/);
});
