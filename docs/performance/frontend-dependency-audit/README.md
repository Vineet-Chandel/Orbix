# ORBIX Frontend dependency audit — 6 December 2026

## Executive summary

- 47 direct dependencies: 28 production, 19 development.
- 607 non-root lock entries; 367 production-eligible and 240 dev-flagged lock entries; 583 installed on this Mac; 579 distinct names. 21 package names have multiple versions.
- 468 emitted JS chunks; 38 route closures; 1172 required/optional/peer edges recorded. All route roots resolved. All 468 freshly built JS chunk names matched the existing production dist.
- Current disk usage: Frontend node_modules 543,820 KiB, dist 26,296 KiB, dist-server 9,296 KiB; dedicated frontend SSR node_modules 309,804 KiB (local filesystem, not Docker image bytes).
- No Firebase/Twilio/SheerID package entries. No removal of application dependencies performed in this audit.
- Security advisory query failed DNS: registry.npmjs.org ENOTFOUND. No claim of zero vulnerabilities or latest package versions.

## Methodology and interpretation

Source scan uses TypeScript AST for static imports, exports, literal dynamic imports and require calls, plus CSS @imports. Source counts exclude .test. files but include tool/config/shared sources; peers, configuration and type discovery can be necessary without direct imports. Lockfile graph resolves npm nested paths and records optional and peer edges. Platform packages may be absent locally. Package own allocated bytes sum file blocks, excluding nested node_modules; closure bytes overlap and must not be summed across roots. Package attribution uses bundler module renderedLength before final minification; it is not a compressed transfer figure, and summed contributions need not equal emitted chunk bytes. Chunk and route raw/gzip sizes are exact for the measured build; Brotli is measured for individual emitted JS chunks with Node defaults. Route manifest closures are not browser timing, network waterfalls or field metrics.

## Every direct dependency

