import { expect, test } from 'vitest';
import { TileCanvasCache } from '../../modules/canvas-renderer/tile-canvas-cache';

test('an oversized visible tile is accounted for and evicted once it leaves the viewport', () => {
  const cache = new TileCanvasCache(1024);
  const tile = document.createElement('canvas');
  tile.width = tile.height = 32;
  cache.protect('page');
  cache.set('page', tile);
  expect(cache.calculatedSize).toBe(4096);
  cache.finishFrame(new Set());
  expect(cache.calculatedSize).toBe(0);
  expect(cache.size).toBe(0);
  expect(tile.width).toBe(0);
  expect(() => new TileCanvasCache(NaN)).toThrow(RangeError);
});
