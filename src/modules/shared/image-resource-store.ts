export class ImageRequestCancelledError extends Error {
  silent: boolean;

  constructor(message = 'Image request cancelled', silent = true) {
    super(message);
    this.name = 'ImageRequestCancelledError';
    this.silent = silent;
  }
}

export type ImageResourceRequestConfig = {
  timeoutMs: number;
  crossOrigin?: 'anonymous' | 'use-credentials';
  useFetch?: boolean;
};

export type ImageResourceStoreOptions = {
  maxConcurrentRequests?: number;
  maxDecodedImageCacheBytes?: number;
};

type Loader = {
  promise: Promise<HTMLImageElement>;
  cancel?: (silent: boolean) => void;
};

type Entry = {
  key: string;
  requestKey: string;
  priority: number;
  consumers: Set<number>;
  silentCancellation: boolean;
  load: () => Loader;
  loader?: Loader;
  promise: Promise<HTMLImageElement>;
  resolve: (image: HTMLImageElement) => void;
  reject: (error: unknown) => void;
  state: 'queued' | 'loading' | 'settled';
  heapIndex: number;
  sequence: number;
};

type CacheEntry = {
  image: HTMLImageElement;
  bytes: number;
};

export type ImageResourceAcquireOptions = ImageResourceRequestConfig & {
  priority?: number;
  load: () => Loader;
};

export type ImageResourceHandle = {
  requestKey: string;
  promise: Promise<HTMLImageElement>;
  release: (options?: { silent?: boolean }) => void;
};

let requestCounter = 0;
let consumerCounter = 0;
let entryCounter = 0;

function estimateDecodedBytes(image: HTMLImageElement): number {
  return (
    Math.max(0, image.naturalWidth || image.width || 0) * Math.max(0, image.naturalHeight || image.height || 0) * 4
  );
}

/** Shared request ownership and a bounded LRU of decoded DOM images. */
export class ImageResourceStore {
  private readonly maxConcurrentRequests: number;
  private readonly maxDecodedImageCacheBytes: number;
  private readonly cache = new Map<string, CacheEntry>();
  private readonly inFlight = new Map<string, Entry>();
  private readonly queue: Entry[] = [];
  private activeRequests = 0;
  private decodedImageCacheBytes = 0;
  private disposed = false;

  constructor(options: ImageResourceStoreOptions = {}) {
    this.maxConcurrentRequests = options.maxConcurrentRequests ?? 10;
    this.maxDecodedImageCacheBytes = options.maxDecodedImageCacheBytes ?? 0;
    if (!Number.isSafeInteger(this.maxConcurrentRequests) || this.maxConcurrentRequests < 1)
      throw new RangeError('maxConcurrentRequests must be a positive integer');
    if (!Number.isSafeInteger(this.maxDecodedImageCacheBytes) || this.maxDecodedImageCacheBytes < 0)
      throw new RangeError('Invalid decoded image cache budget');
  }

  static requestKey(url: string, config: ImageResourceRequestConfig): string {
    return JSON.stringify([url, !!config.useFetch, config.crossOrigin ?? null, config.timeoutMs]);
  }

  get cacheBytes(): number {
    return this.decodedImageCacheBytes;
  }

  get cacheSize(): number {
    return this.cache.size;
  }

  get inFlightSize(): number {
    return this.inFlight.size;
  }

  getCached(url: string, config: ImageResourceRequestConfig): HTMLImageElement | undefined {
    const key = ImageResourceStore.requestKey(url, config);
    const cached = this.cache.get(key);
    if (!cached) {
      return undefined;
    }
    if (cached.image.naturalWidth <= 0) {
      this.deleteCached(key, cached);
      return undefined;
    }
    this.cache.delete(key);
    this.cache.set(key, cached);
    return cached.image;
  }

  acquire(url: string, options: ImageResourceAcquireOptions): ImageResourceHandle {
    if (this.disposed) {
      throw new Error('Image resource store disposed');
    }

    const key = ImageResourceStore.requestKey(url, options);
    const cached = this.getCached(url, options);
    if (cached) {
      return {
        requestKey: `cached:${key}`,
        promise: Promise.resolve(cached),
        release: () => {},
      };
    }

    let entry = this.inFlight.get(key);
    if (!entry) {
      let resolve!: (image: HTMLImageElement) => void;
      let reject!: (error: unknown) => void;
      const promise = new Promise<HTMLImageElement>((res, rej) => {
        resolve = res;
        reject = rej;
      });
      void promise.catch(() => {});
      entry = {
        key,
        requestKey: `${++requestCounter}:${key}`,
        priority: options.priority ?? 0,
        consumers: new Set(),
        silentCancellation: true,
        load: options.load,
        promise,
        resolve,
        reject,
        state: 'queued',
        heapIndex: -1,
        sequence: ++entryCounter,
      };
      this.inFlight.set(key, entry);
      this.enqueue(entry);
    } else if (entry.state === 'queued') {
      const priority = Math.min(entry.priority, options.priority ?? 0);
      if (priority !== entry.priority) {
        entry.priority = priority;
        this.bubbleUp(entry.heapIndex);
      }
    }

    const consumerId = ++consumerCounter;
    entry.consumers.add(consumerId);
    this.pump();

    let released = false;
    return {
      requestKey: entry.requestKey,
      promise: entry.promise,
      release: ({ silent = true } = {}) => {
        if (released) {
          return;
        }
        released = true;
        this.release(entry!, consumerId, silent);
      },
    };
  }