| Package | Resolved version | Role | Own disk MiB | Dependency closure MiB | Source files | SSR direct | JS rendered KB |
|---|---|---|---:|---:|---:|---|---:|
| @reduxjs/toolkit | 2.13.0 | State, RTK Query, SSR request state | 6.51 | 11.54 | 16 | Yes | 116.4 |
| @tiptap/extension-highlight | 3.34.0 | Announcement rich-text highlight | 0.07 | 7.86 | 1 | No | 2.3 |
| @tiptap/extension-text-align | 3.34.0 | Announcement paragraph alignment | 0.06 | 7.86 | 1 | No | 1.9 |
| @tiptap/extension-text-style | 3.34.0 | Announcement text style | 0.61 | 8.41 | 1 | No | 7.9 |
| @tiptap/pm | 3.34.0 | Required Tiptap ProseMirror peer; retain | 0.27 | 3.65 | 0 | No | 0.0 |
| @tiptap/react | 3.34.0 | Announcement rich-text editor | 0.68 | 19.63 | 1 | No | 19.4 |
| @tiptap/starter-kit | 3.34.0 | Editor nodes and formatting | 0.09 | 11.60 | 1 | No | 2.9 |
| dompurify | 3.4.17 | Untrusted HTML/SVG sanitization; security-critical | 1.59 | 1.61 | 4 | Yes | 65.3 |
| echarts | 6.1.0 | Modular admin chart runtime | 60.72 | 65.90 | 1 | No | 1136.6 |
| framer-motion | 14.1.0 | Motion, transitions, reduced-motion UX | 6.76 | 20.18 | 69 | Yes | 108.7 |
| html-to-image | 1.11.13 | Card/invitation/pass export | 0.49 | 0.49 | 4 | Yes | 25.5 |
| jsqr | 1.4.0 | Event check-in QR decoding | 0.32 | 0.32 | 1 | No | 233.0 |
| katex | 0.16.47 | Global math CSS/fonts; separate JS copies through transitive dependencies | 4.30 | 4.47 | 1 | No | 913.4 |
| lucide-react | 1.59.0 | Shared icon library | 45.62 | 47.50 | 406 | Yes | 143.5 |
| mermaid | 12.2.0 | Lazy Markdown diagram rendering | 120.54 | 199.00 | 1 | Yes | 2881.9 |
| pdf-lib | 1.17.1 | Pass PDF generation | 22.67 | 25.14 | 1 | No | 436.0 |
| prismjs | 1.30.0 | Syntax highlighting and language grammars | 3.66 | 3.66 | 2 | Yes | 88.4 |
| qrcode | 1.5.4 | Profile card QR generation | 0.23 | 2.39 | 1 | Yes | 49.5 |
| react | 19.3.0 | UI core and SSR | 0.25 | 0.25 | 495 | Yes | 17.2 |
| react-dom | 19.3.0 | DOM/SSR rendering and portals | 7.80 | 8.17 | 64 | Yes | 536.8 |
| react-markdown | 10.1.0 | Markdown renderer | 0.08 | 8.07 | 2 | Yes | 5.3 |
| react-redux | 9.3.0 | Redux React bindings | 0.89 | 3.22 | 4 | Yes | 7.5 |
| react-router-dom | 7.18.4 | Routing and SSR static router | 0.03 | 13.22 | 159 | Yes | 0.0 |
| rehype-katex | 7.0.1 | Math rendering | 0.04 | 7.59 | 1 | Yes | 2.2 |
| rehype-raw | 7.0.0 | HTML parsing in Markdown; preserve sanitization | 0.03 | 3.79 | 1 | Yes | 0.2 |
| remark-emoji | 5.0.2 | Emoji syntax | 0.03 | 1.54 | 1 | Yes | 2.1 |
| remark-gfm | 4.0.1 | Tables, tasks and GitHub Markdown | 0.04 | 5.17 | 2 | Yes | 0.6 |
| remark-math | 6.0.0 | Math parsing | 0.03 | 8.83 | 1 | Yes | 0.6 |
| @eslint/js | 10.0.1 | Lint configuration | 0.03 | 15.73 | 1 | No | 0.0 |
| @types/dompurify | 3.0.5 | Types; candidate for isolated removal trial (package ships types) | 0.02 | 0.04 | 0 | No | 0.0 |
| @types/katex | 0.16.8 | Types; candidate for isolated trial (package ships types) | 0.02 | 0.02 | 0 | No | 0.0 |
| @types/node | 24.19.1 | Build/server Node API typing | 2.65 | 2.88 | 0 | No | 0.0 |
| @types/prismjs | 1.26.6 | Syntax highlighting typing | 0.04 | 0.04 | 0 | No | 0.0 |
| @types/qrcode | 1.5.6 | QR typing | 0.04 | 2.92 | 0 | No | 0.0 |
| @types/react | 19.3.0 | React typing/peer | 0.43 | 1.63 | 0 | No | 0.0 |
| @types/react-dom | 19.3.0 | DOM typing/peer | 0.08 | 1.71 | 0 | No | 0.0 |
| @vitejs/plugin-react | 6.1.2 | React build transform | 0.06 | 36.29 | 1 | No | 0.0 |
| autoprefixer | 10.6.1 | PostCSS vendor prefixes | 0.42 | 6.16 | 0 | No | 0.0 |
| eslint | 10.12.0 | Lint engine | 3.71 | 15.70 | 1 | No | 0.0 |
| eslint-plugin-react-hooks | 7.1.1 | Hooks correctness lint | 3.93 | 45.50 | 1 | No | 0.0 |
| eslint-plugin-react-refresh | 0.5.7 | Refresh boundary lint | 0.04 | 15.74 | 1 | No | 0.0 |
| globals | 17.13.0 | Lint environment globals | 0.26 | 0.26 | 1 | No | 0.0 |
| postcss | 8.5.29 | CSS transformation | 0.34 | 0.64 | 0 | No | 0.0 |
| tailwindcss | 3.4.19 | Utility CSS build | 6.00 | 14.84 | 0 | No | 0.0 |
| typescript | 6.0.3 | Compiler and audit AST | 23.55 | 23.55 | 4 | No | 0.0 |
| typescript-eslint | 8.71.1 | TS lint parser/rules | 0.07 | 46.86 | 1 | No | 0.0 |
| vite | 8.3.3 | Build and dev tooling | 2.36 | 36.22 | 3 | No | 0.0 |

## Largest installed package directories (own files, no nested node_modules)

