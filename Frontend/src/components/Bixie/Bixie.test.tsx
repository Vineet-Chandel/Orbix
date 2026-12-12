import assert from "node:assert/strict";
import { test } from "node:test";
import { renderToStaticMarkup } from "react-dom/server";
import { Bixie } from "./Bixie";
import { BIXIE_HOVER_MOODS, BIXIE_IDLE_MOODS, BixieStateController, bixieLook, bixieTapMood } from "./bixieBehavior";

test("Bixie renders static and vector fallbacks and keyboard-accessible interaction", () => {
    const html = renderToStaticMarkup(<Bixie />);
    assert.match(html, /data-bixie-mood="neutral"/);
    assert.match(html, /aria-label="Bixie, Orbix mascot\. Tap to interact\."/);
    assert.match(html, /<svg/);
    assert.match(html, /bixie-v5-fallback.webp/);
});

test("pointer eye displacement is bounded and follows direction", () => {
    assert.deepEqual(bixieLook(0, 0), { x: 0, y: 0 });
    const look = bixieLook(500, -300);
    assert.ok(look.x > 0 && look.y < 0);
    assert.ok(Math.hypot(look.x, look.y) <= 5.00001);
    assert.ok(bixieLook(10, 0).x < bixieLook(200, 0).x);
});

test("idle, hover and repeated-tap moods match requested behavior", () => {
    assert.ok(BIXIE_IDLE_MOODS.includes("neutral"));
    assert.ok(BIXIE_IDLE_MOODS.includes("coding"));
    assert.deepEqual(BIXIE_HOVER_MOODS, ["love", "excited", "amazed"]);
    assert.equal(bixieTapMood(1), "greeting");
    assert.equal(bixieTapMood(2), "sad");
    assert.equal(bixieTapMood(4), "crying");
});

test("all 56 expressions resolve to valid facial parameters", async () => {
    const { BIXIE_EXPRESSIONS, EXPRESSION } = await import("./bixieExpressions");
    assert.equal(BIXIE_EXPRESSIONS.length, 56);
    for (const mood of BIXIE_EXPRESSIONS) {
        assert.ok(EXPRESSION[mood].eye);
        assert.ok(EXPRESSION[mood].mouth);
        assert.ok(Number.isFinite(EXPRESSION[mood].brow));
    }
});

test("3D geometry has finite normals and valid triangle indices", async () => {
    const { sphereGeometry, sparkleGeometry, tubeGeometry, arcPoints, cushionGeometry } = await import("./bixieGeometry");
    for (const mesh of [sphereGeometry(), cushionGeometry(), sparkleGeometry(), tubeGeometry(arcPoints(1,1,0,Math.PI),.1)]) {
        assert.ok(mesh.vertices.every(Number.isFinite));
        assert.ok(mesh.indices.every(i => i < mesh.vertices.length / 6));
        assert.equal(mesh.indices.length % 3, 0);
    }
});

test("authored GLB parses and batches safely", async()=>{
    const {readFileSync}=await import("node:fs");
    const {parseBixieGlb,batchBixieParts}=await import("./bixieAsset");
    const bytes=readFileSync(new URL("../../../public/assets/bixie/bixie-v5.glb",import.meta.url));
    const parts=parseBixieGlb(Uint8Array.from(bytes).buffer);
    assert.ok(parts.some(p=>p.name==="head.face"));
    assert.equal(parts.filter(p=>p.name==="head.wool").length,1);
    assert.ok(parts.some(p=>p.name==="head.band.shell"));
    const batches=batchBixieParts(parts);
    assert.ok(batches.length<parts.length);
    for(const part of batches){
        assert.ok(part.geometry.vertices.every(Number.isFinite));
        assert.ok(part.geometry.indices.every(i=>i<part.geometry.vertices.length/6));
    }
    assert.ok(bytes.length<2_000_000);
});
test("surface rig generates finite, consistent morph and tear geometry",async()=>{
    const {eyeContour,mouthContour,patchGeometry,tearGeometry,glassesGeometry,faceDepth}=await import("./bixieRig");
    const {EXPRESSION}=await import("./bixieExpressions");
    const count=patchGeometry(eyeContour("open",1)).vertices.length;
    for(const e of Object.values(EXPRESSION)){
        for(const contour of [eyeContour(e.eye,1),mouthContour(e.mouth)]){
            const mesh=patchGeometry(contour);
            assert.equal(mesh.vertices.length,count);
            assert.ok(mesh.vertices.every(Number.isFinite));
            assert.ok(mesh.indices.every(i=>i<mesh.vertices.length/6));
        }
    }
    assert.ok(faceDepth(0,.05)>faceDepth(.4,.05));
    for(const mesh of [tearGeometry(-1),glassesGeometry(true),glassesGeometry(false)])assert.ok(mesh.vertices.every(Number.isFinite));
});
test("context reactions and tap priorities survive incidental movement",()=>{
    const c=new BixieStateController();c.reset(0);
    c.context("platforms",100);
    c.move(200);assert.equal(c.tick(300),"focused");
    c.tap(400);assert.equal(c.tick(500),"greeting");
    c.tap(550);c.tap(650);c.tap(750);assert.equal(c.tick(800),"crying");
    c.context("events",900);assert.equal(c.tick(1000),"crying");
    assert.equal(c.tick(3800),"neutral");
});

test("greeting raises a connected arm and returns to rest; distress is not joy",async()=>{
    const {greetingPose,blinkAmount}=await import("./bixieMotion");
    const {EXPRESSION}=await import("./bixieExpressions");
    assert.equal(greetingPose(0).shoulder,0);
    assert.ok(greetingPose(1).shoulder>1.5);
    assert.equal(greetingPose(3).shoulder,0);
    assert.equal(EXPRESSION["heavy-crying"].mouth,"distress");
    assert.equal(EXPRESSION["tears-of-joy"].mouth,"open");
    assert.ok(blinkAmount(4120)<.1);
});

test("earcup triangles connect neighboring lathe rings, and arm parts stay separate",async()=>{
    const {readFileSync}=await import("node:fs");
    const {parseBixieGlb,batchBixieParts,armSide}=await import("./bixieAsset");
    const parts=parseBixieGlb(Uint8Array.from(readFileSync(new URL("../../../public/assets/bixie/bixie-v5.glb",import.meta.url))).buffer);
    for(const part of parts.filter(p=>p.name.startsWith("head.shell.")||p.name.startsWith("head.pad."))){
        const {indices,vertices}=part.geometry;
        assert.equal(vertices.length/6,42*48);
        for(let i=0;i<indices.length;i+=3){
            const rings=[indices[i],indices[i+1],indices[i+2]].map(n=>Math.floor(n/48));
            assert.ok(Math.max(...rings)-Math.min(...rings)<=1);
        }
    }
    for(const side of [-1,1]){
        assert.ok(parts.some(p=>p.name===`body.glove.${side}`));
        assert.ok(parts.some(p=>p.name===`body.sleeve.${side}`));
        assert.ok(batchBixieParts(parts).filter(p=>armSide(p.name)===side).length>1);
    }
});
