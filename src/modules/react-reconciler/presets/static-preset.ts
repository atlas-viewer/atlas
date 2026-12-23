import { Runtime } from '../../../renderer/runtime';
import { World } from '../../../world';
import { BrowserEventManager } from '../../browser-event-manager/browser-event-manager';
import { CompositeRenderer } from '../../composite-renderer/composite-renderer';
import { OverlayRenderer } from '../../overlay-renderer/overlay-renderer';
import { popmotionController } from '../../popmotion-controller/popmotion-controller';
import { StaticRenderer } from '../../static-renderer/static-renderer';
import { unmountComponentAtNode } from '../reconciler';
import type { Preset, PresetArgs } from './_types';

export type StaticPresetName = 'static-preset';

export type StaticPresetOptions = {
  /** @deprecated Popmotion is the default controller. */
  interactionMode?: 'popmotion';
  controllerConfig?: any;
  interactive?: boolean;
};

export function staticPreset({
  interactive = false,
  runtimeOptions,
  viewport,
  forceRefresh,
  containerElement,
  overlayElement,
  controllerConfig,
  onImageError,
}: PresetArgs & StaticPresetOptions): Preset {
  if (!containerElement) {
    throw new Error('Invalid container');
  }
  containerElement.style.userSelect = 'none';

  const controller = interactive
    ? popmotionController({
        minZoomFactor: 0.5,
        maxZoomFactor: 3,
        enableClickToZoom: false,
        parentElement: containerElement,
        ...(controllerConfig || {}),
      })
    : undefined;

  const staticRenderer = new StaticRenderer(containerElement, {
    onImageError,
    background: 'transparent',
    addPart: false,
    setDraggableFalse: false,
    imageClass: 'atlas-static-image',
  });
  const renderer = overlayElement
    ? new CompositeRenderer([
        staticRenderer,
        new OverlayRenderer(overlayElement, {
          box: true,
          text: true,
          triggerResize: forceRefresh,
        }),
      ])
    : staticRenderer;

  const runtime = new Runtime(
    renderer,
    new World(1024, 1024),
    viewport,
    controller ? [controller] : [],
    runtimeOptions
  );

  const em = new BrowserEventManager(containerElement, runtime, { preventWheelDefault: interactive });

  return {
    name: 'static-preset',
    em,
    runtime,
    renderer,
    controller,
    container: containerElement,
    overlay: overlayElement,
    unmount() {
      runtime.comparison?.destroy();
      unmountComponentAtNode(runtime);
      runtime.dispose();
      if (em) {
        em.stop();
      }
    },
  };
}
