/** @vitest-environment happy-dom */
import { expect, test } from 'vitest';
import { createImage } from '../../create-image';
import { layoutImages } from '../../image-layout';
import { AtlasContainer } from '../../world-objects/container';
import { mapPoint } from '../../core/container-geometry';
import { SingleImage } from '../../spacial-content/single-image';
import { StaticRenderer } from '../../modules/static-renderer/static-renderer';
import { isWebGLImageFastPathCandidate } from '../../modules/webgl-renderer/webgl-eligibility';

test('named origins follow the authored dimensions as a container resizes', () => {
  const node = new AtlasContainer({ width: 200, height: 100, rotation: 180, transformOrigin: 'center' });
  expect(mapPoint(node.localMatrix, 100, 50)).toEqual([100, 50]);
  node.update({ width: 300, transformOrigin: 'bottom-right' });
  const [x, y] = mapPoint(node.localMatrix, 300, 100);
  expect(x).toBeCloseTo(300);
  expect(y).toBeCloseTo(100);
});

test('layout aligns different image sizes across rows and columns', () => {
  const items = [
    { width: 100, height: 50 },
    { width: 50, height: 100 },
    { width: 80, height: 40 },
  ];
  expect(layoutImages(items, { columns: 2, gap: 10, align: 'end' })).toEqual([
    { x: 0, y: 50 },
    { x: 110, y: 0 },
    { x: 20, y: 110 },
  ]);
  expect(layoutImages(items, { direction: 'vertical', gap: 5, align: 'center' })).toEqual([
    { x: 0, y: 0 },
    { x: 25, y: 55 },
    { x: 10, y: 160 },
  ]);
});

test('cover crops source pixels and contain offsets local paint without moving the frame', () => {
  const frame = { src: 'a.jpg', width: 100, height: 100, sourceWidth: 600, sourceHeight: 300 };
  const cover = createImage({ ...frame, fit: 'cover', position: 'right' });
  const paint = cover.layers[0] as SingleImage;
  expect(paint.source).toEqual({ x: 300, y: 0, width: 300, height: 300 });
  expect(isWebGLImageFastPathCandidate(paint, 0)).toBe(false);
  const renderer = new StaticRenderer(document.createElement('div'));
  renderer.paint(paint, 0, 0, 0, 100, 100);
  expect(paint.__host.style.transform).toContain('translate(-100px, 0px)');
  expect(paint.__host.style.clipPath).toContain('100px 0px');
  const contain = createImage({ ...frame, fit: 'contain', position: 'bottom' });
  expect(Array.from(contain.layers[0].points)).toEqual([1, 0, 50, 100, 100]);
  const crop = { x: 10, y: 20, width: 200, height: 50 };
  const fill = createImage({ ...frame, fit: 'fill', crop });
  expect((fill.layers[0] as SingleImage).source).toEqual(crop);
  expect(Array.from(fill.layers[0].points)).toEqual([1, 0, 0, 100, 100]);
});
