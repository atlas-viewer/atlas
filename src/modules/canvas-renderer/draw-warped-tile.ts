import type { WarpMeshTile } from '../maps/warped/mesh';

/**
 * Draws one tile of a warped image: either a single affine draw, or a triangle mesh where each
 * triangle is clipped and drawn with the affine transform that maps its texture triangle onto its
 * destination triangle.
 */
export function drawWarpedTile(
  ctx: CanvasRenderingContext2D,
  source: CanvasImageSource,
  tile: WarpMeshTile,
  x: number,
  y: number,
  width: number,
  height: number
) {
  const boundsWidth = tile.bounds.x2 - tile.bounds.x1;
  const boundsHeight = tile.bounds.y2 - tile.bounds.y1;
  if (!(boundsWidth > 0) || !(boundsHeight > 0) || tile.indices.length === 0) {
    return;
  }

  // Map-frame units to screen pixels for this tile.
  const kx = width / boundsWidth;
  const ky = height / boundsHeight;
  ctx.imageSmoothingEnabled = true;

  if (tile.destinationMask) {
    const mask = tile.destinationMask;
    ctx.save();
    ctx.beginPath();
    ctx.moveTo(x + mask[0] * kx, y + mask[1] * ky);
    for (let i = 2; i < mask.length; i += 2) ctx.lineTo(x + mask[i] * kx, y + mask[i + 1] * ky);
    ctx.closePath();
    ctx.clip('evenodd');
  }

  if (tile.affine) {
    const [a, b, c, d, e, f] = tile.affine;
    ctx.save();
    ctx.transform(a * kx, b * ky, c * kx, d * ky, x + e * kx, y + f * ky);
    clipWarpResourceMask(ctx, tile);
    ctx.drawImage(source, 0, 0);
    ctx.restore();
    if (tile.destinationMask) ctx.restore();
    return;
  }

  const { src, dst, indices } = tile;
  // Grow each clip triangle slightly so neighbouring triangles overlap instead of leaving seams.
  const grow = 0.5;
  for (let t = 0; t < indices.length; t += 3) {
    const i0 = indices[t] * 2;
    const i1 = indices[t + 1] * 2;
    const i2 = indices[t + 2] * 2;

    const s0x = src[i0];
    const s0y = src[i0 + 1];
    const s1x = src[i1];
    const s1y = src[i1 + 1];
    const s2x = src[i2];
    const s2y = src[i2 + 1];

    const d0x = x + dst[i0] * kx;
    const d0y = y + dst[i0 + 1] * ky;
    const d1x = x + dst[i1] * kx;
    const d1y = y + dst[i1 + 1] * ky;
    const d2x = x + dst[i2] * kx;
    const d2y = y + dst[i2 + 1] * ky;

    const det = (s1x - s0x) * (s2y - s0y) - (s2x - s0x) * (s1y - s0y);
    if (!det) {
      continue;
    }

    const a = ((d1x - d0x) * (s2y - s0y) - (d2x - d0x) * (s1y - s0y)) / det;
    const c = ((d2x - d0x) * (s1x - s0x) - (d1x - d0x) * (s2x - s0x)) / det;
    const e = d0x - a * s0x - c * s0y;
    const b = ((d1y - d0y) * (s2y - s0y) - (d2y - d0y) * (s1y - s0y)) / det;
    const d = ((d2y - d0y) * (s1x - s0x) - (d1y - d0y) * (s2x - s0x)) / det;
    const f = d0y - b * s0x - d * s0y;

    const cx = (d0x + d1x + d2x) / 3;
    const cy = (d0y + d1y + d2y) / 3;
    const grown = (px: number, py: number): [number, number] => {
      const dx = px - cx;
      const dy = py - cy;
      const length = Math.hypot(dx, dy) || 1;
      return [px + (dx / length) * grow, py + (dy / length) * grow];
    };
    const g0 = grown(d0x, d0y);
    const g1 = grown(d1x, d1y);
    const g2 = grown(d2x, d2y);

    ctx.save();
    ctx.beginPath();
    ctx.moveTo(g0[0], g0[1]);
    ctx.lineTo(g1[0], g1[1]);
    ctx.lineTo(g2[0], g2[1]);
    ctx.closePath();
    ctx.clip();
    ctx.transform(a, b, c, d, e, f);
    clipWarpResourceMask(ctx, tile);
    ctx.drawImage(source, 0, 0);
    ctx.restore();
  }
  if (tile.destinationMask) ctx.restore();
}

function clipWarpResourceMask(ctx: CanvasRenderingContext2D, tile: WarpMeshTile) {
  const mask = tile.resourceMask;
  if (!mask) return;
  ctx.beginPath();
  ctx.moveTo(mask[0], mask[1]);
  for (let i = 2; i < mask.length; i += 2) ctx.lineTo(mask[i], mask[i + 1]);
  ctx.closePath();
  ctx.clip('evenodd');
}
