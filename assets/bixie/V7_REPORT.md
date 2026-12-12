# Bixie V7 audit and neutral-model review

## Neutral candidate checkpoint

Blender 4.5.17 LTS produced an [editable full-body candidate](source/bixie.v7.candidate.blend), a [front preview](renders/preview-front.png), and a [three-quarter preview](renders/preview-portrait.png). The draft includes relaxed and technical scenes, a varsity jacket with white sleeves and striped trim, a separate shirt, shorts, gloves, socks, sneakers, and a fleece tail. The renders are 440 × 440 studio previews from the initial candidate.

The candidate still awaits neutral approval. The updated source rebuild, development GLB export and round-trip, high-resolution views, and reference comparison are pending. In this workspace Blender's headless process crashed during Metal initialization. All three original reference sheets were located, and their local transfers failed during DNS resolution. The [review-sheet script](scripts/create_review_sheets.py) generated and verified both layouts with fixture images while the final inputs were pending. Orbix production still serves V5.

## Baseline result before Blender installation

Phase A is complete. The live character is the V5 bust. This workspace contains neither an editable Bixie source nor a production rigged export, and Blender and its Python module are unavailable here. The full-body jacket, relaxed skeleton pose and sculpt need to be authored before phases B–F can pass. A renderer migration would preserve the current mesh and therefore cannot resolve the clothing or shoulder issues on its own. The landing-page character, layout and interactions remain in service. No V7 visual result or expression is approved.

## Installed architecture

| Layer | Finding |
| --- | --- |
| React | 19.3.0 installed and locked. The manifest range is ^19.2.8. |
| Three.js stack | Three.js, React Three Fiber and Drei are absent from the installed frontend packages and lockfile. There is no Three.js GLTFLoader or AnimationMixer in the current mascot. |
| Asset loading | `bixieAsset.ts` lazily loads `Frontend/public/assets/bixie/bixie-v5.glb` with a custom parser for static indexed positions and normals. It flattens node primitives, reads base color and roughness, then batches compatible parts. |
| Current scene | `BixieCanvas.tsx` owns one WebGL canvas per mounted mascot. `bixieRenderer.ts` uses custom lighting and an orthographic projection. The landing view has a slight yaw. The GLB has no baked AO textures or environment map. |
| Expressions and accessories | `bixieExpressions.ts` registers 56 selectable states. The renderer fits eye and mouth contours to a face profile and draws props from renderer-owned geometry. The GLB contains no expression shapes, named attachment anchors or reaction clips. |
| Posture and animation | `bixieBehavior.ts`, `bixieMotion.ts` and shader transforms control gaze, blinks, breathing and a segmented wave. The shoulder, sleeves and cuffs are not bound to a deforming skeleton. |
| Landing and lifecycle | The mascot is mounted above the FAQ's scalloped foreground. Intersection and document visibility checks suspend drawing. The existing canvas caps/adapts its backing resolution, cleans up buffers and falls back to the 800 × 726 transparent WebP or inline vector. |

## V5 asset inventory

The [machine-readable inventory](V7_V5_ASSET_AUDIT.json) records every mesh and material name, base PBR values, per-mesh local bounding boxes, triangle counts, scene roots, joint names, position morph names, animation channel counts, images and rig binding problems. The summary is directly from the current GLB.

| Metric | Value |
| --- | --- |
| Asset transfer | 1,876,484 bytes binary. Estimated gzip level 9 size is 1,234,569 bytes. |
| Geometry | 34 meshes, 101,400 triangles across unique mesh definitions. |
| Neutral asset bounds | X −1.1305 to 1.1305, Y −1.8073 to 1.3848, Z −0.7597 to 0.8688 in GLB units. The mesh nodes in V5 carry no transforms. |
| Material and images | 10 named materials, zero embedded textures. The separate fallback image is 42,222 bytes. |
| Rig and anchors | Zero skinned meshes, bones, morph targets or animation clips in the asset. The inspector fails the production handoff for missing skinning, morphs and clips. |
| Source | V4 and V5 static bust exports and the offline NumPy authoring script are present. An editable artist sculpt and complete body are unavailable. |

Regenerate the machine-readable inventory from the repository root. The command intentionally exits nonzero for the V5 asset because it lacks the requested skinning, morphs and clips.

```sh
python3 assets/bixie/scripts/validate_glb.py --details Frontend/public/assets/bixie/bixie-v5.glb
```

## Comparison against the three supplied references

I captured and inspected the [eight-angle neutral turnaround](../../Frontend/scripts/bixie/verification/v7-baseline-turnaround.jpg) and [19 fixed V5 expressions](../../Frontend/scripts/bixie/verification/v7-baseline-expressions.jpg). Reference A and Reference C show the varsity construction and natural full-body proportions. Reference B governs the emotional poses and symbols. The original images remain in the request and may be loaded into the three local inspector slots. No replacement reference art was generated.

