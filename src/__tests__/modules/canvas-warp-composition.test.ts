/** @vitest-environment happy-dom */
import { describe, expect, test, vi } from 'vitest';
import { CanvasRenderer } from '../../modules/canvas-renderer/canvas-renderer';

function mockContext() {
  return {
    globalAlpha: 1,
    getTransform: vi.fn(() => ({})),
    setTransform: vi.fn(),
    clearRect: vi.fn(),
    save: vi.fn(),
    restore: vi.fn(),
    transform: vi.fn(),
    beginPath: vi.fn(),
    moveTo: vi.fn(),
    lineTo: vi.fn(),
    closePath: vi.fn(),
    clip: vi.fn(),
    drawImage: vi.fn(),
  };
}

describe('Canvas warped composition', () => {
  test('composites inherited opacity once and applies both clips on the scratch context', () => {
    const main = mockContext();
    const scratch = mockContext();
    const canvas: any = {
      width: 256,
      height: 256,
      style: {},
      dataset: {},
      getBoundingClientRect: () => ({}),
      getContext: () => main,
    };
    const renderer = new CanvasRenderer(canvas);
    const offscreen = { width: 256, height: 256, getContext: () => scratch };
    (renderer as any).warpCompositeCanvas = offscreen;
    const image: any = {
      isWarped: true,
      compositeOpacity: true,
      style: { opacity: 0.8 },
      __owner: { value: undefined },
      __host: { canvas: {} },
    };
    const composition = {
      transform: [1, 0, 0, 1, 30, 40] as const,
      clips: [
        [
          [0, 0],
          [10, 0],
          [10, 10],
        ] as const,
      ],
      opacity: 0.5,
    };
    const viewportClip: any = {
      polygon: [
        { x: 0, y: 0 },
        { x: 20, y: 0 },
        { x: 20, y: 20 },
      ],
    };
    let alpha = 0;
    main.drawImage.mockImplementation(() => {
      alpha = main.globalAlpha;
    });
    renderer.prepareLayer(image, [1, 0, 0, 10, 10] as any, { composition, viewportClip });
    expect(scratch.clip).toHaveBeenCalledTimes(2);
    expect(scratch.transform).toHaveBeenCalledWith(...composition.transform);
    expect(scratch.globalAlpha).toBe(1);
    expect(main.clip).not.toHaveBeenCalled();
    renderer.finishLayer();
    expect(alpha).toBeCloseTo(0.4);
    expect(main.drawImage).toHaveBeenCalledExactlyOnceWith(offscreen, 0, 0);
    expect(scratch.save).toHaveBeenCalledTimes(2);
    expect(scratch.restore).toHaveBeenCalledTimes(2);
    expect((renderer as any).ctx).toBe(main);
  });
});
