import { registerExtendedAtlasElements } from './modules/react-reconciler/register-extended';
import { registerDefaultPresets } from './modules/react-reconciler/presets';

// Keep these calls in the package entry. Bundlers can prune side-effect-only imports of shared chunks.
registerExtendedAtlasElements();
registerDefaultPresets();
export * from './modules/react-reconciler/components/Comparison';
export * from './modules/react-reconciler/components/ComparisonDivider';
export * from './modules/react-reconciler/hooks/use-comparison';
export type {
  ComparisonController,
  ComparisonOptions,
  ComparisonState,
  ComparisonTarget,
} from './modules/comparison/comparison';
export type { ComparisonSplit } from './modules/comparison/geometry';
// Scene rendering with React, without React DOM. The host owns the DOM shell.
export * from './standalone';
export * from './events';
export * from './modules/overlay-renderer/overlay-renderer';
export * from './modules/static-renderer/static-renderer';
export * from './objects/box';
export * from './objects/geometry';
export * from './objects/text';
export * from './objects/text-label';
export * from './utility/easing-functions';
export * from './utility/merge-styles';
export { AtlasContext, BoundsContext } from './modules/react-reconciler/components/AtlasContext';
export {
  AnnotationPopup,
  type AnnotationPopupProps,
  HtmlAnchor,
  type HtmlAnchorProps,
} from './modules/react-reconciler/components/AnnotationPopup';
export * from './modules/react-reconciler/components/AtlasImage';
export * from './modules/react-reconciler/components/ImageService';
export * from './modules/react-reconciler/components/MapAttribution';
export * from './modules/react-reconciler/components/MapGeoJSON';
export * from './modules/react-reconciler/components/MapObject';
export * from './modules/react-reconciler/components/MapTileLayer';
export * from './modules/react-reconciler/components/MapWarpedImage';
export * from './modules/react-reconciler/components/WarpedMapLayer';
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
export * from './modules/react-reconciler/hooks/use-map-geojson';
export * from './modules/react-reconciler/hooks/use-map-projection';
export * from './modules/react-reconciler/hooks/use-map-viewport-scale';
export * from './modules/react-reconciler/hooks/use-mode';
export * from './modules/react-reconciler/hooks/use-resize-world-item';
export * from './modules/react-reconciler/hooks/use-runtime';
export * from './modules/react-reconciler/hooks/use-world-event';
export * from './modules/react-reconciler/hooks/use-zone-runtime-state';
export * from './modules/react-reconciler/presets/_types';
export * from './modules/react-reconciler/presets/default-preset';
export * from './modules/react-reconciler/presets/index';
export * from './modules/react-reconciler/presets/static-preset';
export * from './modules/react-reconciler/reconciler';
export * from './modules/react-reconciler/types';
export * from './modules/react-reconciler/utility/can-drag';

export { useCamera, useCameraState, useCameraTour, useTourState, type CameraHandle } from './modules/react-reconciler/hooks/use-camera';
export { HomeInset, type HomeInsetProps } from './modules/react-reconciler/components/HomeInset';
export { ImageLayout, type ImageLayoutProps } from './modules/react-reconciler/components/ImageLayout';
export * from './modules/react-reconciler/components/AnnotationEditor';
export * from './modules/react-reconciler/components/MapScaleBar';
export * from './modules/react-reconciler/components/AllmapsLayer';
export * from './modules/react-reconciler/hooks/use-allmaps';
export type { RendererChoice, RendererStatus } from './diagnostics';

export * from './modules/react-reconciler/components/Marker';
export * from './modules/react-reconciler/components/Path';
export type { CameraTour, CameraStop, TourChapter, TourOptions, TourPlayback, TourState } from './camera-tour';
