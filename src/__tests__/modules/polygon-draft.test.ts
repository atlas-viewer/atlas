import { createHelper, type ValidTools } from 'polygon-editor';
import { expect, test } from 'vitest';
import { createDraft } from '../../modules/polygon-editor/draft';

function setup(tool: ValidTools) {
  const group = document.createElementNS('http://www.w3.org/2000/svg', 'g');
  const render = createDraft(group);
  const helper = createHelper({ tool, points: [], open: true }, () => {});
  helper.setScale(0.5);
  helper.clock.set((state) => render(state, 2));
  return { helper, guide: group.querySelector('polyline')!, tip: group.querySelector('ellipse')! };
}

test.each(['pen', 'line'] as const)('%s previews the next point and segment at camera scale', (tool) => {
  const { helper, guide, tip } = setup(tool);
  helper.pointerDown([20, 20]);
  helper.pointerUp([20, 20]);
  helper.pointer([[100, 80]]);
  helper.clock.flush();
  expect(guide.getAttribute('points')).toBe('20,20 100,80');
  expect(tip.getAttribute('rx')).toBe('2');
  expect(tip.getAttribute('cx')).toBe('100');
  helper.blur();
  helper.clock.flush();
  expect(guide.style.display).toBe('none');
  expect(tip.style.display).toBe('none');
});

test('freehand previews clear on release', () => {
  const { helper, guide } = setup('pencil');
  helper.pointerDown([20, 20]);
  helper.pointer([[40, 90]]);
  helper.pointer([[80, 30]]);
  helper.clock.flush();
  expect(guide.getAttribute('points')).toBe('20,20 40,90 80,30');
  helper.pointerUp([80, 30]);
  helper.clock.flush();
  expect(guide.style.display).toBe('none');
});

test('box drag uses only the main transition path', () => {
  const { helper, guide, tip } = setup('box');
  helper.pointerDown([20, 20]);
  helper.pointer([[100, 80]]);
  helper.clock.flush();
  expect(helper.state.transitionPoints).toHaveLength(4);
  expect(guide.style.display).toBe('none');
  expect(tip.style.display).toBe('none');
  helper.cancelGesture();
});

test('the closure ring targets the opposite vertex even with snapping off', () => {
  const { helper, guide, tip } = setup('pen');
  helper.snap.disable();
  helper.addPointAt([20, 20]);
  helper.addPointAt([100, 20]);
  helper.addPointAt([100, 80]);
  helper.pointer([[21, 21]]);
  helper.clock.flush();
  expect(guide.getAttribute('points')).toBe('100,80 20,20');
  expect(tip.getAttribute('rx')).toBe('4');
});
