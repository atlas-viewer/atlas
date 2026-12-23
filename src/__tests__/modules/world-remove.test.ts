import { expect, test, vi } from 'vitest';
import { World } from '../../world';
import { WorldObject } from '../../world-objects/world-object';

test('v3 removeChild accepts an equivalent id, while detach uses object identity', () => {
  const world = new World();
  const props = { id: 'page', width: 40, height: 50 };
  const page = WorldObject.createWithProps(props);
  const other = WorldObject.createWithProps(props);
  const dispose = vi.spyOn(page, 'dispose');
  world.appendChild(page);
  world.detachWorldObject(other);
  expect(world.getObjects()).toContain(page);
  world.removeChild(other);
  expect(world.getObjects()).not.toContain(page);
  expect(dispose).toHaveBeenCalledTimes(1);
  world.appendChild(other);
  expect(world.getObjects()).toEqual([other]);
});
