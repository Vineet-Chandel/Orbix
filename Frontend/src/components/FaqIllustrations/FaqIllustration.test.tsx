import React from "react";
import assert from "node:assert/strict";
import { test } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { FAQ_MODELS, FaqIllustration, faqModelForIndex } from "./index";

test("all six vector illustrations are distinct and repeat in sequential order", () => {
    const rendered = FAQ_MODELS.map(model => renderToStaticMarkup(<FaqIllustration model={model} />));
    assert.equal(new Set(rendered).size, 6);
    for (let i = 0; i < 24; i++) {
        assert.equal(faqModelForIndex(i), FAQ_MODELS[i % 6]);
    }
    for (let i = 0; i < rendered.length; i++) {
        assert.ok(rendered[i].includes(`data-faq-model="${FAQ_MODELS[i]}"`));
        assert.match(rendered[i], /viewBox="0 0 360 270"/);
        assert.doesNotMatch(rendered[i], /<image|<img|href="https?/);
    }
});
