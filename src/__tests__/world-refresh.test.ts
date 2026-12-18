import { describe, expect, it, vi } from 'vitest';
import { World } from '../world';
import { WorldObject } from '../world-objects/world-object';
import { DnaFactory } from '../utility/precise-dna';

const object = (id = '', x = 0) => WorldObject.createWithProps({ id, x, y: 0, width: 10, height: 10 });

describe('world storage and order', () => {
  it('keeps live views through two growths, removal, reuse and precise coordinates', () => {
    const world = new World(0, 0, 1);
    const a = object('a', 2 ** 27),
      b = object('b', 20),
      c = object('c', 40);
    world.appendChild(a);
    world.appendChild(b);
    world.appendChild(c);
    a.translate(1, 0);
    expect(world.getPoints()[1]).toBe(2 ** 27 + 1);
    expect(a.width).toBe(10);
    expect(world.getObjectsAt(DnaFactory.singleBox(1, 1, 2 ** 27 + 2, 1)).map(([o]) => o)).toEqual([a]);
    world.recalculateWorldSize();
    expect(world.width).toBe(2 ** 27 + 11);
    world.removeChild(b);
    const detached = b.points;
    const d = object('d', 60);
    world.appendChild(d);
    detached[1] = 999;
    expect(d.x).toBe(60);
    expect(world.getObjects().length).toBe(3);
    expect(world.getObjectsAt(DnaFactory.singleBox(100, 100, 0, 0)).map(([o]) => o)).toEqual([c, d]);
  });

  it('removes only by identity and makes repeated cleanup harmless', () => {
    const world = new World();
    const first = object(),
      replacement = object();
    world.appendChild(first);
    world.removeChild(replacement);
    expect(world.getObjects()).toContain(first);
    world.removeChild(first);
    world.appendChild(replacement);
    world.removeChild(first);
    expect(world.getObjects()).toContain(replacement);
  });

  it('orders inserts and moves by render order across sparse slots', () => {
    const world = new World();
    const a = object('a'),
      b = object('b'),
      c = object('c'),
      d = object('d');
    world.appendChild(a);
    world.appendChild(b);
    world.appendChild(c);
    world.removeChild(b);
    world.insertBefore(d, c);
    world.insertBefore(c, a);
    expect(world.getObjectsAt(DnaFactory.singleBox(1, 1, 1, 1)).map(([o]) => o)).toEqual([c, a, d]);
    world.appendChild(a);
    expect(world.getObjectsAt(DnaFactory.singleBox(1, 1, 1, 1)).map(([o]) => o)).toEqual([c, d, a]);
  });

  it('coalesces nested batches and flushes on exception', () => {
    const world = new World();
    expect(() =>
      world.batch(() => {
        world.appendChild(object('a'));
        world.batch(() => world.appendChild(object('b')));
        throw new Error('failed');
      })
    ).toThrow('failed');
    expect(world.triggerQueue.filter(([type]) => type === 'repaint')).toHaveLength(1);
    world.triggerRepaint();
    expect(world.triggerQueue.filter(([type]) => type === 'repaint')).toHaveLength(2);
  });

  it('keeps dispatch order when a subscriber removes itself or a duplicate', () => {
    const world = new World();
    const calls: string[] = [];
    const first = () => calls.push('first');
    world.addLayoutSubscriber(first);
    const unsubscribe = world.addLayoutSubscriber(() => {
      calls.push('second');
      unsubscribe();
    });
    const duplicate = world.addLayoutSubscriber(first);
    world.addLayoutSubscriber(() => calls.push('last'));
    duplicate();
    world.trigger('one');
    world.trigger('two');
    world.flushSubscriptions();
    expect(calls).toEqual(['first', 'second', 'last', 'first', 'last']);
  });

  it('disposes each layout subscription independently and idempotently', () => {
    const world = new World();
    const callback = vi.fn();
    const stopA = world.addLayoutSubscriber(callback),
      stopB = world.addLayoutSubscriber(callback);
    stopA();
    stopA();
    expect(world.subscriptions).toHaveLength(1);
    world.subscriptions[0]('layout');
    expect(callback).toHaveBeenCalledTimes(1);
    stopB();
    expect(world.subscriptions).toHaveLength(0);
  });
});

describe('world object layers', () => {
  it('adds unique layers in bulk, owns them, moves them and clears ownership on removal', () => {
    const parent = object('parent'),
      a = object('a'),
      b = object('b'),
      c = object('c');
    parent.addLayers([a, b, a, c] as any);
    expect(parent.layers).toEqual([a, b, c]);
    expect(a.__owner.value).toBe(parent);
    parent.insertBefore(c as any, a as any);
    expect(parent.layers).toEqual([c, a, b]);
    const other = object('other');
    other.addLayers([b] as any);
    expect(parent.layers).toEqual([c, a]);
    expect(b.__owner.value).toBe(other);
    parent.removeChild(a as any);
    expect(a.__owner.value).toBeUndefined();
    expect(parent.layers).toEqual([c]);
  });
  it('accepts more layers than a function call argument limit', () => {
    const parent = object('parent');
    const layers = Array.from({ length: 110_000 }, () => ({
      points: DnaFactory.singleBox(1, 1),
      __owner: { value: undefined },
    }));
    parent.addLayers(layers as any);
    expect(parent.layers).toHaveLength(layers.length);
    expect(layers[109_999].__owner.value).toBe(parent);
  });
});
