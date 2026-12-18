import { atlas, type AtlasImageOptions } from './atlas';
import { createImage } from './create-image';
import { World } from './world';
import { createComparison, type ComparisonOptions, type DividerOptions } from './modules/comparison/comparison';
import {
  createRegisteredImage,
  resolveComparisonImage,
  type ComparisonSource,
  type RegistrationOptions,
} from './modules/comparison/registered-image';

export * from './modules/comparison';
export {
  createRegisteredImage,
  type ComparisonImage,
  type ComparisonSource,
  type ImageAlignment,
  type RegistrationOptions,
  type RegisteredImageOptions,
} from './modules/comparison/registered-image';

export type ImageComparisonOptions = Omit<ComparisonOptions, 'first' | 'second'> &
  DividerOptions &
  RegistrationOptions & {
    first: ComparisonSource;
    second: ComparisonSource;
  };

/** Compare two images in the pixel coordinates of the first. Destroy the viewer to release the divider. */
export async function compareImages(element: HTMLElement, options: AtlasImageOptions & ImageComparisonOptions) {
  const controller = new AbortController();
  const signal = options.signal ? AbortSignal.any([controller.signal, options.signal]) : controller.signal;
  const load = (source: ComparisonSource) =>
    resolveComparisonImage(source, { signal, crossOrigin: options.rendererOptions?.crossOrigin });
  const [frame, scan] = await Promise.all([load(options.first), load(options.second)]).catch((error) => {
    controller.abort();
    throw error;
  });
  signal.throwIfAborted();
  const world = new World();
  const first = createImage(frame);
  const second = createRegisteredImage({
    ...scan,
    frame,
    registration: options.registration,
    alignment: options.alignment,
  });
  world.appendChild(first);
  world.appendChild(second);
  const viewer = atlas(element, { ...options, world });
  try {
    const comparison = createComparison(viewer, {
      ...options,
      divider: options.divider ?? true,
      first: { objects: [first] },
      second: { objects: [second] },
    });
    return Object.assign(viewer, {
      first,
      second,
      comparison: Object.assign(comparison, { setAlignment: second.setAlignment }),
    });
  } catch (error) {
    viewer.destroy();
    throw error;
  }
}
