/** @vitest-environment happy-dom */
import { expect, test } from 'vitest';
import { createImageRegistration, WarpTransformError } from '../../../modules/maps/warped/transformer';
import { WarpedImage } from '../../../spacial-content/warped-image';
import { StaticRenderer } from '../../../modules/static-renderer/static-renderer';

const points = [
  { source: [0, 0], target: [210, 20] },
  { source: [100, 0], target: [210, 220] },
  { source: [0, 100], target: [10, 20] },
  { source: [100, 100], target: [10, 220] },
] as const;

test('registers image pixels directly to local coordinates beyond geographic limits', () => {
  const registration = createImageRegistration(points);
  const [x, y] = registration.transformer.toGeo(15, 90);
  expect(registration.lngLatToWorld(x, y).x).toBeCloseTo(30);
  expect(registration.lngLatToWorld(x, y).y).toBeCloseTo(50);
  const spline = createImageRegistration(points, 'thinPlateSpline');
  expect(spline.transformer.toGeo(100, 0)[1]).toBeCloseTo(220);
});

test('rejects invalid or underdetermined registrations', () => {
  expect(() => createImageRegistration(points.slice(0, 2))).toThrow(WarpTransformError);
  expect(() => createImageRegistration([...points, { source: [1, NaN], target: [0, 0] }])).toThrow(/finite/);
  expect(() => createImageRegistration([points[1], points[1], points[2]])).toThrow(/degenerate/);
});

test('the static renderer projects source pixels and clips in the registered frame', () => {
  const renderer = new StaticRenderer(document.createElement('div'));
  const image = new WarpedImage({
    imageWidth: 100,
    imageHeight: 100,
    tiles: [{ x1: 0, y1: 0, x2: 100, y2: 100, url: '/scan.jpg' }],
    ...createImageRegistration(points),
  });
  renderer.prepareLayer(image, image.points, {
    composition: {
      transform: [2, 0, 0, 2, 5, 7],
      opacity: 0.5,
      clips: [
        [
          [425, 47],
          [425, 247],
          [225, 247],
          [225, 47],
        ],
      ],
    },
  });
  renderer.paint(image, 0, 10, 20, 200, 200);
  const style = renderer.container.querySelector('img')!.style;
  expect(style.width).toBe('100px');
  expect(style.transform).toBe('matrix(0,4,-4,0,425,47) translate(0px, 0px)');
  expect(style.clipPath).toBe('polygon(0px 0px, 50px 0px, 50px 50px, 0px 50px)');
  renderer.finishLayer(image);
  renderer.reset();
});
