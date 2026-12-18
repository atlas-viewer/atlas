import { eventsDefaults } from '../../../clean-objects/traits/evented';
import {
  applyGenericObjectProps,
  constrainObjectBounds,
  genericObjectDefaults,
  getBounds,
  homePosition,
  objectForEach,
} from '../../../clean-objects/traits/generic-object';
import { append, remove, insertBefore, hideInstance, syncZonePoints } from '../../../clean-objects/traits/container';
import { dna, DnaFactory, dnaLength, transform } from '@atlas-viewer/dna';
import { getAllPointsAt } from '../../../clean-objects/traits/paintable';
import { getScheduledUpdates } from '../../../clean-objects/traits/scheduled-updates';

describe('Container', function () {
  test('adding single item to container', () => {
    const object = genericObjectDefaults('container');
    applyGenericObjectProps(object, {
      target: { x: 0, y: 0, width: 100, height: 100 },
    });

    const child = genericObjectDefaults('node');
    applyGenericObjectProps(child, {
      target: { x: 0, y: 0, width: 50, height: 50 },
    });

    append(object, child);

    // What do we want?
    expect(object.node.listPoints.slice(0, 5)).toEqual(DnaFactory.singleBox(50, 50, 0, 0));
    expect(object.node.list[0]!.points).toEqual(DnaFactory.singleBox(50, 50, 0, 0));
  });

  test('adding 2 items to container', () => {
    const object = genericObjectDefaults('container');
    applyGenericObjectProps(object, { x: 0, y: 0, width: 100, height: 100 });

    const child1 = genericObjectDefaults('node');
    applyGenericObjectProps(child1, { x: 0, y: 0, width: 50, height: 50 });
    const child2 = genericObjectDefaults('node');
    applyGenericObjectProps(child2, { x: 50, y: 0, width: 50, height: 50 });

    append(object, child1);
    append(object, child2);

    // What do we want?
    expect(object.node.listPoints.slice(0, 5)).toEqual(DnaFactory.singleBox(50, 50, 0, 0));
    expect(object.node.listPoints.slice(5, 10)).toEqual(DnaFactory.singleBox(50, 50, 50, 0));
    expect(object.node.list[0]!.points).toEqual(DnaFactory.singleBox(50, 50, 0, 0));
  });

  test('adding 2 items, removing one to container', () => {
    const object = genericObjectDefaults('container');
    applyGenericObjectProps(object, { x: 0, y: 0, width: 100, height: 100 });

    const child1 = genericObjectDefaults('node');
    applyGenericObjectProps(child1, { x: 0, y: 0, width: 50, height: 50 });
    const child2 = genericObjectDefaults('node');
    applyGenericObjectProps(child2, { x: 50, y: 0, width: 50, height: 50 });

    append(object, child1);
    append(object, child2);

    expect(object.node.listPoints[0]).toEqual(1); // visible
    expect(object.node.listPoints[5]).toEqual(1); // visible
    expect(object.node.order).toEqual([0, 1]);

    remove(object, child1);

    expect(object.node.listPoints[0]).toEqual(0); // hidden
    expect(object.node.listPoints[5]).toEqual(1); // visible
    expect(object.node.order).toEqual([1]);

    append(object, child1);

    expect(object.node.listPoints[0]).toEqual(0); // hidden
    expect(object.node.listPoints[5]).toEqual(1); // visible
    expect(object.node.listPoints[10]).toEqual(1); // visible
    expect(object.node.order).toEqual([1, 2]);
  });

  test('Insert before', () => {
    const object = genericObjectDefaults('container');
    applyGenericObjectProps(object, {
      target: { x: 0, y: 0, width: 100, height: 100 },
    });

    const child1 = genericObjectDefaults('node');
    (child1 as any).id = '1';
    applyGenericObjectProps(child1, {
      target: { x: 0, y: 0, width: 50, height: 50 },
    });
    const child2 = genericObjectDefaults('node');
    (child2 as any).id = '2';
    applyGenericObjectProps(child2, {
      target: { x: 50, y: 0, width: 50, height: 50 },
    });
    const child3 = genericObjectDefaults('node');
    (child3 as any).id = '3';
    applyGenericObjectProps(child3, {
      target: { x: 50, y: 0, width: 50, height: 50 },
    });

    append(object, child1);
    append(object, child3);
    insertBefore(object, child2, child3);

    expect(object.node.order).toEqual([0, 2, 1]);
    const itemIds = object.node.order.map((i) => object.node.list[i]!.id);
    expect(itemIds).toEqual(['1', '2', '3']);
  });

  test('Insert before (invalid)', () => {
    const object = genericObjectDefaults('container');
    applyGenericObjectProps(object, {
      target: { x: 0, y: 0, width: 100, height: 100 },
    });

    const child1 = genericObjectDefaults('node');
    (child1 as any).id = '1';
    applyGenericObjectProps(child1, {
      target: { x: 0, y: 0, width: 50, height: 50 },
    });
    const child2 = genericObjectDefaults('node');
    (child2 as any).id = '2';
    applyGenericObjectProps(child2, {
      target: { x: 50, y: 0, width: 50, height: 50 },
    });
    const child3 = genericObjectDefaults('node');
    (child3 as any).id = '3';
    applyGenericObjectProps(child3, {
      target: { x: 50, y: 0, width: 50, height: 50 },
    });

    append(object, child1);
    insertBefore(object, child2, child3);

    // 2 + 3 were not inserted, a silent fail?
    expect(object.node.order).toEqual([0]);
  });

  test('Removing by id', () => {
    const object = genericObjectDefaults('container');
    applyGenericObjectProps(object, {
      target: { x: 0, y: 0, width: 100, height: 100 },
    });

    const child1 = genericObjectDefaults('node');
    (child1 as any).id = 'child-1';
    applyGenericObjectProps(child1, {
      target: { x: 0, y: 0, width: 50, height: 50 },
    });

    append(object, child1);

    expect(object.node.list).toHaveLength(1);
    expect(object.node.list[0]?.id).toEqual('child-1');
    expect(object.node.order).toEqual([0]);
    expect(object.node.listPoints[0]).toEqual(1);

    remove(object, { id: 'child-1' } as any);

    expect(object.node.list[0]).toEqual(null);
    expect(object.node.order).toEqual([]);
    expect(object.node.listPoints[0]).toEqual(0);

    expect(() => {
      remove(object, { id: 'child-NOT_EXIST' } as any);
    }).not.toThrow();
  });

  test('append lots of items', () => {
    const object = genericObjectDefaults('container');

    for (let x = 0; x < 10; x++) {
      for (let y = 0; y < 10; y++) {
        const child = genericObjectDefaults('node');

        applyGenericObjectProps(child, {
          target: { x: x * 50, y: y * 50, width: 50, height: 50 },
        });

        append(object, child);
      }
    }

    expect(object.node.list).toHaveLength(100);
    expect(dnaLength(object.node.listPoints)).toEqual(128);
  });

  test('hide instance', () => {
    const container = genericObjectDefaults('container');
    const node = genericObjectDefaults('node');

    hideInstance(container);
    expect(container.node.hidden).toEqual(true);

    hideInstance(node);
    expect(node.node.hidden).toEqual(true);
  });

  test('Can only put into one parent', () => {
    const object1 = genericObjectDefaults('container');
    const object2 = genericObjectDefaults('container');
    const child = genericObjectDefaults('node');

    append(object1, child);
    expect(() => {
      append(object2, child);
    }).toThrow('Can only insert into one container');
  });

  test('non-container', () => {
    const object = genericObjectDefaults('node');
    const child1 = genericObjectDefaults('node');

    expect(() => append(object as any, child1)).toThrowErrorMatchingInlineSnapshot(
      `[Error: Can only insert into container]`
    );
    expect(() => remove(object as any, child1)).toThrowErrorMatchingInlineSnapshot(
      `[Error: Can only remove from container]`
    );
    expect(() => insertBefore(object as any, child1, child1)).toThrowErrorMatchingInlineSnapshot(
      `[Error: Can only insert into container]`
    );
  });

  describe('getBounds', () => {
    test('single box', () => {
      const object = genericObjectDefaults('node');

      applyGenericObjectProps(object, {
        target: { x: 0, y: 0, width: 100, height: 100 },
        display: { width: 100, height: 100 },
      });

      const bounds = getBounds(object, DnaFactory.singleBox(200, 100, 0, 0));

      //  |----- 200 -----|
      //
      //  |- 100 -|
      //  ^_____ maxX    (0)
      //
      //          |- 100 -|
      //  ^_____ minX (-100)

      expect(bounds).toEqual({
        // X: (-100 – 0)
        maxX: 0,
        minX: -100,

        // Y: 0
        maxY: 0,
        minY: 0,
      });
    });
  });

  describe('constrainBounds', () => {
    test('constrain simple', () => {
      const object = genericObjectDefaults('node');

      applyGenericObjectProps(object, {
        target: { x: 0, y: 0, width: 100, height: 100 },
        display: { width: 100, height: 100 },
      });

      const [isConstrained1] = constrainObjectBounds(object, DnaFactory.singleBox(200, 100, 0, 0));
      const [isConstrained2] = constrainObjectBounds(object, DnaFactory.singleBox(200, 100, -100, 0));
      const [isConstrained3, constrain3] = constrainObjectBounds(object, DnaFactory.singleBox(200, 100, -101, 0));
      const [isConstrained4, constrain4] = constrainObjectBounds(object, DnaFactory.singleBox(200, 100, -200, 0));
      const [isConstrained5, constrain5] = constrainObjectBounds(object, DnaFactory.singleBox(200, 100, 0, -1));
      const [isConstrained6, constrain6] = constrainObjectBounds(object, DnaFactory.singleBox(200, 100, 0, 1));
      const [isConstrained7, constrain7] = constrainObjectBounds(object, DnaFactory.singleBox(200, 100, 10, 0));

      expect(isConstrained1).toEqual(false);
      expect(isConstrained2).toEqual(false);
      expect(isConstrained3).toEqual(true);
      expect(isConstrained4).toEqual(true);
      expect(isConstrained5).toEqual(true);
      expect(isConstrained6).toEqual(true);
      expect(isConstrained7).toEqual(true);

      // Constrained to the left
      expect(constrain3).toEqual(DnaFactory.singleBox(200, 100, -100, 0));
      expect(constrain4).toEqual(DnaFactory.singleBox(200, 100, -100, 0));

      // Constrained up/down
      expect(constrain5).toEqual(DnaFactory.singleBox(200, 100, 0, 0));
      expect(constrain6).toEqual(DnaFactory.singleBox(200, 100, 0, 0));

      // Constrained to the right
      expect(constrain7).toEqual(DnaFactory.singleBox(200, 100, 0, 0));
    });
  });

  describe('homePosition', () => {
    test('horizontal case', () => {
      const object = genericObjectDefaults('node');

      applyGenericObjectProps(object, {
        target: { x: 0, y: 0, width: 100, height: 100 },
        display: { width: 100, height: 100 },
      });
      // 100x100
      // Viewport: 200x100@-50,0
      // Home position: 0, -50, 0, 150, 100

      const home = homePosition(object, 2);

      expect(home).toEqual(DnaFactory.singleBox(200, 100, -50, 0));
    });
    test('vertical case', () => {
      const object = genericObjectDefaults('node');

      applyGenericObjectProps(object, {
        target: { x: 0, y: 0, width: 100, height: 100 },
        display: { width: 100, height: 100 },
      });

      const home = homePosition(object, 0.5);
      const expected = DnaFactory.singleBox(100, 200, 0, -50);
      expect(home).toEqual(expected);
    });
  });
});

