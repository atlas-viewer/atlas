/** Scene construction without a viewer, render loop, DOM bindings or React. */
export { World } from './world';
export { WorldObject } from './world-objects/world-object';
export { AtlasContainer, type ContainerProps } from './world-objects/container';
export { SingleImage } from './spacial-content/single-image';
export { Box, type BoxProps } from './objects/box';
export { Geometry, type GeometryProps, type GeometryStyle } from './objects/geometry';
export { createImage, type ImageDescriptor } from './create-image';
export { sceneBounds, type FitTarget } from './core/scene-bounds';
export { layoutImages, type ImageLayoutOptions, type ImageFitOptions } from './image-layout';
export { createSceneGeometry, type VisibleRegion } from './core/scene-geometry';
