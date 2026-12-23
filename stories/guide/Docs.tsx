import React, { useEffect, useRef } from 'react';
import { examples } from './examples';
import { Listing } from './Source';
import { Icon } from './icons';

const topics = [
  {
    id: 'start',
    title: 'Getting started',
    example: 'image',
    intro:
      'Start with a single image. Atlas fits it to the available space and adds drag, pinch, wheel and keyboard controls.',
    body: (
      <>
        <h3>Install Atlas</h3>
        <pre>npm install @atlas-viewer/atlas</pre>
        <p>
          Use the standalone entry point for plain JavaScript. For JSX, install the reconciler that matches your React
          and React DOM versions, including when upgrading from Atlas v3.
        </p>
        <pre>{`# React 19.2 or later in 19.x
npm install react-reconciler@~0.33.0
# React 18.3.1
npm install react-reconciler@0.29.2
# React 18.2.0
npm install react-reconciler@0.29.0`}</pre>
        <p>
          Use @atlas-viewer/atlas/canvas for 2D scenes. The main entry also registers WebGL, DOM, map and
          comparison components.
        </p>
        <h3>Give the viewer some space</h3>
        <p>
          For JavaScript, add this container to your page and run the example in an ES module. With JSX, mount the
          component inside a parent with a defined height.
        </p>
        <pre>{'<div id="viewer" style="height: 65vh"></div>'}</pre>
        <h3>Load your image</h3>
      </>
    ),
    note: 'When the page unmounts, call viewer.destroy() to release event listeners and rendering resources. AtlasAuto handles cleanup in React.',
  },
  {
    id: 'iiif',
    title: 'IIIF images',
    example: 'iiif',
    intro:
      'A tiled Image API service lets users inspect a large work without downloading the full-resolution image first.',
    body: (
      <>
        <h3>Connect an image service</h3>
        <p>
          Use the image service identifier from the canvas painting annotation. A Presentation manifest describes the
          collection and is a different resource. For remote services, check that the server allows requests from your
          site.
        </p>
        <h3>Follow a path on a canvas</h3>
        <p>
          <a href="#frodo">Frodo’s journey</a> uses one{' '}
          <a href="./middle-earth/manifest.json">Presentation 3 manifest</a>. Each film has an ordered Range of places
          and an AnnotationPage. Its first annotation selects an SVG polyline. Each remaining note targets an{' '}
          <code>xywh</code> rectangle centred on a vertex.
        </p>
        <p>
          The example turns those vertices into camera regions, uses <code>interpolation: 'path'</code> and pauses at the
          annotated stops. The playback timing and the convention that links notes to vertices belong to this example. A
          general IIIF viewer can still display the map and its annotations.
        </p>
      </>
    ),
    note: 'Inspect the browser network panel while zooming. The viewer should request higher-resolution tiles only as they become useful.',
  },
  {
    id: 'camera',
    title: 'Camera and padding',
    example: 'padding',
    intro:
      'The camera maps world coordinates to CSS pixels. For a single unscaled image at the origin, world coordinates correspond to source image pixels.',
    body: (
      <>
        <h3>Navigate a scene</h3>
        <dl>
          <dt>camera.read()</dt>
          <dd>
            Read the viewport, centre and rotation. A zoom of 1 means home. A zoomPercent of 100 means one CSS pixel per
            world unit.
          </dd>
          <dt>camera.fit(region, options)</dt>
          <dd>
            Pass a rectangle, scene object or ID. Use padding for space around the region and duration for the time in
            milliseconds. Await the result to tell completion (true) from interruption (false).
          </dd>
          <dt>camera.home()</dt>
          <dd>Return to the fitted view, keeping the rotation.</dd>
          <dt>camera.setHomePadding(insets)</dt>
          <dd>
            Reserve CSS pixels on individual sides. A zoomed reader keeps their location when a panel changes size.
          </dd>
        </dl>
        <p>
          Camera moves animate by default and respect reduced motion. Pass <code>{'motion={{ fit: 900, zoom: 300 }}'}</code>{' '}
          to AtlasAuto to customise durations. Use <code>{'camera.zoomBy(2, { duration: 0 })'}</code> for one immediate
          move or <code>{'motion={false}'}</code> for the whole viewer.
        </p>
        <h3>Measure a caption</h3>
      </>
    ),
    note: 'HomeInset and viewer.observeInset() automatically refit at home. The image can still move behind the caption when zoomed in.',
  },
  {
    id: 'tours',
    title: 'Camera tours',
    example: 'scroll',
    intro:
      'Connect several regions in a reversible sequence. The special home stop uses the current fitted view, including its padding.',
    body: (
      <>
        <h3>Control progress</h3>
        <p>
          Call tour.seek(fraction) with a value between 0 and 1. The first view is at 0 and the last at 1. For timed
          playback use tour.play({'{ duration: 8000 }'}). Pause with tour.pause() and call play again to resume.
        </p>
        <h3>Follow a line</h3>
        <p>
          Import <code>createPath</code> from <code>@atlas-viewer/atlas/paths</code> and pass an array of world
          coordinates. <code>path.pointAt(0.5)</code> finds the halfway point by distance. Call{' '}
          <code>camera.follow(path, {'{ width: 1200 }'})</code> to create a tour with a fixed framing width in world
          units. Call <code>play()</code> on the returned tour to begin.
        </p>
        <p>
          For captions and pauses, pass chapters with <code>region</code>, <code>id</code>, <code>data</code> and{' '}
          <code>hold</code> to <code>camera.tour</code>. Choose <code>interpolation: 'path'</code> for straight
          segments. Use <code>tour.goTo(id)</code> to jump to a chapter, or <code>next()</code> and{' '}
          <code>previous()</code> to step through the sequence.
        </p>
        <h3>Connect React controls</h3>
        <p>
          <code>useCameraTour(camera, stops, options)</code> returns the tour once the camera mounts. Keep the stops
          array stable across renders. Select just the caption with{' '}
          <code>useTourState(tour, s =&gt; s.chapter.data)</code>. In <a href="#frodo">Frodo’s journey</a>,{' '}
          <code>{'<Path points={points} />'}</code> draws the route and{' '}
          <code>{'<Marker tour={tour}>'}</code> keeps HTML pinned to the moving point. Omit the path to follow an
          invisible route.
        </p>
      </>
    ),
    note: 'Use tour.bindScroll(element) to follow a scroll container. It returns a cleanup function. Subscribe to chapter changes with tour.subscribe() or useTourState(tour).',
  },
  {
    id: 'scene',
    title: 'Multiple images',
    example: 'collection',
    intro: 'Lay out a sequence of images in shared world coordinates.',
    body: (
      <>
        <h3>Place the images</h3>
        <p>
          Supply image URLs to discover their dimensions, or pass descriptors with src, width and height. Set gap and
          align to control spacing, and columns to wrap into a grid.
        </p>
        <p>
          For custom scenes, import World, AtlasContainer and createImage from @atlas-viewer/atlas/scene. To align two
          scans with corresponding landmarks, use compareImages from @atlas-viewer/atlas/comparison.
        </p>
      </>
    ),
    note: 'viewer.addImages() returns the objects in input order. Pass an object directly to camera.fit().',
  },
  {
    id: 'editing',
    title: 'Draw and edit',
    example: 'annotate',
    intro: 'Draw world-space rectangles over an image. Select a region to resize it and click outside to finish.',
    body: (
      <>
        <h3>Manage regions</h3>
        <p>
          Start with items for an editor that owns its data, or pass regions and onChange to keep the list in your
          application. Each region has a stable string id, x, y, width and height.
        </p>
        <p>
          Use editor.draw() to begin, editor.cancel() to leave edit mode or editor.removeSelected() to delete the
          selection.
        </p>
      </>
    ),
    note: 'The JavaScript editor is available separately from @atlas-viewer/atlas/annotations. The viewer releases its handlers when destroyed.',
  },
  {
    id: 'polygons',
    title: 'Polygon editing',
    example: 'polygon',
    intro: 'Edit one outline at a time. Keep other polygons in the scene as ordinary shapes.',
    body: (
      <>
        <h3>Install the optional editor</h3>
        <pre>npm install polygon-editor@^1</pre>
        <p>
          Import createPolygonEditor from @atlas-viewer/atlas/polygon-editor when editing starts. Pass a shape in world
          coordinates or supply a target frame to work in its local pixels. Drag a point to reshape the outline. Press
          Escape during a drag to discard the preview.
        </p>
        <p>Use onChange to store committed geometry. Call editor.destroy() to return to viewing.</p>
        <h3>Build a drawing toolbar</h3>
        <p>
          Call <code>editor.startShape('pen')</code> to replace the current draft. Choose pen, pencil, line, box or
          lineBox for drawing, or triangle, hexagon or circle for stamps. Finish a polygon by clicking its first point.
          Use <code>editor.finishShape()</code> to finish the active drawing or
          <code> editor.resetShape()</code> to restore the original. Starting over resets undo history.
        </p>
        <p>
          Click or drag an edge to insert a vertex. Shift-click an edge to open a closed outline. Click inside to select
          all vertices or outside to clear the selection.
        </p>
        <h3>React and existing editors</h3>
        <p>
          Import PolygonEditor from @atlas-viewer/atlas/polygon-editor/react. Pass initialShape once and use the request
          ID as the React key to start a fresh draft.
        </p>
        <p>
          If your toolbar already owns a helper, use the input hook from the same entry inside Atlas. Keep your SVG
          renderer, history and save callback. Pass a ref to the SVG with <code>tabIndex={'{-1}'}</code>.
        </p>
        <pre>{`usePolygonEditorInput({
  helper,
  element: svgRef,
  enabled: editing,
  background: 'select',
  keyboard: true,
  cursor: false,
})`}</pre>
        <p>
          This lets empty drags select vertices and keeps your renderer’s custom cursor. Disable input while navigating
          to preserve the draft. Use a scene target in place of the SVG ref for clipped frames.
        </p>
      </>
    ),
    note: 'The viewer removes the editor automatically on teardown. Displaying polygons alone needs no extra packages.',
  },
  {
    id: 'annotations',
    title: 'Annotation popups',
    example: 'popup',
    intro: 'Attach ordinary HTML to a world-space region. Atlas tracks the region as the viewer pans and zooms.',
    body: (
      <>
        <h3>Choose an anchor</h3>
        <p>
          Give AnnotationPopup or viewer.popup() the same rectangle as the annotation. For labels that stay on a point,
          use HtmlAnchor or viewer.anchor() instead.
        </p>
      </>
    ),
    note: 'Call popup.update(region) after an edit. Destroying the viewer detaches the popup automatically.',
  },
  {
    id: 'maps',
    title: 'Maps and routes',
    example: 'sailings',
    intro:
      'Project longitude and latitude into the same world coordinates as the tile layer. The map and its camera must share a projection.',
    body: (
      <>
        <h3>Set up the map</h3>
        <p>
          Use createMap from @atlas-viewer/atlas/map to make a standalone viewer, or addMap to add a map to an existing
          viewer. Use @atlas-viewer/atlas/maps for projection and geometry utilities alone. In React, pass cameraRef to
          MapObject to access the geographic camera.
        </p>
        <p>
          Call camera.fit(feature) to frame GeoJSON or camera.focus(point, options) to centre on a longitude and
          latitude. For a georeferenced sheet, use map.addWarpedImage() with IIIF metadata. If you have an Allmaps
          annotation, pass it to useAllmaps() and render the result with AllmapsLayer.
        </p>
        <h3>Follow a GeoJSON LineString</h3>
        <p>
          Pass the geometry to map.camera.route(). The camera travels at a constant projected speed. Set spanMetres for
          the approximate width in view and approach for the duration of the move to the first point.
        </p>
      </>
    ),
    note: 'The camera only needs the coordinates. Omit the line layer for an invisible route and keep the tile attribution visible.',
  },
  {
    id: 'renderers',
    title: 'Rendering engines',
    example: 'renderers',
    intro: 'Switch between 2D Canvas, WebGL and DOM rendering while keeping the camera in place.',
    body: (
      <>
        <h3>Choose an engine</h3>
        <p>
          Import AtlasAuto from the main package for renderer switching. In JavaScript, use createRendererViewer from
          @atlas-viewer/atlas/renderers and call viewer.setRenderer(). Choose auto to try WebGL first.
        </p>
        <h3>Check the active renderer</h3>
        <p>
          Use onRendererChange to follow the active engine. A fallback means WebGL was unavailable or failed. A
          compositionFallback means Canvas is drawing the current scene while WebGL remains available.
        </p>
      </>
    ),
    note: 'For a snapshot of tile requests and cache usage, import getDiagnostics from @atlas-viewer/atlas/diagnostics and pass viewer.runtime.',
  },
  {
    id: 'performance',
    title: 'Rendering and performance',
    example: 'density',
    intro:
      'Start with a demand-driven viewer for still images. Rendering can sleep between camera moves, tile deliveries and scene changes.',
    body: (
      <>
        <h3>Batch large updates</h3>
        <p>
          Use viewer.batch(fn) for scene edits and page.addBoxes(regions, options) for large groups of rectangles. Avoid
          rebuilding the world on every pointer move. Call viewer.invalidate() after changing an external drawing
          buffer.
        </p>
      </>
    ),
    note: 'For remote images, measure request count and decoded image memory as well as frame rate. Large canvases can cost more than the scene itself on high-DPI screens.',
  },
];
export default function Docs({ topic }: { topic?: string }) {
  const entry = topics.find((item) => item.id === topic) || topics[0];
  const story = examples.find((item) => item.id === entry.example)!;
  const next = topics[topics.indexOf(entry) + 1];
  const nav = useRef<HTMLElement>(null);
  useEffect(() => {
    document.title = entry.title + ' · Atlas docs';
    // Topics scroll sideways on small screens. Keep the current one in view without moving the page.
    const active = nav.current?.querySelector<HTMLElement>('[aria-current]');
    if (active) nav.current!.scrollLeft = active.offsetLeft - 20;
  }, [entry]);
  return (
    <main className="docs">
      <nav ref={nav} aria-label="Documentation">
        <h2>Developer docs</h2>
        {topics.map((item) => (
          <a key={item.id} href={'#docs/' + item.id} aria-current={entry === item ? 'page' : undefined}>
            {item.title}
          </a>
        ))}
      </nav>
      <article>
        <h1>{entry.title}</h1>
        <p className="lead">{entry.intro}</p>
        {entry.body}
        <Listing key={story.id} story={story} initial="JavaScript" />
        <p>{entry.note}</p>
        <a href={'#' + story.id}>
          Open {story.title} <Icon name="right" size={15} />
        </a>
        {next && (
          <footer>
            <a href={'#docs/' + next.id}>
              Next · {next.title}
              <Icon name="right" size={15} />
            </a>
          </footer>
        )}
      </article>
    </main>
  );
}