test('zone membership does not rebind or detach children from their owning parent', () => {
  const parent = genericObjectDefaults('container');
  const zone = genericObjectDefaults('container');
  zone.node.zone = true;
  const otherZone = genericObjectDefaults('container');
  otherZone.node.zone = true;
  const children = Array.from({ length: 6 }, (_, i) => {
    const child = genericObjectDefaults('node');
    applyGenericObjectProps(child, { target: { x: i * 10, y: 0, width: 5, height: 5 } });
    append(parent, child);
    return child;
  });
  const view = children[0].points;
  for (const child of children) append(zone, child);
  append(otherZone, children[0]);
  expect(children[0].points).toBe(view);
  expect(children[0].node.parent).toBe(parent);
  children[0].points[1] = 42;
  expect(parent.node.listPoints[1]).toBe(42);
  syncZonePoints(zone);
  syncZonePoints(otherZone);
  expect(zone.node.listPoints[1]).toBe(42);
  expect(otherZone.node.listPoints[1]).toBe(42);
  remove(zone, children[0]);
  expect(children[0].node.parent).toBe(parent);
  expect(parent.node.listPoints[1]).toBe(42);
});

test('insertions follow paint order after prior reorders and removals', () => {
  const parent = genericObjectDefaults('container');
  const a = genericObjectDefaults('node'),
    b = genericObjectDefaults('node');
  const c = genericObjectDefaults('node'),
    d = genericObjectDefaults('node');
  append(parent, a);
  append(parent, b);
  append(parent, c);
  insertBefore(parent, d, b);
  remove(parent, a);
  const e = genericObjectDefaults('node');
  insertBefore(parent, e, b);
  const visited: unknown[] = [];
  objectForEach(parent, (child) => visited.push(child));
  expect(visited).toEqual([d, e, b, c]);
});

