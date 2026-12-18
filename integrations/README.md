# Atlas 4.0.0-canary.0 consumer pilots

These patches target the product revisions below. The user checkouts and dependency pins are unchanged. The tests used isolated copies with a local tarball. The package has not been published.

Start with [the integration guide](../docs/v4-integration.md) for the public APIs. [The product review](../docs/atlas-product-review.md) records the original design questions.

| Pilot | Base | What changed | Evidence |
| --- | --- | --- | --- |
| [Theseus](theseus.patch) | theseus-workspace `948388a0`, Vault 4.1.0 | A search hit uses the mounted page and its local coordinates. New navigation and reader input cancel work. Scroll paging uses the pending destination. | 48 tests in seven suites, including live Vault ref registration. Production viewer switch captures below. |
| [Manifest Editor](manifest-editor.patch) | iiif-manifest-editor `34c06c44`, Vault 4.1.0 | The exhibition crop dialog uses an image and controlled draft. It drops the synthetic manifest, temporary Vault and nested CanvasPanel. | 38 crop tests, targeted typecheck and Chromium with real Vault history. |
| [React IIIF Vault](react-iiif-vault.patch) | main `dbb49f2` | The JSX renderer uses the Atlas level planner and retains its own candidate layers, opacity policy and level-2 capability check. | Targeted TypeScript and two static-render tests covering tiled, sizes-only, inferred and plain-image requests. |

The crop change removes 212 lines net including tests. Vault removes 66 lines of production code. Theseus adds 170 lines of production code. It removes manual coordinate arithmetic but still has to coordinate the sequence, ref registration, cancellation and delayed layout. A smaller shared navigation adapter needs a second real caller before it earns a place in Atlas.

## Reproduce

Run `pnpm build` and `npm pack --ignore-scripts --pack-destination /tmp` in Atlas. Pass the absolute path of that tarball to `node scripts/check-packed.mjs`. In an isolated copy of each product at the listed revision, apply its patch from the product root with `git apply /absolute/path/to/the.patch`. Resolve all Atlas imports including peer consumers to the same tarball. A second copy breaks shared React contexts. No workspace-specific file dependency belongs in a published package.

* In Theseus, run the viewer's Vitest suites for `viewer-module`, `core/workspace/runtime`, `AtlasViewer.lifecycle`, `reader-canvas-registration`, `modules/atlas-viewer/store`, `scroll-reading` and `use-scroll-reading`. The package-wide compiler still reports pre-existing errors outside the changed files.
* In Manifest Editor, run the exhibition preset's `image-crop.test.ts`. From the editor root run `node /absolute/path/to/atlas/integrations/crop/check.cjs` with esbuild and Playwright resolvable by Node. Set `CHROMIUM_PATH` for an existing Chromium executable. The [fixture](crop/fixture.tsx) stubs shell components and intercepts image requests. It mounts the real crop component, a second Atlas viewer and Vault history. It waits for the parent image to be ready before setting the baseline camera. Sampling immediately after creation races the initial Home fit.
* In Vault, run `vitest run __tests__/atlas-image-levels.test.tsx`. These checks do not exercise authenticated network requests or timed playback.

## What the browser showed

The crop began at source rectangle `100,200,300,150`. Dragging the south-east handle to the edge produced `100,0,900,350` at 90° and `0,200,400,600` at 270°. Cancel and reopen preserved the original. Confirm and reopen preserved the new region. Each save added one history entry and undo restored the original. The parent camera and selected annotation stayed unchanged.

Theseus's `performance/atlas` fixture ran in headless Chromium at 1300 × 830. The documented Vite entry is absent in this revision. Both builds used a temporary HTML root loading `src/index.tsx` and the three styles from `DocumentHead.astro`. Local route interception served each build and the same two quadrant images. The baseline used the product's pinned preview `f6f2c8a`. The candidate used the Theseus patch and this canary. Five warmed switches per build each sampled 24 frames. Both had zero blank frames, partial frames or canvas remounts.

For a separate timing check, take every fifth pixel among those whose summed RGB change exceeds 80. Find the first frame where 95% of that sample is within 24 per channel of the settled next page. Baseline times were 37, 30, 38, 24 and 39 ms. Candidate times were 26, 32, 39, 38 and 38 ms. The ranges overlap. These short local captures measure warmed switches only and show no clear performance gain.

## Before stable

Exercise actual host builds together with a pinned Vault revision, authenticated denial and retry, persistent media during a renderer swap, and round-trip open lines and curves through the editor's selector codec. Test the full editor composition tool with two panes. The hook-level isolation tests do not remove that tool's window listeners. Measure dense transcription marks separately. The current fixes preserve fractional strokes, but the product still uses its portal renderer.
