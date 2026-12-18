/** @vitest-environment happy-dom */
import { describe, expect, test, vi } from 'vitest';
import { ImageResourceStore, ImageRequestCancelledError } from '../../modules/shared/image-resource-store';
import { ImageRequestPool } from '../../modules/shared/image-request-pool';

const config = { timeoutMs: 1000 };
function deferred() {
  let resolve!: (image: HTMLImageElement) => void;
  let reject!: (error: unknown) => void;
  const promise = new Promise<HTMLImageElement>((res, rej) => {
    resolve = res;
    reject = rej;
  });
  return { promise, resolve, reject };
}
function image(width = 2, height = 2) {
  return { naturalWidth: width, naturalHeight: height, width, height } as HTMLImageElement;
}
const flush = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

describe('ImageResourceStore', () => {
  test('shares matching requests until the last subscriber releases', async () => {
    const store = new ImageResourceStore();
    const pending = deferred();
    const cancel = vi.fn();
    const load = vi.fn(() => ({ promise: pending.promise, cancel }));
    const a = store.acquire('a', { ...config, load });
    const b = store.acquire('a', { ...config, load });
    expect(a.requestKey).toBe(b.requestKey);
    expect(load).toHaveBeenCalledTimes(1);
    a.release({ silent: false });
    expect(cancel).not.toHaveBeenCalled();
    b.release();
    await expect(b.promise).rejects.toMatchObject({ silent: false });
    expect(cancel).toHaveBeenCalledOnce();
    expect(store.inFlightSize).toBe(0);
  });

  test('prioritises queued requests, supports promotion, and isolates request config', async () => {
    const store = new ImageResourceStore({ maxConcurrentRequests: 1 });
    const pending = deferred();
    const started: string[] = [];
    const load = (name: string) => () => {
      started.push(name);
      return { promise: pending.promise };
    };
    const a = store.acquire('a', { ...config, load: load('a') });
    const b = store.acquire('b', { ...config, priority: 5, load: load('b') });
    const c = store.acquire('c', { ...config, priority: 3, load: load('c') });
    const promoted = store.acquire('b', { ...config, priority: 1, load: load('unused') });
    const different = store.acquire('b', { ...config, crossOrigin: 'anonymous', priority: 2, load: load('different') });
    pending.resolve(image());
    await Promise.all([a.promise, b.promise, c.promise, promoted.promise, different.promise]);
    expect(started).toEqual(['a', 'b', 'different', 'c']);
  });

  test('evicts least recently used decoded images within the byte budget', async () => {
    const store = new ImageResourceStore({ maxDecodedImageCacheBytes: 32 });
    const load = () => ({ promise: Promise.resolve(image()) });
    await store.acquire('a', { ...config, load }).promise;
    await store.acquire('b', { ...config, load }).promise;
    expect(store.cacheBytes).toBe(32);
    expect(store.getCached('a', config)).toBeDefined();
    await store.acquire('c', { ...config, load }).promise;
    expect(store.getCached('b', config)).toBeUndefined();
    expect(store.getCached('a', config)).toBeDefined();
    expect(store.cacheBytes).toBe(32);
    const noCache = new ImageResourceStore();
    await noCache.acquire('a', { ...config, load }).promise;
    expect(noCache.cacheBytes).toBe(0);
  });

  test('late completion from a cancelled request cannot replace a reacquired request', async () => {
    const store = new ImageResourceStore({ maxConcurrentRequests: 1, maxDecodedImageCacheBytes: 64 });
    const old = deferred(),
      next = deferred();
    const first = store.acquire('a', { ...config, load: () => ({ promise: old.promise }) });
    first.release();
    await expect(first.promise).rejects.toBeInstanceOf(ImageRequestCancelledError);
    const second = store.acquire('a', { ...config, load: () => ({ promise: next.promise }) });
    old.resolve(image(1, 1));
    await flush();
    expect(store.inFlightSize).toBe(1);
    expect(store.cacheBytes).toBe(0);
    const fresh = image(2, 2);
    next.resolve(fresh);
    await expect(second.promise).resolves.toBe(fresh);
    expect(store.getCached('a', config)).toBe(fresh);
  });

  test('separate pools share a request without one pool aborting the other', async () => {
    const store = new ImageResourceStore();
    const poolA = new ImageRequestPool({ ...config, resourceStore: store });
    const poolB = new ImageRequestPool({ ...config, resourceStore: store });
    const a = poolA.acquire('https://example.org/a', 'a');
    const b = poolB.acquire('https://example.org/a', 'b');
    expect(a.requestKey).toBe(b.requestKey);
    a.release();
    expect(store.inFlightSize).toBe(1);
    b.release();
    await expect(a.promise).rejects.toBeInstanceOf(ImageRequestCancelledError);
    await expect(b.promise).rejects.toBeInstanceOf(ImageRequestCancelledError);
    expect(store.inFlightSize).toBe(0);
  });

  test('an old pool handle cannot release a replacement with the same consumer', async () => {
    const pool = new ImageRequestPool({ ...config, resourceStore: new ImageResourceStore() });
    const old = pool.acquire('https://example.org/a', 'same');
    old.release();
    const fresh = pool.acquire('https://example.org/a', 'same');
    old.release();
    expect(fresh.requestKey).not.toBe(old.requestKey);
    fresh.release();
    await expect(old.promise).rejects.toBeInstanceOf(ImageRequestCancelledError);
    await expect(fresh.promise).rejects.toBeInstanceOf(ImageRequestCancelledError);
  });
});

test('rejects invalid resource limits instead of silently stalling the queue', () => {
  expect(() => new ImageResourceStore({ maxConcurrentRequests: NaN })).toThrow(RangeError);
  expect(() => new ImageResourceStore({ maxDecodedImageCacheBytes: -1 })).toThrow(RangeError);
});
