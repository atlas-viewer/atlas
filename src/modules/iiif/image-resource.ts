import { planImageLevels } from './image-levels';
import { isImageService } from '@atlas-viewer/iiif-image-api';
import type { ImageService } from '@iiif/presentation-3';
import { SingleImage } from '../../spacial-content/single-image';
import { TiledImage } from '../../spacial-content/tiled-image';
import { CompositeResource, type CompositeResourceProps } from '../../spacial-content/composite-resource';
import type { SpacialContent } from '../../spacial-content/spacial-content';

/** Resource loading is independent of a viewer, camera, and scene placement. */
export type ImageResourceOptions = { signal?: AbortSignal; crossOrigin?: boolean; baseUrl?: string };
export type IIIFResourceOptions = ImageResourceOptions & {
  format?: string;
  renderOptions?: CompositeResourceProps;
  /** Milliseconds allowed for the initial IIIF load. */
  timeout?: number;
  /** Plain image URL to load if the service fails or times out. */
  fallback?: string;
};
export type LoadedImageResource = { content: SpacialContent; width: number; height: number; service?: ImageService };

export async function loadImageResource(url: string, options: ImageResourceOptions = {}): Promise<LoadedImageResource> {
  const image = await loadImage(url, options);
  const size = { width: image.naturalWidth, height: image.naturalHeight };
  return { content: SingleImage.fromImage(url, size), ...size };
}

/** Load Image API 2/3 metadata, or reuse metadata already fetched by an application. */
export async function loadIIIFImageResource(
  input: string | ImageService,
  options: IIIFResourceOptions = {}
): Promise<LoadedImageResource> {
  options.signal?.throwIfAborted();
  const { signal, timeout, fallback } = options;
  if (timeout !== undefined && (!Number.isFinite(timeout) || timeout < 0)) {
    throw new RangeError('timeout must be a non-negative finite number');
  }
  const controller = timeout === undefined ? undefined : new AbortController();
  const abort = () => controller?.abort(signal?.reason);
  let timer: ReturnType<typeof setTimeout> | undefined;
  if (controller) {
    signal?.addEventListener('abort', abort, { once: true });
    timer = setTimeout(() => controller.abort(new DOMException('IIIF load timed out', 'TimeoutError')), timeout);
  }
  try {
    const resource = await loadService(input, { ...options, signal: controller?.signal ?? signal });
    controller?.signal.throwIfAborted();
    signal?.throwIfAborted();
    return resource;
  } catch (error) {
    signal?.throwIfAborted();
    if (!fallback) throw controller?.signal.reason ?? error;
    return loadImageResource(fallback, options);
  } finally {
    clearTimeout(timer);
    signal?.removeEventListener('abort', abort);
  }
}

async function loadService(input: string | ImageService, options: IIIFResourceOptions): Promise<LoadedImageResource> {
  let service: ImageService;
  if (typeof input === 'string') {
    const infoUrl = new URL(input, options.baseUrl ?? globalThis.document?.baseURI);
    infoUrl.pathname = infoUrl.pathname.replace(/\/$/, '');
    if (!infoUrl.pathname.endsWith('/info.json')) infoUrl.pathname += '/info.json';
    const response = await fetch(infoUrl.href, { signal: options.signal });
    if (!response.ok) throw new Error(`Could not load IIIF image service: HTTP ${response.status}`);
    service = await response.json();
  } else service = input;
  options.signal?.throwIfAborted();
  if (!service || !isImageService(service)) throw new Error('Expected an IIIF Image API service, not a manifest');
  const id = service.id || service['@id'];
  const { width, height } = service;
  if (
    typeof id !== 'string' ||
    !id ||
    typeof width !== 'number' ||
    typeof height !== 'number' ||
    !Number.isFinite(width) ||
    !Number.isFinite(height) ||
    width <= 0 ||
    height <= 0
  ) {
    throw new Error('IIIF image service must have an id and positive width and height');
  }
  const format = options.format ?? 'jpg';
  const { base, version3, tiles, sizes, fallback } = planImageLevels(service, { format });
  const size = { width, height };
  const images: SpacialContent[] = [];
  for (const { tile, factor } of tiles)
    images.push(TiledImage.fromTile(base, size, tile, factor, service, format, false, version3));
  for (const { display, uri } of sizes) images.push(SingleImage.fromImage(uri, size, display));
  if (fallback) {
    const image = await loadImage(fallback, options);
    images.push(SingleImage.fromImage(fallback, size, { width: image.naturalWidth, height: image.naturalHeight }));
  }
  return {
    service,
    content: new CompositeResource({ id: base, ...size, images, renderOptions: options.renderOptions }),
    ...size,
  };
}

function loadImage(url: string, options: ImageResourceOptions): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    options.signal?.throwIfAborted();
    const image = new Image();
    if (options.crossOrigin) image.crossOrigin = 'anonymous';
    const cleanup = () => {
      image.onload = image.onerror = null;
      options.signal?.removeEventListener('abort', abort);
    };
    const abort = () => {
      cleanup();
      image.removeAttribute('src');
      reject(options.signal!.reason);
    };
    image.onload = () => {
      cleanup();
      if (image.naturalWidth > 0 && image.naturalHeight > 0) resolve(image);
      else reject(new Error(`Image has no usable dimensions: ${url}`));
    };
    image.onerror = () => {
      cleanup();
      reject(new Error(`Could not load image: ${url}`));
    };
    options.signal?.addEventListener('abort', abort, { once: true });
    image.src = url;
  });
}