test('expands translated, scaled bounds without moving children when local coordinates are negative', () => {
  const parent = { ...genericObjectDefaults('container'), ...eventsDefaults() };
  applyGenericObjectProps(parent, { target: { x: 100, y: 50, width: 20, height: 20 }, display: { width: 10 } });
  const first = { ...genericObjectDefaults('node'), ...eventsDefaults() },
    second = { ...genericObjectDefaults('node'), ...eventsDefaults() };
  applyGenericObjectProps(first, { target: { x: -10, y: -5, width: 5, height: 5 } });
  applyGenericObjectProps(second, { target: { x: 15, y: 10, width: 5, height: 5 } });
  append(parent, first);
  const buffer = parent.buffers.filteredPoints;
  append(parent, second);
  expect(parent.buffers.filteredPoints).toBe(buffer);
  expect(Array.from(parent.points)).toEqual([1, 80, 40, 140, 80]);
  applyGenericObjectProps(parent, { target: { x: 100, y: 50, width: 20, height: 20 }, display: { width: 10 } });
  expect(Array.from(parent.points)).toEqual([1, 80, 40, 140, 80]);
  const paints = getAllPointsAt(parent, DnaFactory.singleBox(100, 100, 70, 30), 1);
  const firstPaint = paints.find(([child]) => child === first)!;
  const secondPaint = paints.find(([child]) => child === second)!;
  expect(Array.from(transform(firstPaint[1], firstPaint[2]!))).toEqual([1, 80, 40, 90, 50]);
  expect(Array.from(transform(secondPaint[1], secondPaint[2]!))).toEqual([1, 130, 70, 140, 80]);
  expect(getScheduledUpdates(parent, DnaFactory.singleBox(5, 5, 131, 71), 1)).toEqual([]);
  applyGenericObjectProps(parent, { target: { x: 200, y: 50, width: 20, height: 20 }, display: { width: 10 } });
  expect(Array.from(parent.points)).toEqual([1, 180, 40, 240, 80]);
});
