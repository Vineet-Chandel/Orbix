# Bixie V6 implementation and visual review

## Status

V6 is at the artist-source handoff and neutral quality gate. This pass added the offline workflow, improved the V5 inspection tools and fixed the visible interaction ring. No editable Bixie sculpt or Blender executable was present. The live mascot remains the working V5 character. There is no V6 character export, rig, expression set or approved neutral render.

## V5 audit

| Layer | Findings |
| --- | --- |
| Source | `Frontend/scripts/bixie/build_model.py` constructs the bust offline using NumPy, profile lofts, blended wool surfaces, lathed earcups and swept details. Its inputs are procedural geometry definitions. |
| Asset and topology | The V5 GLB has static indexed meshes and vertex normals, authored as separate material regions. It has continuous face geometry. The asset lacks skin weights, joint hierarchy, exported morph targets, animations and embedded images. There is no editable sculpt or character UV and bake source. |
| Runtime | `bixieAsset.ts` reads the static GLB subset. `bixieRenderer.ts` uses a custom WebGL shader for orthographic projection, plastic highlights, soft studio-style light and fitted expression meshes. Facial accents and fronts are produced at runtime. |
| Animation | The V5 behavior controller coordinates mood, gaze and idle state. The renderer drives blinking, breathing, facial surface transitions and a segmented shoulder/elbow/wrist wave. The wave uses runtime transformations of rigid geometry. |
| Lifecycle | The mascot canvas and GLB load near the viewport. A visibility observer and tab visibility checks suspend drawing. The renderer adapts resolution, handles context loss and disposes resources. A transparent WebP and vector fallback cover startup and failure. |
| Focus | The local `:focus-visible` rule explicitly drew the dashed ring. The revised button tracks pointer activation and shows a short solid marker for keyboard focus. |

The model file format and triangle count did not address the visible quality gap. The approximated profiles yield a wide lower face, uniform rounded wool masses from side and rear, shallow fabric structures and a rigid sleeve during gesture. The browser lighting leaves thinner contacts and broader, less controlled gloss than the reference. The default pose and mouth cavity also read shallower than the reference from the front.

## Changes in this pass

| File | Change |
| --- | --- |
| `Frontend/src/components/Bixie/Bixie.tsx`, `bixie.css` | Scoped keyboard focus treatment and pointer activation suppression |
| `Frontend/src/components/Bixie/BixiePreview.tsx`, `bixieRenderer.ts` | Eight fixed views, zoom, greeting timeline and local reference comparison with overlay |
| [CHARACTER_SPEC.md](CHARACTER_SPEC.md) | Normalized reference proportions and silhouette, surface and deformation guidance |
| [README.md](README.md) | Editable source workflow, artist handoff, studio review, rig contract and promotion process |
| [scripts/blender_pipeline.py](scripts/blender_pipeline.py) | Blender orthographic turnaround and bust review, studio lighting and gated GLB export |
| [scripts/validate_glb.py](scripts/validate_glb.py) | Binary model inspection and production contract checks |

The existing production component structure, public asset names, context interactions, FAQ foreground and responsive placement remain in service. The existing V5 expression controller has 56 selectable states. This pass introduced no authored facial targets or animation clips, and no geometry or material retrofit to the landing asset.

## Visual gate and evidence

The supplied expression sheet was compared visually with the existing V5 neutral, expression and turnaround captures. Both added rear-quarter views were captured from the live studio. The official attachment remains in the request. The studio accepts a local reference file or crop for same-scale review, and can overlay it without transmitting the image. The browser's local file picker failed to attach the test image during this pass, so the file-selection flow lacks browser confirmation.

| Review | Evidence and finding |
| --- | --- |
| Neutral front and three-quarter | [V5 expression and view sheet](../../Frontend/scripts/bixie/verification/v5-contact-sheet.jpg). The sheet reference has a softer tapered chin, a more dimensional muzzle and stronger dominant curl silhouettes. |
| Left, right and rear | The V5 contact sheet shows the side profiles and rear. The rear volume remains split into broad rounded regions, and the sleeves have little garment definition. |
| Rear quarters | [Rear-left](../../Frontend/scripts/bixie/verification/v6-baseline-rear-left.jpg) and [rear-right](../../Frontend/scripts/bixie/verification/v6-baseline-rear-right.jpg) are new V5 browser captures. The band and earcup are legible from behind. Wool still lacks the sculpted rear flow and contact shading of the reference. |
| Emotions | The V5 contact sheet covers happy, laughing, love, crying, amazed, cool, angry, thinking and greeting. The most visible gaps are mouth depth, dimensional eye accessories, brow and cheek coordination, tear attachment and sleeve deformation. No V6 expressions were approved. |
| Landing pointer | [Pointer greeting](../../Frontend/scripts/bixie/verification/v6-landing-pointer.jpg) shows a connected V5 glove and scalloped foreground. The computed outline and marker were absent during pointer activation. |
| Landing keyboard | [Keyboard focus](../../Frontend/scripts/bixie/verification/v6-landing-keyboard.jpg) shows the center focus marker. Tab navigation and Enter greeting were verified. |
| Full body and V6 comparison | Pending a dedicated sculpt. V5 is a bust. Final V6 before/after, all authored directions, expression comparisons and fallback review require artist geometry. |

## Measurements and checks

| Metric | Observed result |
| --- | --- |
| V5 GLB | 1,876,484 bytes binary, 1,234,569 bytes estimated with gzip level 9 |
| V5 geometry | 34 meshes, 101,400 triangles across unique mesh definitions, 10 materials |
| V5 texture and rig data | 0 embedded images, 0 skinned meshes, 0 glTF joints, morph targets and animation clips |
| V5 static fallback | Transparent WebP, 800 × 726 pixels, 42,222 bytes |
| Updated studio animation | 57.8 submitted frames/s in one in-app desktop browser sample, at 560 × 508 canvas pixels. CPU submission cadence only. |
| Responsive landing | Desktop mascot 312 CSS px wide. At 768 and 390 CSS px viewports the mascot was centered, WebGL was ready, the widths were 272 and 208 CSS px, and the FAQ heading was below the mascot. No document-width overflow was observed. |
| Focus | Pointer click activated greeting without a focus outline. Keyboard focus showed the solid marker and Enter activated the greeting. |
| Type check and regression | Targeted TypeScript and ESLint passed. All 13 mascot and landing tests passed. |
| Production bundles | Standalone Vite client and SSR builds passed. The full build command failed during TypeScript on unused React imports in four existing tests for ClubCard, FaqIllustration, the club landing page and LeaderboardShowcase. |
| Asset checks | Python syntax passed. The GLB inspector accepted a synthetic contract fixture, rejected a truncated container and confirmed V5 lacks the production rig, clips and morphs. Blender execution is unverified. |
| Pending performance work | Representative mobile hardware FPS, fallback behavior under simulated WebGL failure, runtime GPU frame time and V6 asset sizes and layout-shift profiling require a further run. |

## Required artist handoff

Supply an editable, professionally authored Bixie model and a Blender installation with Cycles and glTF export. The priorities are the continuous face and muzzle, asymmetrical front and rear wool, drooping ears, dimensional headset, plausible garment and complete lower body. Then verify the neutral shape in eight directions. The sheet supports the head turnaround strongly. An orthographic side and rear full-body reference would help an artist resolve shoe, shorts and tail details.

Facial loops, skinning weights, authored controls, mouth interiors, expression accessories, greeting and running remain artist work. Once the neutral is approved and the rig is tested, export the staged GLB, inspect it in WebGL, generate the transparent fallback and measure the live asset before switching the landing page.
