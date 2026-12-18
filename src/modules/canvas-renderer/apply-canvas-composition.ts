import type { CompositionContext } from '../comparison/geometry';

/** Apply the clips in camera coordinates before switching to the layer's coordinates. */
export function applyCanvasComposition(ctx: CanvasRenderingContext2D, composition: CompositionContext) {
  for (const polygon of composition.clips) {
    ctx.beginPath();
    const [[x, y], ...points] = polygon;
    ctx.moveTo(x, y);
    for (const [pointX, pointY] of points) ctx.lineTo(pointX, pointY);
    ctx.closePath();
    ctx.clip();
  }
  ctx.transform(...composition.transform);
  ctx.globalAlpha *= composition.opacity;
}
