# Bixie authored character pipeline

The landing page still serves V5. This directory defines where to make, review, export and validate a dedicated replacement asset. The source, neutral approval, rig test, browser proof and fallback render are pending.

## Workspace

| Path | Role |
| --- | --- |
| [CHARACTER_SPEC.md](CHARACTER_SPEC.md) | Proportions, silhouette and surface brief |
| [scripts/blender_pipeline.py](scripts/blender_pipeline.py) | Deterministic Blender neutral staging and export |
| [scripts/validate_glb.py](scripts/validate_glb.py) | Structural handoff checks and binary size audit |
| [V6_REPORT.md](V6_REPORT.md) | Audit, verification and remaining work |
| `assets/bixie/source/bixie.blend` | Intended editable artist handoff |
| `assets/bixie/renders/` | Local neutral and expression comparisons |
| `assets/bixie/exports/bixie.production.glb` | Intended staging export |
| `Frontend/public/assets/bixie/` | Existing runtime assets, future destination for the approved GLB and transparent fallback |

Keep editable sources, proprietary references, review renders and high-resolution textures outside frontend public assets.

## Authoring and review

1. Install Blender from its official distribution if it is unavailable and locate the executable. On macOS that is normally `/Applications/Blender.app/Contents/MacOS/Blender`. Set `BLENDER_BIN` to the executable on the specific workstation.
2. Author the editable character against the original sheet. Save a review scene with only intended character meshes visible to render. Use Z up, front facing −Y, centered over the soles, with material preview and a neutral pose at frame 1. A named empty `Bixie_BustFocus` can mark the upper-body framing center. Its optional numeric `ortho_scale` property controls the square crop.
3. Review the neutral renders from all eight directions and use the bust crops for matching front and three-quarter reference views. The studio script sets an orthographic camera, transparent background, broad area lights, neutral world fill and Cycles contact shading. Inspect the V5 baseline alongside the supplied sheet before comparing the new character. Advance to rigging and expressions once the sculpt passes the neutral inspection.

From the repository root, run the review on the authored source:

```sh
BLENDER_BIN=/Applications/Blender.app/Contents/MacOS/Blender
"$BLENDER_BIN" --background --disable-autoexec assets/bixie/source/bixie.blend \
  --python-exit-code 1 --python assets/bixie/scripts/blender_pipeline.py -- \
  review assets/bixie/renders
```

## Rig and export handoff

Use a skinned root, pelvis, spine, chest, neck and head. Give each ear independent control and give each arm a shoulder, elbow and wrist chain. Bind cuffs and gloves to the connected arm, and add independent eye/gaze controls and a tail control where the mesh supports them. Pose the shoulder and cuff at greeting extremes to verify deformation and earcup clearance.

Export position morphs named `eyeBlinkLeft`, `eyeBlinkRight`, `mouthSmile`, `mouthOpen` and `mouthFrown` as the minimum control set. Extend the rig with coordinated eye smile, brow, squint, round mouth and blush controls as the authored poses require. Export skeletal actions named `Idle` and `Greeting`. A later `Run` clip can use the complete leg and tail rig. Keep optional themed props separate from the initial payload.

After manual neutral approval and rig/pose checks, export to staging and validate:

```sh
"$BLENDER_BIN" --background --disable-autoexec assets/bixie/source/bixie.blend \
  --python-exit-code 1 --python assets/bixie/scripts/blender_pipeline.py -- \
  export assets/bixie/exports/bixie.production.glb --neutral-approved
python3 assets/bixie/scripts/validate_glb.py assets/bixie/exports/bixie.production.glb
```

The validator checks the binary container, internal buffer views, embedded images, drawable geometry, skinning attributes, named position morphs and joint-targeted clips. It reports unique-mesh triangles and estimates gzip size. Use an independent glTF viewer or conformance validator to review the final file, then compare the live Orbix render with the studio render. Human review remains the approval step for likeness, pose quality, colour and weighting.

## Frontend integration after approval

Keep the existing landing wrapper, state controller and visibility lifecycle. The V5 loader reads an intentionally narrow static GLB subset. Integrate the approved rigged export with a glTF runtime that supports its skinning, animation and material features. Test it through the existing preview and landing wrapper before promoting the asset. Generate the fallback as a transparent neutral studio render from the approved character and match the production framing. Reserve V5 for comparison and rollback through validation.
