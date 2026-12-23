import type { NavigatorOptions } from '../../viewer-controls';
import { positionHost } from '../shared/positioned-host';
import type { AtlasViewer } from '../../atlas';
import { DnaFactory } from '../../utility/precise-dna';
import { HomeNavigatorRenderer } from './home-navigator-renderer';
import { getNavigatorWorldTransform, rotatedNavigatorToWorldPoint } from './navigator-geometry';

/** Attach a draggable overview to a dedicated, borderless canvas. Detach before destroying the viewer. */
export function attachHomeNavigator(viewer: AtlasViewer, canvas: HTMLCanvasElement) {
  const { runtime, world } = viewer;
  const overview = new HomeNavigatorRenderer(canvas, {
    sharedCanvasRenderer: viewer.renderer,
    imageRequestPool: viewer.renderer.imageRequestPool,
    onRequestRender: viewer.invalidate,
  });
  const draw = runtime.registerHook('useAfterFrame', () => {
    overview.beforeFrame(world, 0, runtime.target, runtime.hookOptions);
    overview.afterFrame(world, 0, runtime.target);
    if (overview.pendingUpdate()) viewer.invalidate();
  });
  let grab: { id: number; x: number; y: number } | undefined;
  const touchAction = canvas.style.touchAction;
  canvas.style.touchAction = 'none';

  function worldPoint(event: PointerEvent) {
    const rect = canvas.getBoundingClientRect();
    if (!rect.width || !rect.height) return;
    // Use the same backing-store transform as the renderer, including letterboxing.
    const transform = getNavigatorWorldTransform(world.width, world.height, canvas.width, canvas.height);
    return rotatedNavigatorToWorldPoint(
      transform,
      ((event.clientX - rect.left) * canvas.width) / rect.width,
      ((event.clientY - rect.top) * canvas.height) / rect.height,
      runtime.viewRotation
    );
  }

  function move(event: PointerEvent) {
    if (event.pointerId !== grab?.id) return;
    const point = worldPoint(event);
    if (!point) return;
    const { width, height } = runtime.getViewport();
    const target = DnaFactory.singleBox(width, height, point.x - grab.x, point.y - grab.y);
    const [, bounded] = runtime.constrainBounds(target, { ref: true });
    runtime.setViewport({ x: bounded[1], y: bounded[2], width, height });
    runtime.updateControllerPosition();
  }

  function start(event: PointerEvent) {
    if (grab || event.button !== 0) return;
    const point = worldPoint(event);
    if (!point) return;
    event.preventDefault();
    runtime.panMomentumActive = false;
    runtime.transitionManager.stopTransition({ preserveResume: false });
    const center = runtime.getViewportCenter();
    const dx = point.x - center.x,
      dy = point.y - center.y;
    const angle = (runtime.viewRotation * Math.PI) / 180;
    const { width, height } = runtime.getViewport();
    const inside =
      Math.abs(dx * Math.cos(angle) - dy * Math.sin(angle)) <= width / 2 &&
      Math.abs(dx * Math.sin(angle) + dy * Math.cos(angle)) <= height / 2;
    grab = { id: event.pointerId, x: width / 2 + (inside ? dx : 0), y: height / 2 + (inside ? dy : 0) };
    canvas.setPointerCapture(event.pointerId);
    if (!inside) move(event);
  }
  function stop(event: PointerEvent) {
    if (grab?.id === event.pointerId) grab = undefined;
  }
  canvas.addEventListener('pointerdown', start);
  canvas.addEventListener('pointermove', move);
  canvas.addEventListener('pointerup', stop);
  canvas.addEventListener('pointercancel', stop);
  canvas.addEventListener('lostpointercapture', stop);
  return () => {
    if (grab && canvas.hasPointerCapture(grab.id)) canvas.releasePointerCapture(grab.id);
    canvas.removeEventListener('pointerdown', start);
    canvas.removeEventListener('pointermove', move);
    canvas.removeEventListener('pointerup', stop);
    canvas.removeEventListener('pointercancel', stop);
    canvas.removeEventListener('lostpointercapture', stop);
    canvas.style.touchAction = touchAction;
    draw();
    overview.reset();
  };
}

/** Mount the default inset and keep its aspect ratio in sync with the scene. */
export function mountHomeNavigator(viewer: AtlasViewer, host: HTMLElement, options: NavigatorOptions={}) {
  const canvas = host.ownerDocument.createElement('canvas');
  canvas.setAttribute('data-atlas-navigator', '');
  canvas.setAttribute('aria-label', 'Image navigator');
  canvas.style.cssText =
    'position:absolute;right:16px;bottom:16px;width:auto;max-width:min(40%,clamp(96px,22%,208px));height:auto;max-height:40%;cursor:grab;background:white;box-shadow:0 0 0 2px white,0 2px 16px #10231d47;--atlas-navigator-viewport-line-width:2';
  const {position='bottom-right',width:customWidth,idleFade=false,idleMs=800,hideAtHome=false}=options;
  if(position.startsWith('top')){ canvas.style.top='16px';canvas.style.bottom='auto'; }
  if(position.endsWith('left')){ canvas.style.left='16px';canvas.style.right='auto'; }
  if(customWidth){canvas.style.width=customWidth+'px';canvas.style.maxWidth='40%';}
  let timer:ReturnType<typeof setTimeout>|undefined;
  const fade=()=>{
    if(!idleFade)return;
    clearTimeout(timer);
    canvas.style.opacity='1';
    timer=setTimeout(()=>{canvas.style.opacity='0.35'},idleMs);
  };
  if(idleFade){
    canvas.style.transition='opacity 180ms';
    canvas.addEventListener('pointermove',fade);
    fade();
  }
  const unsubscribe=idleFade?viewer.runtime.addViewportChangeListener(fade):undefined;
  const resize = () => {
    const { width, height } = viewer.world;
    canvas.hidden = !(width > 0 && height > 0) || (hideAtHome && viewer.runtime.isViewportAtHomeZoomLevel());
    if (canvas.hidden) return;
    const scale = 416 / Math.max(width, height);
    const w = Math.max(1, Math.round(width * scale));
    const h = Math.max(1, Math.round(height * scale));
    if (canvas.width !== w || canvas.height !== h) {
      canvas.width = w;
      canvas.height = h;
    }
  };
  resize();
  const unwatch = viewer.runtime.registerHook('useAfterFrame', resize);
  const release = positionHost(host);
  const cleanup = () => {
    clearTimeout(timer);
    unsubscribe?.();
    canvas.removeEventListener('pointermove',fade);
    unwatch();
    canvas.remove();
    release();
  };
  try {
    host.appendChild(canvas);
    const detach = attachHomeNavigator(viewer, canvas);
    return () => {
      detach();
      cleanup();
    };
  } catch (error) {
    cleanup();
    throw error;
  }
}
