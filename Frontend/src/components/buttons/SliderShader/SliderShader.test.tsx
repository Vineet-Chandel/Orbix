import assert from "node:assert/strict";
import { test } from "node:test";
import { UserPlus } from "lucide-react";
import { renderToStaticMarkup } from "react-dom/server";
import {
    ConnectButton,
    SLIDER_SHADER_CONFIRM_CLASS,
    SliderShader,
    connectConfirmationClass,
} from "./index";

test("SliderShader renders diagonal sheen sweep and icon hover motion classes", () => {
    const html = renderToStaticMarkup(
        <SliderShader variant="yellow" icon={UserPlus}>
            Explore Action
        </SliderShader>
    );

    assert.match(html, /group\/slider/);
    assert.match(html, /after:translate-x-\[380%\]/);
    assert.match(html, /group-hover\/slider:-rotate-12/);
    assert.match(html, />Explore Action</);
});

test("ConnectButton renders via SliderShader and switches cleanly to Requested status", () => {
    const idleHtml = renderToStaticMarkup(
        <ConnectButton name="Vineet Chandel" connecting={false} onConnect={() => {}} />
    );
    assert.match(idleHtml, /group\/slider/);
    assert.match(idleHtml, />Connect</);
    assert.match(idleHtml, /Send connection request to Vineet Chandel/);

    const requestedHtml = renderToStaticMarkup(
        <ConnectButton name="Vineet Chandel" connecting={false} requested animateConfirmation onConnect={() => {}} />
    );
    assert.match(requestedHtml, /role="status"/);
    assert.match(requestedHtml, />Requested</);
    assert.ok(requestedHtml.includes(SLIDER_SHADER_CONFIRM_CLASS));
    assert.equal(connectConfirmationClass, SLIDER_SHADER_CONFIRM_CLASS);
});
