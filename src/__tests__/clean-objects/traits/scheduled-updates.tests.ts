import { DnaFactory } from '@atlas-viewer/dna';
import { append, remove } from '../../../clean-objects/traits/container';
import { applyGenericObjectProps, genericObjectDefaults } from '../../../clean-objects/traits/generic-object';
import { getScheduledUpdates } from '../../../clean-objects/traits/scheduled-updates';

test('schedules only visible children, traversing sparse slots in paint order', () => {
  const parent = genericObjectDefaults('container');
  applyGenericObjectProps(parent, { target: { x: 0, y: 0, width: 200, height: 100 } });
  const a = { ...genericObjectDefaults('node'), scheduledUpdates: { list: [vi.fn()] } };
  const b = { ...genericObjectDefaults('node'), scheduledUpdates: { list: [vi.fn()] } };
  const c = { ...genericObjectDefaults('node'), scheduledUpdates: { list: [vi.fn()] } };
  applyGenericObjectProps(a, { target: { x: 0, y: 0, width: 10, height: 10 } });
  applyGenericObjectProps(b, { target: { x: 100, y: 0, width: 10, height: 10 } });
  applyGenericObjectProps(c, { target: { x: 20, y: 0, width: 10, height: 10 } });
  append(parent, a);
  append(parent, b);
  append(parent, c);
  remove(parent, a);
  expect(getScheduledUpdates(parent, DnaFactory.singleBox(50, 50), 1)).toEqual(c.scheduledUpdates.list);
});

test('maps the viewport through nested container translation and scale', () => {
  const parent = genericObjectDefaults('container');
  applyGenericObjectProps(parent, { target: { x: 100, y: 0, width: 200, height: 200 }, display: { width: 100 } });
  const child = { ...genericObjectDefaults('node'), scheduledUpdates: { list: [vi.fn()] } };
  applyGenericObjectProps(child, { target: { x: 10, y: 0, width: 10, height: 10 } });
  append(parent, child);
  expect(getScheduledUpdates(parent, DnaFactory.singleBox(10, 10, 120, 0), 1)).toEqual(child.scheduledUpdates.list);
  expect(getScheduledUpdates(parent, DnaFactory.singleBox(10, 10, 200, 0), 1)).toEqual([]);
  expect(getScheduledUpdates(parent, DnaFactory.singleBox(10, 10, 500, 0), 1)).toEqual([]);
});
