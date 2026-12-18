# Middle-earth IIIF example

Open [the map](http://localhost:3017/#middle-earth) or [Frodo’s journey](http://localhost:3017/#frodo) after starting the guide with `pnpm storybook --port 3017`.

## The IIIF resources

The [manifest](http://localhost:3017/middle-earth/manifest.json) paints one 22,800 × 15,600 image on a canvas with the same dimensions. The [level 0 service](http://localhost:3017/middle-earth/image/info.json) advertises 1,024-pixel tiles at six scale factors. All 497 tiles and the original full-resolution JPEG are served as static files.

Each film has an ordered Range of canvas fragments and its own embedded AnnotationPage. A highlighting annotation targets an SVG polyline. Commenting annotations attach short English notes to 120 × 120 pixel fragments on that same canvas. The three lines meet at Amon Hen and Osgiliath. The return journey is abbreviated. All positions and paths are approximate.

The [reader](../stories/guide/journey-track.ts) pairs ranges and pages in document order. It associates a note with a vertex when its target rectangle is centred on that vertex. The camera follows straight segments in source pixels, scales travel time by distance and pauses 2.8 seconds at each note. These playback choices are local to the example. Other viewers can interpret the underlying [IIIF Presentation resources](https://iiif.io/api/presentation/3.0/) independently.

## Hosting and regeneration

The Vite plugin serves both JSON documents under the local origin in development. For static deployment, set `ATLAS_PUBLIC_URL` to the public guide URL including any path prefix when running `pnpm build-vite`. The default is `https://atlas-viewer.github.io/atlas`. Host the entire output and allow cross-origin reads of the JSON and images for external viewers. Include the [map credits](../public/middle-earth/credits.html), [upstream notes](../public/middle-earth/UPSTREAM.md) and [licence](../public/middle-earth/LICENSE).

The artwork and landmark positions come from [Jean Tinland’s extended map](https://github.com/Jean-Tinland/middle-earth/tree/10ae96c42d903d0fb7e893d410d2588e8da1b606). The original JPEG is the service's `full/max/0/default.jpg`. The [tile script](../scripts/tile-middle-earth.py) checks its SHA-256 and uses Pillow to create the pyramid. Run `python3 scripts/tile-middle-earth.py` from an environment with Pillow installed. The [fixture test](../stories/guide/journey.test.ts) checks Atlas request paths, chapter continuity and the 18 annotated stops.