| Package | Version | Allocated MiB | Scope |
|---|---|---:|---|
| mermaid | 12.2.0 | 120.54 | direct-production |
| echarts | 6.1.0 | 60.72 | direct-production |
| lucide-react | 1.59.0 | 45.62 | direct-production |
| typescript | 6.0.3 | 23.55 | direct-development |
| pdf-lib | 1.17.1 | 22.67 | direct-production |
| es-toolkit | 1.53.1 | 18.00 | transitive-production |
| @rolldown/binding-darwin-x64 | 1.2.12 | 16.84 | transitive-development |
| @mermaid-js/parser | 2.0.1 | 11.32 | transitive-production |
| lightningcss-darwin-x64 | 1.33.0 | 9.52 | transitive-development |
| cytoscape-fcose | 2.2.0 | 8.35 | transitive-production |
| zod | 4.6.5 | 8.04 | transitive-development |
| react-dom | 19.3.0 | 7.80 | direct-production |
| elkjs | 0.9.3 | 7.68 | transitive-production |
| framer-motion | 14.1.0 | 6.76 | direct-production |
| @reduxjs/toolkit | 2.13.0 | 6.51 | direct-production |
| tailwindcss | 3.4.19 | 6.00 | direct-development |
| cytoscape | 3.34.4 | 5.91 | transitive-production |
| zrender | 6.1.0 | 5.05 | transitive-production |
| react-router | 7.18.4 | 4.93 | transitive-production |
| motion-dom | 14.1.0 | 4.82 | transitive-production |

## Largest bundler-attributed third-party packages

| Package | Rendered KB (before final minification) | Chunks |
|---|---:|---:|
| mermaid | 2881.9 | 65 |
| elkjs | 2544.8 | 1 |
| echarts | 1136.6 | 1 |
| @mermaid-js/parser | 1082.6 | 17 |
| katex | 913.4 | 2 |
| cytoscape | 836.0 | 1 |
| react-dom | 536.8 | 1 |
| pdf-lib | 436.0 | 1 |
| emojilib | 370.4 | 1 |
| zrender | 364.5 | 1 |
| jsqr | 233.0 | 1 |
| motion-dom | 221.3 | 5 |
| layout-base | 218.7 | 2 |
| parse5 | 194.6 | 1 |
| chevrotain | 182.3 | 1 |
| @tiptap/core | 181.6 | 1 |
| prosemirror-view | 171.8 | 1 |
| lucide-react | 143.5 | 191 |
| cose-base | 142.4 | 2 |
| @pdf-lib/standard-fonts | 135.0 | 1 |
| @reduxjs/toolkit | 116.4 | 1 |
| framer-motion | 108.7 | 9 |
| pako | 96.5 | 1 |
| react-router | 95.3 | 1 |
| prismjs | 88.4 | 1 |

## Largest actual emitted JavaScript chunks

| Chunk | Raw KB | Gzip KB | Brotli KB |
|---|---:|---:|---:|
| assets/elk-QONTBCTQ-YpS2HywJ.js | 1463.3 | 449.2 | 344.0 |
| assets/ClubMarkdownRenderer-h5i-pT2S.js | 943.2 | 268.3 | 214.1 |
| assets/adminEchartsRuntime-BO_GeQIB.js | 685.6 | 227.2 | 190.1 |
| assets/chunk-NGNAAXSQ-DqoPQk1a.js | 629.1 | 125.8 | 105.3 |
| assets/WorkspaceShell-CiI1CeI9.js | 586.9 | 109.6 | 82.8 |
| assets/index-DX19X7O9.js | 479.5 | 141.3 | 120.3 |
| assets/cytoscape.esm-ZKjJ8woK.js | 435.0 | 136.3 | 115.3 |
| assets/AnnouncementComposer-D_ovx2w6.js | 428.3 | 133.6 | 113.7 |
| assets/passPdfGenerator-7LR2Gnqt.js | 421.1 | 175.4 | 160.7 |
| assets/DocsViewerPage-DORBeMMj.js | 371.2 | 72.3 | 54.9 |
| assets/Landing-Crsf2nMf.js | 350.9 | 72.0 | 52.5 |
| assets/ClubEventDetailPage-COK8XiSb.js | 328.5 | 87.4 | 59.6 |
| assets/ClubEventModal-CDYg5wAr.js | 280.3 | 59.0 | 47.1 |
| assets/CertificateStudioWorkspace-6oQvKqQP.js | 266.9 | 55.8 | 42.9 |
| assets/katex-BXIx1Jgr.js | 258.9 | 76.6 | 63.3 |
| assets/chunk-DSNLSHJZ-DDimzFlx.js | 212.3 | 26.3 | 20.2 |
| assets/usecaseDiagram-WPOLBNNX-DpOje7Mg.js | 187.9 | 48.8 | 42.4 |
| assets/ScopeBackdrops-CphVj29b.js | 176.8 | 68.6 | 58.6 |
| assets/architectureDiagram-ZHVYKT53-CvCUQv6a.js | 148.9 | 40.7 | 34.8 |
| assets/PasswordSecurityView-BQbS_Y7E.js | 143.9 | 28.9 | 24.1 |

