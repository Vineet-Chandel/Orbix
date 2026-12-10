import assert from "node:assert/strict";
import { test } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { MemoryRouter } from "react-router-dom";
import Hero from "./Landing";

test("Hero renders lightweight SSR-visible pill buttons for Developer mode without opacity-0 or multi-filter lag", () => {
    const html = renderToStaticMarkup(
        <MemoryRouter initialEntries={["/"]}>
            <Hero mode="developer" />
        </MemoryRouter>
    );

    assert.match(html, /A developer tool to connect/);
    assert.match(html, />Codexa</);
    assert.match(html, />Clubs</);
    assert.match(html, /class="orbix-hero-pill/);
    assert.doesNotMatch(html, /opacity:\s*0/);
    assert.doesNotMatch(html, /drop-shadow\(/);
});

test("Hero renders lightweight SSR-visible pill buttons for Club mode without opacity-0 or multi-filter lag", () => {
    const html = renderToStaticMarkup(
        <MemoryRouter initialEntries={["/clubs"]}>
            <Hero mode="club" />
        </MemoryRouter>
    );

    assert.match(html, /A complete ecosystem for clubs to organize/);
    assert.match(html, />Events</);
    assert.match(html, />Sponsorships</);
    assert.match(html, /class="orbix-hero-pill/);
    assert.doesNotMatch(html, /opacity:\s*0/);
    assert.doesNotMatch(html, /drop-shadow\(/);
});