  clearCache() {
    this.cache.clear();
    this.decodedImageCacheBytes = 0;
  }

  dispose() {
    if (this.disposed) {
      return;
    }
    this.disposed = true;
    this.clearCache();
    for (const entry of [...this.inFlight.values()]) {
      this.cancel(entry, true);
    }
    this.queue.length = 0;
  }

  private release(entry: Entry, consumerId: number, silent: boolean) {
    if (entry.state === 'settled' || !entry.consumers.has(consumerId)) {
      return;
    }
    entry.silentCancellation = entry.silentCancellation && silent;
    entry.consumers.delete(consumerId);
    if (entry.consumers.size === 0) {
      this.cancel(entry, entry.silentCancellation);
    }
  }

  private cancel(entry: Entry, silent: boolean) {
    if (entry.state === 'settled') {
      return;
    }
    const wasLoading = entry.state === 'loading';
    entry.state = 'settled';
    this.inFlight.delete(entry.key);
    if (entry.heapIndex !== -1) this.removeAt(entry.heapIndex);
    entry.loader?.cancel?.(silent);
    entry.reject(new ImageRequestCancelledError('Image request cancelled', silent));
    if (wasLoading) {
      this.activeRequests = Math.max(0, this.activeRequests - 1);
    }
    this.pump();
  }

  private pump() {
    if (this.disposed) {
      return;
    }
    while (this.activeRequests < this.maxConcurrentRequests && this.queue.length > 0) {
      const entry = this.removeAt(0);
      if (entry.state !== 'queued' || entry.consumers.size === 0) {
        continue;
      }
      entry.state = 'loading';
      this.activeRequests++;
      try {
        entry.loader = entry.load();
        entry.loader.promise.then(
          (image) => this.settle(entry, image),
          (error) => this.fail(entry, error)
        );
      } catch (error) {
        this.fail(entry, error);
      }
    }
  }

  private precedes(a: Entry, b: Entry) {
    return a.priority < b.priority || (a.priority === b.priority && a.sequence < b.sequence);
  }

  private swap(a: number, b: number) {
    [this.queue[a], this.queue[b]] = [this.queue[b], this.queue[a]];
    this.queue[a].heapIndex = a;
    this.queue[b].heapIndex = b;
  }

  private bubbleUp(index: number) {
    while (index > 0) {
      const parent = Math.floor((index - 1) / 2);
      if (!this.precedes(this.queue[index], this.queue[parent])) break;
      this.swap(index, parent);
      index = parent;
    }
    return index;
  }

  private enqueue(entry: Entry) {
    entry.heapIndex = this.queue.length;
    this.queue.push(entry);
    this.bubbleUp(entry.heapIndex);
  }

  private removeAt(index: number): Entry {
    const removed = this.queue[index];
    const last = this.queue.pop()!;
    removed.heapIndex = -1;
    if (index < this.queue.length) {
      this.queue[index] = last;
      last.heapIndex = index;
      index = this.bubbleUp(index);
      while (true) {
        const left = index * 2 + 1,
          right = left + 1;
        let best = index;
        if (left < this.queue.length && this.precedes(this.queue[left], this.queue[best])) best = left;
        if (right < this.queue.length && this.precedes(this.queue[right], this.queue[best])) best = right;
        if (best === index) break;
        this.swap(index, best);
        index = best;
      }
    }
    return removed;
  }

  private settle(entry: Entry, image: HTMLImageElement) {
    if (entry.state !== 'loading') {
      return;
    }
    entry.state = 'settled';
    this.activeRequests--;
    this.inFlight.delete(entry.key);
    this.putCached(entry.key, image);
    entry.resolve(image);
    this.pump();
  }

  private fail(entry: Entry, error: unknown) {
    if (entry.state !== 'loading') {
      return;
    }
    entry.state = 'settled';
    this.activeRequests--;
    this.inFlight.delete(entry.key);
    entry.reject(error);
    this.pump();
  }

  private putCached(key: string, image: HTMLImageElement) {
    const bytes = estimateDecodedBytes(image);
    if (bytes <= 0 || bytes > this.maxDecodedImageCacheBytes) {
      return;
    }
    const previous = this.cache.get(key);
    if (previous) {
      this.deleteCached(key, previous);
    }
    this.cache.set(key, { image, bytes });
    this.decodedImageCacheBytes += bytes;
    while (this.decodedImageCacheBytes > this.maxDecodedImageCacheBytes) {
      const oldest = this.cache.entries().next().value as [string, CacheEntry] | undefined;
      if (!oldest) {
        break;
      }
      this.deleteCached(oldest[0], oldest[1]);
    }
  }

  private deleteCached(key: string, entry: CacheEntry) {
    if (this.cache.delete(key)) {
      this.decodedImageCacheBytes -= entry.bytes;
    }
  }
}