Total JS across all chunks: 15430.7 KB raw, 4263.2 KB gzip, 3564.1 KB Brotli (not loaded at once).

## All route-specific manifest closures

| Route | JS raw KB | JS gzip KB | CSS raw KB | CSS gzip KB |
|---|---:|---:|---:|---:|
| entry | 719.4 | 220.0 | 366.1 | 57.0 |
| homepage | 874.4 | 271.4 | 366.1 | 57.0 |
| clubLanding | 871.2 | 270.2 | 366.1 | 57.0 |
| signin | 884.9 | 274.5 | 373.1 | 59.2 |
| signup | 986.1 | 302.9 | 373.1 | 59.2 |
| customers | 774.4 | 236.3 | 366.1 | 57.0 |
| pricing | 776.7 | 236.3 | 366.1 | 57.0 |
| platform | 771.1 | 235.3 | 366.1 | 57.0 |
| blog | 783.0 | 239.7 | 366.1 | 57.0 |
| docsHub | 804.3 | 246.6 | 366.1 | 57.0 |
| about | 2654.5 | 822.1 | 366.1 | 57.0 |
| publicProfile | 1457.0 | 454.2 | 366.2 | 57.1 |
| publicClub | 1153.6 | 363.8 | 366.1 | 57.0 |
| publicCreator | 1790.0 | 537.8 | 366.1 | 57.0 |
| publicCertificate | 750.0 | 228.8 | 366.1 | 57.0 |
| events | 947.1 | 318.1 | 366.1 | 57.0 |
| publicEvent | 722.7 | 221.4 | 366.1 | 57.0 |
| docs | 1399.3 | 424.6 | 366.1 | 57.0 |
| personalDashboard | 844.3 | 263.3 | 371.9 | 58.3 |
| developmentDashboard | 1218.5 | 393.0 | 372.1 | 58.4 |
| connectedPlatforms | 1446.5 | 459.8 | 371.9 | 58.3 |
| clubDashboard | 1079.8 | 344.3 | 371.9 | 58.3 |
| clubAnalytics | 1158.1 | 365.1 | 371.9 | 58.3 |
| clubTeam | 1175.2 | 366.7 | 371.9 | 58.3 |
| clubAnnouncements | 1122.7 | 360.3 | 374.8 | 59.2 |
| personalExplore | 1938.0 | 586.6 | 373.5 | 58.7 |
| personalSettings | 1152.2 | 336.7 | 371.9 | 58.3 |
| personalActivity | 1458.8 | 492.1 | 371.9 | 58.3 |
| clubEventDetail | 3490.5 | 1056.0 | 372.9 | 58.6 |
| certificates | 1995.6 | 637.9 | 372.9 | 58.6 |
| creatorDashboard | 1993.3 | 601.5 | 371.9 | 58.3 |
| marketplace | 1015.9 | 320.1 | 366.1 | 57.0 |
| adminSignin | 752.8 | 234.4 | 372.9 | 59.1 |
| adminAnalytics | 811.9 | 256.4 | 373.8 | 59.6 |
| adminDashboard | 809.0 | 254.1 | 373.8 | 59.6 |
| adminManagement | 813.0 | 254.9 | 381.2 | 61.8 |
| adminFinance | 865.5 | 272.0 | 385.6 | 62.7 |
| adminCharts | 1497.6 | 483.6 | 373.8 | 59.6 |

## License and supply-chain inventory

| License declared in lock | Entries |
|---|---:|
| MIT | 486 |
| ISC | 57 |
| Apache-2.0 | 25 |
| MPL-2.0 | 12 |
| BSD-3-Clause | 9 |
| BSD-2-Clause | 7 |
| 0BSD | 4 |
| CC-BY-4.0 | 1 |
| (MPL-2.0 OR Apache-2.0) | 1 |
| EPL-2.0 | 1 |
| Unspecified | 1 |
| BlueOak-1.0.0 | 1 |
| (MIT AND Zlib) | 1 |
| Unlicense | 1 |

The khroma 2.1.0 lock entry has no license field, but the installed package license file explicitly states MIT; retain notices before distribution. DOMPurify offers MPL-2.0 or Apache-2.0; ELK is EPL-2.0; Lightning CSS packages are MPL-2.0; caniuse-lite CC-BY-4.0. License labels alone are not a compliance determination. All 607 lock entries record integrity hashes (metadata presence, not independent tarball verification). The only recorded install-script flag in this Frontend lock is optional fsevents; native platform-specific Rolldown/Lightning CSS bindings are recorded in the full inventory. Do not confuse absence of advisory results with safety.

