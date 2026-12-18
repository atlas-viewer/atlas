import assert from 'node:assert/strict';
import { performance } from 'node:perf_hooks';
import { resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { parseArgs } from 'node:util';

// Build Atlas first. An optional --module path can point to another build.
const { values } = parseArgs({
  options: {
    module: { type: 'string' },
    runs: { type: 'string', default: '12' },
    warmup: { type: 'string', default: '3' },
  },
});

function readCount(value, minimum, flag) {
  const count = Number(value);
  assert(Number.isSafeInteger(count) && count >= minimum, `--${flag} must be an integer >= ${minimum}`);
  return count;
}

const runs = readCount(values.runs, 1, 'runs');
const warmup = readCount(values.warmup, 0, 'warmup');
const moduleUrl = values.module
  ? pathToFileURL(resolve(values.module))
  : new URL('../dist/standalone.js', import.meta.url);
const { Box, World, WorldObject } = await import(moduleUrl.href);

const GRID_SIZE = 100;
const CELL_SIZE = 10;
const ITEM_SIZE = 5;
const ITEM_COUNT = GRID_SIZE ** 2;
const SCENE_SIZE = GRID_SIZE * CELL_SIZE;
const LIVE_COUNT = 100;
const REPLACEMENT_COUNT = 50_000;
const sceneBounds = new Float64Array([1, 0, 0, SCENE_SIZE, SCENE_SIZE]);

function makeWorldObject(id, x, y) {
  return new WorldObject({ id, width: ITEM_SIZE, height: ITEM_SIZE, layers: [] }, { x, y });
}

function makeTopLevelObjects() {
  return Array.from({ length: ITEM_COUNT }, (_, index) =>
    makeWorldObject(`object-${index}`, (index % GRID_SIZE) * CELL_SIZE, Math.floor(index / GRID_SIZE) * CELL_SIZE)
  );
}

function makeAnnotations() {
  return Array.from({ length: ITEM_COUNT }, (_, index) => {
    const annotation = new Box();
    annotation.applyProps({
      id: `annotation-${index}`,
      target: {
        x: (index % GRID_SIZE) * CELL_SIZE,
        y: Math.floor(index / GRID_SIZE) * CELL_SIZE,
        width: ITEM_SIZE,
        height: ITEM_SIZE,
      },
      style: { backgroundColor: '#fff' },
    });
    return annotation;
  });
}

function makeAnnotationPage() {
  return WorldObject.createWithProps({ id: 'page', width: SCENE_SIZE, height: SCENE_SIZE });
}

function makeQueries(side, count) {
  return Array.from({ length: count }, (_, index) => {
    const room = GRID_SIZE - side + 1;
    const x = (index * 37) % room;
    const y = (index * 53) % room;
    return {
      first: y * GRID_SIZE + x,
      last: (y + side - 1) * GRID_SIZE + x + side - 1,
      area: new Float64Array([
        1,
        x * CELL_SIZE + 1,
        y * CELL_SIZE + 1,
        (x + side - 1) * CELL_SIZE + 4,
        (y + side - 1) * CELL_SIZE + 4,
      ]),
    };
  });
}

function summarize(samples) {
  const ordered = [...samples].sort((a, b) => a - b);
  const middle = Math.floor(ordered.length / 2);
  const median = ordered.length % 2 ? ordered[middle] : (ordered[middle - 1] + ordered[middle]) / 2;
  const p95 = ordered[Math.ceil(ordered.length * 0.95) - 1];
  return { median, p95, samples };
}

function measure(name, setup, execute, verify) {
  const samples = [];
  let outcome;
  for (let iteration = -warmup; iteration < runs; iteration++) {
    const fixture = setup();
    const start = performance.now();
    const result = execute(fixture);
    const duration = performance.now() - start;
    outcome = verify(fixture, result);
    if (iteration >= 0) samples.push(duration);
  }
  return { name, unit: 'ms', ...summarize(samples), ...outcome };
}

const append = measure(
  'top-level-append',
  () => ({ world: new World(), objects: makeTopLevelObjects() }),
  ({ world, objects }) => {
    for (const object of objects) world.appendChild(object);
  },
  ({ world, objects }) => {
    const visible = world.getObjectsAt(sceneBounds);
    assert.equal(world.renderOrder.length, ITEM_COUNT);
    assert.equal(visible.length, ITEM_COUNT);
    assert.equal(visible[0][0], objects[0]);
    assert.equal(visible.at(-1)[0], objects.at(-1));
    world.recalculateWorldSize();
    assert.equal(world.width, SCENE_SIZE - CELL_SIZE + ITEM_SIZE);
    assert.equal(world.height, SCENE_SIZE - CELL_SIZE + ITEM_SIZE);
    return { appends: ITEM_COUNT, storageSlots: world.points.length / 5 };
  }
);

const churn = measure(
  'top-level-replacement-churn',
  () => {
    const world = new World(0, 0, LIVE_COUNT);
    const live = Array.from({ length: LIVE_COUNT }, (_, slot) => makeWorldObject(`live-${slot}`, slot * CELL_SIZE, 0));
    for (const object of live) world.appendChild(object);
    return { world, live };
  },
  ({ world, live }) => {
    for (let index = 0; index < REPLACEMENT_COUNT; index++) {
      const slot = index % LIVE_COUNT;
      const replacement = makeWorldObject(`replacement-${index}`, slot * CELL_SIZE, 0);
      world.removeChild(live[slot]);
      world.appendChild(replacement);
      live[slot] = replacement;
    }
  },
  ({ world, live }) => {
    assert.equal(world.renderOrder.length, LIVE_COUNT);
    assert.deepEqual(
      world.getObjectsAt(sceneBounds).map(([object]) => object.id),
      live.map((object) => object.id)
    );
    world.recalculateWorldSize();
    assert.equal(world.width, (LIVE_COUNT - 1) * CELL_SIZE + ITEM_SIZE);
    assert.equal(world.height, ITEM_SIZE);
    return { replacements: REPLACEMENT_COUNT, liveObjects: LIVE_COUNT, storageSlots: world.points.length / 5 };
  }
);

const annotations = measure(
  'annotation-bulk-insert',
  () => ({ page: makeAnnotationPage(), boxes: makeAnnotations() }),
  ({ page, boxes }) => page.addLayers(boxes),
  ({ page, boxes }) => {
    assert.equal(page.layers.length, ITEM_COUNT);
    assert.equal(page.layers[0], boxes[0]);
    assert.equal(page.layers.at(-1), boxes.at(-1));
    assert(boxes.every((box) => box.__owner.value === page));
    return { annotations: ITEM_COUNT };
  }
);

const objectWorld = new World();
const sceneObjects = makeTopLevelObjects();
for (const object of sceneObjects) objectWorld.appendChild(object);
const annotationWorld = new World();
const page = makeAnnotationPage();
const sceneAnnotations = makeAnnotations();
page.addLayers(sceneAnnotations);
annotationWorld.appendChild(page);

function measureSelection(name, select, expectedItems, side, count) {
  const queries = makeQueries(side, count);
  const expectedPerQuery = side ** 2;
  for (const query of queries) {
    const selected = select(query.area);
    assert.equal(selected.length, expectedPerQuery);
    assert.equal(selected[0][0], expectedItems[query.first]);
    assert.equal(selected.at(-1)[0], expectedItems[query.last]);
  }

  return measure(
    name,
    () => queries,
    (areas) => {
      let selected = 0;
      for (const { area } of areas) selected += select(area).length;
      return selected;
    },
    (_, selected) => {
      assert.equal(selected, count * expectedPerQuery);
      return { queries: count, selected };
    }
  );
}

const objectSelection = measureSelection(
  'top-level-visibility',
  (area) => objectWorld.getObjectsAt(area),
  sceneObjects,
  4,
  200
);
const sparseAnnotations = measureSelection(
  'annotation-selection-sparse',
  (area) => annotationWorld.getPointsAt(area),
  sceneAnnotations,
  4,
  200
);
const denseAnnotations = measureSelection(
  'annotation-selection-dense',
  (area) => annotationWorld.getPointsAt(area),
  sceneAnnotations,
  50,
  40
);

process.stdout.write(
  JSON.stringify(
    {
      node: process.version,
      platform: process.platform,
      arch: process.arch,
      runs,
      warmup,
      benchmarks: [append, churn, annotations, objectSelection, sparseAnnotations, denseAnnotations],
    },
    null,
    2
  ) + '\n'
);