| Review area | Observed V5 gap and required artist work |
| --- | --- |
| Jacket and sleeves | The GLB contains separate left/right panels, plackets, split collar and stripes, cuffs and snaps. In the front render the split collar reads as pointed tips, the shirt opening is broad, and the sleeves have weak shoulder transitions. The profiles and rear reveal a plain central back and a stiff shoulder join. There are no angled welt pockets or continuous striped hem meshes. Build a curved collar, layered panels and crew-neck shirt, shaped sleeve caps, pocket welts, hem and rounded snaps in the source scene. |
| Shoulders and posture | V5 holds the sleeves close and upright. The standing reference shows a softer drop from neck to shoulders, rounded elbows and weight grounded through both feet. Author the relaxed neutral pose outside the bind pose. Use deformable jackets and sleeves through greeting and running. |
| Face and wool | V5 has a recognizably Bixie nose and eyes, but the lower face reads broad and flat. Both rear quadrants show broad rounded wool volumes. The reference has the distinctive high tuft, sweeping offset fringe and multiple distinct rear curls. Retopologize the face for the muzzle and facial motion, and sculpt the wool against front and back profiles. |
| Headphones and ears | The red band and layered near-side cup are present in the profiles. The reference shows stronger depth in the housing, richer reflections and fuller drooping side ears. Shape the housing, pad, band and ear intersections in the full source scene. |
| Full body | V5 ends at the jacket and gloves. Full-body stance, shorts, tail, socks, footwear, weight transfer and running deformation need an authored model. |

### Expression evidence

All 50 reference expressions remain **incomplete for V7**. The 19 names below have fresh baseline captures. The 31 other reference states retain their V5 registry definitions. They did not receive new pose or accessory approval.

| Captured baseline | Gap visible against reference |
| --- | --- |
| Neutral, happy, big smile, laughing, wink | Brows, posture and facial volume remain mostly fixed. Big smile and laughing are nearly identical in the static capture. The laughter strokes are absent, and wink uses a generic smile. |
| Excited, amazed | Both use replacement star eyes. The reference excited pose retains dark ovals with highlights, while amazed uses larger full four-point stars. |
| Love, adore, embarrassed | The first two lack floating hearts. Embarrassed lacks its blue sweat drop. |
| Sad, crying | The face reads sad, and crying has paired streams. Both retain the upright shoulder pose. The tears and facial attachment need re-evaluation against new geometry. |
| Angry, furious | Both show a small red square-like mark. Furious lacks the more open, intense pose in the reference. |
| Thinking, question | Both use a yellow punctuation badge. Thinking lacks the hand at the chin, and question lacks the white outlined tail bubble. |
| Warning, error | Both use the yellow badge, which has a small exclamation mark. Error needs the distinct red triangle and stronger facial pose. |
| Greeting | A black glove lifts with the V5 segments. The visible cuff and sleeve remain rigid and lack the reference garment deformation. |

## Changes and verification

- [GLB validator](scripts/validate_glb.py) adds detailed mesh bounds, material values, bone and node names, supported embedded texture dimensions and invalid skin diagnostics. The live GLB is unchanged. The inspector's inventories describe base POSITION bounds in mesh space and structural bindings. Weight deformation still requires independent animation review.
- [Character specification](CHARACTER_SPEC.md) now includes the V7 full-body ratio, garment layering, shoulder geometry and standing and running pose cues.
- `Frontend/src/components/Bixie/BixiePreview.tsx` adds searchable expression buttons with accept and reject labels and three local reference slots. `BixieCanvas.tsx` now forwards initialization and context-loss diagnostics to its development caller. The successful load path was verified in the browser. Local file attachment and context loss were not exercised in this pass.
- [Inspector screenshot](../../Frontend/scripts/bixie/verification/v7-baseline-inspector.jpg) and the two contact sheets record the baseline at this handoff. The original landing screenshot comparison remains available in the [V6 report](V6_REPORT.md).
- The browser verified search filtering, selected state, the no-match result, reference selection controls, runtime canvas and neutral heading. In a desktop-hosted in-app sample, V5 submitted about **30.6 frames/s at 358 × 325** backing pixels. This sampled CPU submission cadence with adaptive resolution. GPU presentation and mobile hardware FPS remain unmeasured.
- Thirteen targeted tests passed, as did scoped TypeScript, ESLint, isolated preview bundling and the standalone SSR build. The Python audit reproduced the baseline inventory, detected an invalid skin reference and decoded sample PNG, JPEG, WebP and KTX2 headers. The full build hit unused React imports in four existing tests. The standalone full-client build hit an invalid Unicode escape in `ClubDashboardPage.tsx`. Both failures are outside the mascot changes.

## Handoff required to proceed

A character artist needs to supply an editable full-body Bixie source with the revised jacket and neutral pose. The [asset workflow](README.md) defines the offline neutral review and GLB handoff. After neutral approval, inspect the named bone, mesh and shape-key bindings in the real export, then implement and test the Three.js loader, clip mixer, morph ownership and anchor-based accessories against those bindings. Full-body and running screenshots, complete expression sign-off, resource-leak tests and device performance measurements depend on that asset.
