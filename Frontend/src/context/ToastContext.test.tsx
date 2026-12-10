import assert from "node:assert/strict";
import { test } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { ToastProvider, ToastReloadButton } from "./ToastContext";
import { OrbixInitialLoader } from "../components/ui/loader/OrbixInitialLoader";

test("OrbixInitialLoader renders inside ToastProvider without inline recovery banner", () => {
    const html = renderToStaticMarkup(
        <ToastProvider>
            <OrbixInitialLoader fullscreen={false} onRetry={() => {}} onBypass={() => {}} />
        </ToastProvider>
    );

    assert.match(html, /orbix-intro/);
    assert.match(html, /orbix-toast-stack/);
    assert.doesNotMatch(html, /orbix-intro__recovery/);
    assert.doesNotMatch(html, /Orvix/i);
});

test("ToastReloadButton uses standard neo-brutalist action button markup", () => {
    const html = renderToStaticMarkup(<ToastReloadButton />);
    assert.match(html, /type="button"/);
    assert.match(html, />Reload page</);
    assert.match(html, /bg-\[#FFE566\]/);
});
