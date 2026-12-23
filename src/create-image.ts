import { fitImage, type ImageFitOptions } from './image-layout';
import { loadImageResource, type ImageResourceOptions, type LoadedImageResource } from './modules/iiif/image-resource';
import { SingleImage } from './spacial-content/single-image';
import { WorldObject } from './world-objects/world-object';

export type ImagePlacement = {
  id?: string;
  x?: number;
  y?: number;
  scale?: number;
  rotation?: number;
};

export type ImageDescriptor = ImagePlacement & ImageFitOptions & { src: string; width: number; height: number };
export type CreateImageOptions = ImagePlacement &
  ImageFitOptions &
  Pick<ImageResourceOptions, 'signal' | 'crossOrigin'>;

export function placeImage({ content, width, height }: LoadedImageResource, placement: ImagePlacement = {}) {
  const { id = content.id, x, y, scale, rotation } = placement;
  const object = WorldObject.createWithProps({ id, width, height, x, y, scale, rotation });
  object.appendChild(content);
  return object;
}

/** Create an unattached image immediately if its dimensions are known. */
export function createImage(input: ImageDescriptor): WorldObject;
/** Discover the intrinsic dimensions before creating the object. */
export function createImage(url: string, options?: CreateImageOptions): Promise<WorldObject>;
export function createImage(input: ImageDescriptor | string, options: CreateImageOptions = {}) {
  if (typeof input === 'string') {
    return loadImageResource(input, options).then((resource) => {
      options.signal?.throwIfAborted();
      return fittedImage(input, options, resource);
    });
  }
  return fittedImage(input.src, input);
}

function fittedImage(
  src: string,
  props: ImagePlacement & ImageFitOptions,
  intrinsic?: { width: number; height: number }
) {
  const { width, height, ...geometry } = fitImage(props, intrinsic);
  const content = new SingleImage();
  content.applyProps({ uri: src, ...geometry });
  return placeImage({ content, width, height }, props);
}