## Multiple resolved versions

| Package | Versions |
|---|---|
| @types/unist | 2.0.11, 3.0.3 |
| commander | 15.0.0, 4.1.1, 7.2.0, 8.3.0 |
| cose-base | 1.0.3, 2.2.0 |
| d3-array | 2.12.1, 3.2.4 |
| d3-path | 1.0.9, 3.1.0 |
| d3-shape | 1.3.7, 3.2.0 |
| escape-string-regexp | 4.0.0, 5.0.0 |
| eslint-visitor-keys | 3.4.3, 5.0.1 |
| find-up | 4.1.0, 5.0.0 |
| glob-parent | 5.1.2, 6.0.2 |
| hookified | 1.15.1, 2.2.0 |
| ignore | 5.3.2, 7.0.12 |
| internmap | 1.0.1, 2.0.3 |
| katex | 0.16.47, 0.18.10 |
| layout-base | 1.0.2, 2.0.1 |
| locate-path | 5.0.0, 6.0.0 |
| p-limit | 2.3.0, 3.1.0 |
| p-locate | 4.1.0, 5.0.0 |
| picomatch | 2.3.2, 4.0.7 |
| semver | 6.3.1, 7.8.5 |
| tslib | 1.14.1, 2.3.0, 2.8.1 |

## Ranked optimization decisions

1. **Mermaid SSR isolation (highest image opportunity):** 120.54 MiB own files; graph closure about 199 MiB, overlaps other roots. Existing diagram rendering runs in a client-side effect, but the emitted SSR chunk references Mermaid. Investigate a separate browser-only import boundary and demonstrate that diagrams, SSR fallback, and sanitization remain correct; only then remove from Web SSR manifest. Do not remove from browser build unless diagram functionality intentionally changes.
2. **KaTeX CSS and versions:** global CSS import in index.css plus 0.16.47 and 0.18.10 in lock. Move CSS/font loading into math-bearing feature routes only after visual tests. Align versions only if Mermaid and rehype constraints permit; do not blindly force overrides.
3. **ECharts:** 60.72 MiB own installed files, but already modular and excluded from SSR runtime; 685.6 KB raw admin chart chunk. Keep chart functionality; further narrow registered series/components with chart regression tests.
4. **Lucide:** 45.62 MiB own files; 406 source files use it, tree shaking means much less browser transfer. No replacement justified from disk size alone.
5. **PDF-Lib, jsQR, TipTap:** feature dependencies with existing lazy boundaries. Preserve certificates/passes/check-in/editor. Optimize route entry granularity, not blindly uninstall.
6. **Optional type-only cleanup:** test removing @types/dompurify and @types/katex in isolated clean builds because packages ship declarations. No runtime savings expected. Tiptap PM is required peer despite no app imports. Do not remove by grep count.
7. **Large routes:** club event detail, About/Guide, certificates, creator dashboard and Explore are priority for route-level decomposition. Current numbers are static closures, not actual user network payloads.
8. **Security gates:** run npm audit --json and npm audit --omit=dev --json with network access, inspect actual advisories and dependency paths, run Trivy against Linux images, verify lock integrity, license notices and native platform support. Do not auto-force upgrades.

## Complete machine-readable evidence

- all-packages.csv / all-packages.json: all 607 package paths, versions, scope, licenses, install flags, platform constraints, sizes and dependency relationships.
- direct-packages.csv / direct-packages.json: all 47 direct packages and source/SSR usage, closure and bundle fields.
- dependency-edges.json: all dependency relationships including unresolved optional/peer edges.
- source-imports.json: exact source paths and import specifiers.
- client-chunks.json: all JS chunks, sizes, static/dynamic edges and rendered module attribution.
- client-package-attribution.json: aggregate rendered bytes by package.
- route-bundle-graph.json: all measured route closures and Vite graph.
- route-package-attribution.csv: per-route rendered package contributions, including transitive dependencies (not transfer bytes).

Reproduce from repository root: `VITE_API_BASE_URL=/api SITE_URL=https://theorbix.world SEO_INDEXING_ENABLED=true node Frontend/scripts/audit-dependencies.mjs`. First refresh production client and SSR outputs using npm run build --prefix Frontend. Script uses a fresh in-memory client build and existing dist manifest/SSR artifacts; --reuse-bundle is for the same unchanged audited build only.

No app functionality, production credentials, npm manifests, lockfiles, EC2, Git refs or deployed services were changed by this reporting step.
