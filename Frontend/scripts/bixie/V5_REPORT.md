# Bixie V5 — implementation and visual quality gate

## Visual source of truth
The supplied expression sheet is the authority, not the browser-generated V4. Approximate proportions were estimated by visual comparison of the large three-quarter bust and the front turnaround; perspective, crop, and wool overlap mean these are targets, not pixel-precise model measurements. Normalize overall headphone-to-headphone width to 1.0:

| Feature | Reference-derived target range / identity |
|---|---|
| Head incl. wool, excluding ears | 0.82–0.92 height per head-width unit |
| Visible face | ~0.55–0.64 width; ~0.45–0.53 height, soft tapered chin |
| Wool fringe | ~0.66–0.76 width, asymmetric dominant upper-right tuft, layered front-left and right curls |
| Neutral eye | ~0.06–0.08 width, ~0.15–0.19 height; elongated dark oval, no sclera |
| Eye spacing | ~0.21–0.26 between centers |
| Nose/mouth | Centered, tiny dark nose and adjoining W-shaped lamb mouth; below eye line |
| Ear cups | ~0.16–0.22 diameter, distinct glossy cap and surround over matte charcoal pads |
| Ears | Short cream lobes below cups, droop outward; rounded tapered tips |
| Shoulders | ~0.61–0.72 width; white sleeves and red body, white shirt, black gloves |
| Palette | Ivory/cream wool and face, scarlet lacquer and jacket, charcoal padding and hands |

## V4 audit and root causes
- Real GLB v2 asset exported from authored Python/numpy lofts and implicit surfaces, not a professionally sculpted source mesh. WebGL renderer uses a narrow internal GLB parser, named mesh batches, no skeletal GLTF animations, UVs, textures, baked AO, or HDRI. Facial expressions use compatible runtime contour topology projected onto the exported face profile. WebGL context and renderer/asset imports are lazy; offscreen/hidden-tab render suspension and adaptive resolution were already present.
- **Earcup topology bug:** 64 generated vertices/ring but 48-ring triangulation. This created broken surface edges, distorted concentric details, and irregular pads.
- V4 face loft had near-superelliptic cross sections and narrow eyes; merged wool was less distinct. Ears were horizontal, rear wool exposed a large bald surface.
- Greeting was a detached white sphere; heavy crying used the open happy-mouth shape.
- Materials had dielectric roughness values, but fill was relatively flat and specular response not refined.

## V5 implemented
- `build_model.py`: organic rounded face loft, more prominent asymmetrical welded wool, fuller rear cap, drooping ears, corrected 48-sector earcup topology and integrated stepped cap/outer ring, thinner solid headband, rear jacket closure, connected sleeves, ribbed cuffs and one-piece thumb/mitten glove meshes. 34 mesh parts, 51,572 vertices. The V4 GLB and generator are retained under `baseline/` outside the production public directory.
- `bixieAsset.ts`: V5 asset URL, preserve independent arm and surface material batches. No additional framework or runtime dependency.
- `bixieRenderer.ts`: analytic studio lighting, restrained lacquer softbox reflection, contact shading near fringe/padding/collar, small default yaw (~9°) for placement, expression-coordinated head tilt/bob, connected shoulder/elbow/wrist transforms, adjustable studio-only render modes. No neon outline or postprocessed glow. This is approximate analytic lighting, not an HDR environment map or baked occlusion.
- `bixieMotion.ts`: deterministic irregular 3–7 s blink cadence, smooth 2.34s greeting raise/wave/return, normalized support for replay. Runtime arm deformation uses weighted joint rotations rather than a GLTF skeleton. No full-body asset exists.
- `bixieRig.ts`, `bixieExpressions.ts`: neutral oval height .158 → .195 (23.4%); corrected face projection, distress eye/mouth, tears-of-joy separate from crying, enhanced continuous tear stream and highlights, slightly larger open laugh and tongue. 56 supported expression definitions. Themed props still use lightweight authored runtime meshes and are allocated on demand; not all are individually art-approved.
- `BixieCanvas.tsx`, `Bixie.tsx`, `bixie.css`: preserve lazy asset, DPR/visibility behavior, static transparent WebP from an actual GLB render as WebGL failure/loading fallback (SVG remains last resort). No altered landing dimensions, layout, navigation, cards, or FAQ.
- `BixiePreview.tsx`, `bixie-preview.html`: development-only front, two three-quarter, two profile, rear, manual yaw, full authored bust, material, normals, wireframe, pause/replay and transparent PNG capture. One WebGL context.

## Asset workflow
From repo root: `python3 Frontend/scripts/bixie/build_model.py` (numpy needed offline only). This writes `Frontend/public/assets/bixie/bixie-v5.glb` and generated surface-profile TypeScript. For a fallback render use the dev-only studio at `/bixie-preview.html`, select neutral and desired camera, choose Render transparent PNG, then Save transparent PNG. Convert PNG to WebP with lossless alpha at appropriate quality and save as `bixie-v5-fallback.webp`.

Production GLB: **1,876,484 bytes**, gzip estimate **1,234,569 bytes** (offline gzip test, not a measured server transfer). 800×726 WebP fallback **42,222 bytes**. Combined production character files ~1.92 MB uncompressed; optional themed geometry generated in browser, no extra asset downloads. This size is not a GPU memory estimate.

## Actual validation
- `verification/v5-contact-sheet.jpg` is assembled from genuine browser screenshots: neutral, happy, laughing, love, crying, amazed, cool, angry, thinking, greeting, heavy crying, both three-quarter views, both side profiles and rear. `verification/v5-landing-tablet.jpg` is a genuine landing-page screenshot. Original V4 and reference pictures were supplied in the conversation and visually compared, not available as local image files: no fabricated before/reference screenshot or similarity score.
- Neutral V5 profile has enlarged recognizable black eyes, lamb nose/W mouth, visibly layered curved cups, distinct clumps, drooping ears and a cleaner rear cap. Heavy crying has a distress mouth, not a smile. Greeting has an attached sleeve and black glove. Compared with the reference it still has flatter illumination, less organic individual curl definition, simplified mouth interior and mitten-like hands, simplified garment folds, and no complete lower body or authored animation clips.
- Browser studio: 59.8–59.9 **submitted** frames/s at 800×726; at requested 390px narrow viewport, 59.9 at 347×315. These are requestAnimationFrame CPU submission cadence in the available desktop browser, not GPU-presented FPS or a physical mobile-device benchmark.
- Landing DOM reported GLB ready at 208px (narrow), 272px (tablet), and 312px (wide) mascot CSS widths; existing scalloped seam visually verified at tablet width. Explicit desktop/mobile viewport override returned white screenshot capture despite ready DOM; final visual captures at these two override widths are not asserted. No formal CLS/GPU-memory instrumentation was run.

## Quality gate
This is the best validated interactive improvement available in the current workspace, not final professional reference parity. No Blender executable, source sculpt/rig, or professionally authored Bixie asset was available. The mesh generator is a reproducible authored-surface workflow, not hand sculpting/retopology. A production artist should use the supplied sheet to author a Blender sculpt with clean topology, optimized UVs, true materials/clearcoat and contact shadows, a rigged glove/arm/ear hierarchy, facial blendshapes, and animation clips. Export a compressed GLB; the current narrow GLB parser will need a standards-compliant loader or explicit conversion to its contract for skeletons, textures, morph targets, and animation channels. Do not keep indefinitely stacking cosmetic procedural approximations to claim reference accuracy. Keep this V5 functioning as an interim interactive character until the authored asset is supplied and art-approved.
