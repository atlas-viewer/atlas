# Atlas bundle measurements

These are browser bundles for one named import at a time. Each number is in **KiB after gzip**. The first column uses the 3.4.0 checkout at `4ae2092`. The second uses the uncommitted refresh build immediately before this API pass. The last uses the refreshed package with the new entry points.

| Import | 3.4.0 | Before this pass | API pass |
| --- | ---: | ---: | ---: |
| `/standalone` · atlas | 52.0 | 61.3 | 67.2 |
| `/canvas` · AtlasAuto | 74.3 | 80.6 | 86.9 |
| Root · AtlasAuto | 74.3 | 80.6 | 116.2 |
| Root · AtlasAuto and presets | 101.3 | 112.8 | 116.2 |
| `/standalone` · World | 35.5 | 33.5 | 10.3 |
| `/core` · createViewer | — | 66.5 | 72.4 |
| `/iiif` · loadIIIFImageResource | — | 12.9 | 13.2 |
| `/maps` · createMapProjection | — | 0.9 | 0.9 |

## Consumer pilot build

The table above is the earlier API pass. For 4.0.0-canary.0 the same script measured 67.6 KiB for standalone Atlas, 87.3 KiB for Canvas AtlasAuto, 116.7 KiB for root AtlasAuto, 72.9 KiB for createViewer, 13.3 KiB for the IIIF loader and 10.3 KiB for World. The optional polygon editor measured 24.1 KiB for createPolygonEditor and 28.9 KiB for the React component. The [consumer pilots](../integrations/README.md) cover behaviour and timings.

## What changed

- A standalone viewer costs another 5.9 KiB over the previous branch build. Methods attached directly to a viewer, including camera, image layout and overlay helpers, stay in that bundle. For a Canvas React application, the increase is 6.3 KiB.
- Previously the bundler could discard the root's preset registrations in shared chunks. Root AtlasAuto alone then measured the same as Canvas. The root now explicitly installs its renderers and extended elements. Including the presets in both builds gives a closer comparison, up 3.5 KiB over the branch. Importing from `/canvas` saves 29.3 KiB when those features are unnecessary.
- Importing World now costs 10.3 KiB from either `/scene` or `/standalone`. Separating scene construction from the viewer lets the bundler drop much more of the runtime.
- Optional React-free imports include `/annotations` createAnnotationEditor at 2.7 KiB and `/diagnostics` getDiagnostics at 0.6 KiB. Complete viewer factories include `/comparison` compareImages at 77.7 KiB, `/map` createMap at 80.8 KiB, and `/renderers` createRendererViewer at 82.2 KiB. These totals overlap. Adding them would count the same viewer code several times.

## Reproduce

Run `pnpm build` and `pnpm benchmark:bundle`. To compare several built checkouts, use `node scripts/bundle-size.mjs ../old/dist dist`. Keep each dist directory next to its package.json so the bundler sees the package's sideEffects metadata.

The script bundles ESM with esbuild 0.25.11, browser platform, ES2020, minification, no legal comments and gzip level 9. React, React DOM, react-reconciler, scheduler and @iiif/helpers are external. Output includes all bundled code in one file per case. This measures consumer JavaScript, excluding images, declarations, framework peers and guide assets. The guide compiles its self-contained examples into separate lazy chunks. Their download size includes dependencies such as React.
