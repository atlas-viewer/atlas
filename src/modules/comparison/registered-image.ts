import { WarpedImage, type WarpedImageProps } from '../../spacial-content/warped-image';
import { AtlasContainer } from '../../world-objects/container';
import { createImageRegistration, type ImageRegistrationPoint } from '../maps/warped/transformer';
import { loadImageResource, type ImageResourceOptions } from '../iiif/image-resource';

type Size = { width: number; height: number };
export type ComparisonImage = Size & { src: string; id?: string };
export type ComparisonSource = string | ComparisonImage;
export type ImageAlignment = 'registered' | 'contain' | 'stretch' | 'native';
export type RegistrationOptions = {
  /** Corresponding pixels from the second image to the first. */
  registration?: readonly ImageRegistrationPoint[];
  /** Defaults to registered with landmarks, otherwise contain. */
  alignment?: ImageAlignment;
};
export type RegisteredImageOptions = ComparisonImage & RegistrationOptions & { frame?: Size };

export async function resolveComparisonImage(
  input: ComparisonSource,
  options: ImageResourceOptions
): Promise<ComparisonImage> {
  options.signal?.throwIfAborted();
  if (typeof input !== 'string') return input;
  const { width, height } = await loadImageResource(input, options);
  return { src: input, width, height };
}

function transform({
  width,
  height,
  frame,
  registration,
  alignment = registration ? 'registered' : 'contain',
}: RegisteredImageOptions) {
  const targetWidth = frame?.width ?? width;
  const targetHeight = frame?.height ?? height;
  if (![width, height, targetWidth, targetHeight].every((n) => Number.isFinite(n) && n > 0)) {
    throw new RangeError('Image and frame dimensions must be positive and finite');
  }
  if (alignment === 'registered') {
    if (!registration) throw new Error('Registered alignment requires registration points');
    return createImageRegistration(registration);
  }
  // Native pixels share the frame's top-left origin. Contain centers the fitted image.
  const scale = Math.min(targetWidth / width, targetHeight / height);
  const w = alignment === 'contain' ? width * scale : alignment === 'stretch' ? targetWidth : width;
  const h = alignment === 'contain' ? height * scale : alignment === 'stretch' ? targetHeight : height;
  const x = alignment === 'native' ? 0 : (targetWidth - w) / 2;
  const y = alignment === 'native' ? 0 : (targetHeight - h) / 2;
  return createImageRegistration([
    { source: [0, 0], target: [x, y] },
    { source: [width, 0], target: [x + w, y] },
    { source: [0, height], target: [x, y + h] },
  ]);
}

export function registeredImageProps(options: RegisteredImageOptions): WarpedImageProps {
  const { width, height, src } = options;
  return {
    imageWidth: width,
    imageHeight: height,
    tiles: [{ url: src, x1: 0, y1: 0, x2: width, y2: height }],
    ...transform(options),
  };
}

/** A clipped scene object. Changing alignment preserves its identity, pixels and frame. */
export function createRegisteredImage(options: RegisteredImageOptions) {
  const { width, height } = options.frame ?? options;
  const image = new WarpedImage(registeredImageProps(options));
  const object = new AtlasContainer({ id: options.id ?? options.src, width, height, clip: true });
  object.appendChild(image);
  return Object.assign(object, {
    setAlignment(alignment: ImageAlignment) {
      image.setTransform(transform({ ...options, alignment }));
    },
  });
}
