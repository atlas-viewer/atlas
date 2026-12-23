/**
 * Lightweight 2D Canvas entry point for Atlas.
 *
 * Excludes WebGLRenderer, StaticRenderer, DevTools,
 * Comparison, and Map/Warped layers so standard IIIF deep-zoom viewers stay lean.
 */
export * from './events';
export * from './modules/browser-event-manager/browser-event-manager';
export * from './modules/canvas-renderer/canvas-renderer';
export * from './modules/composite-renderer/composite-renderer';
export * from './modules/iiif';
export * from './modules/iiif/image-resource';
export * from './modules/navigator-renderer/home-navigator-renderer';
export * from './modules/navigator-renderer/navigator-geometry';
export * from './modules/overlay-renderer/overlay-renderer';
export * from './modules/popmotion-controller/popmotion-controller';
export * from './modules/react-reconciler/Atlas';
export * from './modules/react-reconciler/components/AtlasAuto';
export { AtlasContext, BoundsContext } from './modules/react-reconciler/components/AtlasContext';
export * from './modules/react-reconciler/components/AtlasWithReconciler';
export * from './modules/react-reconciler/components/BoxDraw';
export * from './modules/react-reconciler/components/Container';
export * from './modules/react-reconciler/components/HTMLPortal';
export * from './modules/react-reconciler/components/AtlasImage';
export * from './modules/react-reconciler/components/ImageService';
export * from './modules/react-reconciler/components/RegionHighlight';
export * from './modules/react-reconciler/components/ResizeWorldItem';
export * from './modules/react-reconciler/components/TextLabel';
export * from './modules/react-reconciler/components/TileSet';
export * from './modules/react-reconciler/hooks/use-after-frame';
export * from './modules/react-reconciler/hooks/use-after-paint';
export * from './modules/react-reconciler/hooks/use-atlas';
export * from './modules/react-reconciler/hooks/use-atlas-image';
export * from './modules/react-reconciler/hooks/use-before-frame';
export * from './modules/react-reconciler/hooks/use-canvas';
export * from './modules/react-reconciler/hooks/use-controlled-annotation-list';
export * from './modules/react-reconciler/hooks/use-frame';
export * from './modules/react-reconciler/hooks/use-mode';
export * from './modules/react-reconciler/hooks/use-preset';
export * from './modules/react-reconciler/hooks/use-resize-world-item';
export * from './modules/react-reconciler/hooks/use-runtime';
export * from './modules/react-reconciler/hooks/use-world-event';
export * from './modules/react-reconciler/hooks/use-zone-runtime-state';
export * from './modules/react-reconciler/presets/_types';
export * from './modules/react-reconciler/presets/canvas-preset';
export * from './modules/react-reconciler/presets/registry';
export * from './modules/react-reconciler/reconciler';
export * from './modules/react-reconciler/types';
export * from './objects/box';
export * from './objects/geometry';
export * from './objects/text';
export * from './objects/text-label';
export * from './renderer/renderer';
export * from './renderer/runtime';
export * from './spacial-content/composite-resource';
export * from './spacial-content/image-texture';
export * from './spacial-content/single-image';
export * from './spacial-content/tiled-image';
export * from './types';
export * from './utility/easing-functions';
export * from './utility/merge-styles';
export * from './world';
export * from './world-objects/world-object';
export * from './world-objects/zone';

export { ImageResourceStore, type ImageResourceStoreOptions } from './modules/shared/image-resource-store';

export { useCamera, useCameraState, useCameraTour, type CameraHandle } from './modules/react-reconciler/hooks/use-camera';
export { HomeInset, type HomeInsetProps } from './modules/react-reconciler/components/HomeInset';
export { ScrollTour, useTourState, type ScrollTourProps } from './modules/react-reconciler/components/ScrollTour';
export { ImageLayout, type ImageLayoutProps } from './modules/react-reconciler/components/ImageLayout';
export { AnnotationPopup, type AnnotationPopupProps, HtmlAnchor, type HtmlAnchorProps } from './modules/react-reconciler/components/AnnotationPopup';
export * from './modules/react-reconciler/components/AnnotationEditor';
export type { RendererChoice, RendererStatus } from './diagnostics';

export * from './modules/react-reconciler/components/Marker';
export * from './modules/react-reconciler/components/Path';
export type { CameraTour, CameraStop, TourChapter, TourOptions, TourPlayback, TourState } from './camera-tour';
