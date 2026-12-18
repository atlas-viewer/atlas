import { registerExtendedAtlasElements } from './modules/react-reconciler/register-extended';
import { registerDefaultPresets } from './modules/react-reconciler/presets';

// Keep these calls in the package entry. Bundlers can prune side-effect-only imports of shared chunks.
registerExtendedAtlasElements();
registerDefaultPresets();
export * from './modules/comparison';
export * from './atlas';
export * from './events';
export * from './modules/browser-event-manager/browser-event-manager';
export * from './modules/canvas-renderer/canvas-renderer';
export * from './modules/composite-renderer/composite-renderer';
export * from './modules/debug-renderer/debug-renderer';
export * from './modules/grid-builder/grid-builder';
export * from './modules/iiif';
export * from './modules/maps';
export * from './modules/navigator-renderer/navigator-geometry';
export * from './modules/navigator-renderer/home-navigator-renderer';
export * from './modules/overlay-renderer/overlay-renderer';
export * from './modules/popmotion-controller/popmotion-controller';
export * from './modules/react-reconciler';
export * from './modules/react-reconciler/components/DevTools';
export * from './modules/static-renderer/static-renderer';
export * from './modules/webgl-renderer/webgl-renderer';
export * from './objects/box';
export * from './objects/geometry';
export * from './objects/text';
export * from './objects/text-label';
export * from './renderer/renderer';
export * from './renderer/runtime';
export * from './spacial-content/index';
export * from './types';
export * from './utility/easing-functions';
export * from './utility/merge-styles';
export * from './world';
export * from './world-objects/index';

export * from './modules/iiif/image-resource';

export { ImageResourceStore, type ImageResourceStoreOptions } from './modules/shared/image-resource-store';

export * from './popup';
export type { RendererChoice, RendererStatus } from './diagnostics';
