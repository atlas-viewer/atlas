import type { Projection } from './types';
import type { Runtime } from './renderer/runtime';
import { createCamera } from './viewport-camera';

export type InitialView =
  | { region: Projection; padding?: Runtime['homePaddingPx'] }
  | { zoom: number; origin?: { x: number; y: number } };
export type KeyboardOptions = { zoomStep?: number; panStep?: number };
export type NavigatorOptions = {
  position?: 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right';
  width?: number;
  idleFade?: boolean;
  idleMs?: number;
  hideAtHome?: boolean;
};

export function applyInitialView(runtime: Runtime, initial?: InitialView) {
  if (!initial) return;
  const camera = createCamera(runtime);
  const apply = () => {
    if (!runtime.world.width || !runtime.world.height) return false;
    if ('region' in initial) camera.fit(initial.region, { padding: initial.padding, transition: { duration: 0 } });
    else camera.zoomBy(initial.zoom, initial.origin, { duration: 0 });
    return true;
  };
  if (!apply()) {
    const remove = runtime.registerHook(
      'useBeforeFrame',
      () => {
        if (apply()) remove();
      },
      { continuous: false }
    );
  }
}

export function bindKeyboard(node: HTMLElement, runtime: Runtime, options: boolean | KeyboardOptions = true) {
  if (!options) return;
  const { zoomStep = 1.4, panStep = 64 } = options === true ? {} : options;
  const camera = createCamera(runtime);
  function key(e: KeyboardEvent) {
    if (e.target !== node || e.defaultPrevented || e.ctrlKey || e.metaKey || e.altKey || runtime.mode !== 'explore')
      return;
    const instant = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    switch (e.key) {
      case '+':
      case '=':
      case '-':
        camera.zoomBy(e.key === '-' ? 1 / zoomStep : zoomStep, undefined, { duration: instant ? 0 : 320 });
        break;
      case 'Home':
      case '0':
        camera.home({ duration: instant ? 0 : 600 });
        break;
      case 'ArrowLeft':
        camera.panBy(-panStep, 0);
        break;
      case 'ArrowRight':
        camera.panBy(panStep, 0);
        break;
      case 'ArrowUp':
        camera.panBy(0, -panStep);
        break;
      case 'ArrowDown':
        camera.panBy(0, panStep);
        break;
      default:
        return;
    }
    e.preventDefault();
  }
  node.addEventListener('keydown', key);
  return () => node.removeEventListener('keydown', key);
}
