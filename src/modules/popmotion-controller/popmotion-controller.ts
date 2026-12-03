import { compose, DnaFactory, dna, scaleAtOrigin, transform, translate } from '../../utility/precise-dna';
/** @ts-expect-error */
import normalizeWheel from 'normalize-wheel';
import type { RuntimeController } from '../../types';
import { easingFunctions } from '../../utility/easing-functions';
import { rotatePoint } from '../../world-objects/world-object';
import { distance } from '../../utils';
import type { PendingTransition } from '../transition-manager/transition-manager';
import type { Strand } from '../../utility/precise-dna';
import { createElasticZoom, type ElasticZoomOptions } from './elastic-zoom';

export { defaultElasticZoomOptions, type ElasticZoomOptions } from './elastic-zoom';

const INTENT_PAN = 'pan';
const INTENT_SCROLL = 'scroll';
const INTENT_GESTURE = 'gesture';

export type PopmotionControllerConfig = {
  zoomOutFactor?: number;
  zoomInFactor?: number;
  maxZoomFactor?: number;
  minZoomFactor?: number;
  zoomDuration?: number;
  zoomClamp?: number;
  zoomWheelConstant?: number;
  panBounceStiffness?: number;
  panBounceDamping?: number;
  panTimeConstant?: number;
  panPower?: number;
  /**
   * Enable inertial momentum when releasing from pan.
   */
  enablePanMomentum?: boolean;
  /**
   * Pan momentum intensity multiplier. 1 is the default "Apple-like" feel.
   */
  panMomentumStrength?: number;
  nudgeDistance?: number;
  panPadding?: number;
  devicePixelRatio?: number;
  enableWheel?: boolean;
  /**
   * Touch: zoom past a limit elastically, ease back to centre below fit and settle on release,
   * with rubber band edges for drags. Wheel, trackpad and mouse keep their usual curves;
   * zooming out retraces the path zooming in under the cursor would take. Pass an object to tune it; it is read live.
   * Off by default.
   * Not supported by the pdf-scroll-zone controller.
   */
  elasticZoom?: boolean | ElasticZoomOptions;
  /** Enable unified two-finger pan, zoom and rotation around the fingers' midpoint. Defaults to true. */
  enableTouchRotation?: boolean;
  /** Snap to the nearest degree interval on touch release. Defaults to 90; 0 disables snapping. */
  touchRotationSnap?: number;
  /** Degrees of two-finger rotation required before rotation starts. Defaults to 15; 0 starts immediately. */
  touchRotationThreshold?: number;
  enableClickToZoom?: boolean;
  enableDoubleClickZoom?: boolean;
  enableDoubleTapZoom?: boolean;
  enableHoldToHome?: boolean;
  ignoreSingleFingerTouch?: boolean;
  /** Keep one finger for the sketch tool; two or more fingers navigate. Defaults to none. */
  sketchTouchNavigation?: 'two-finger' | 'none';
  enablePanOnWait?: boolean;
  requireMetaKeyForWheelZoom?: boolean;
  wheelInExploreModeOnly?: boolean;
  holdToHomeDelayMs?: number;
  holdToHomeMoveTolerancePx?: number;
  panOnWaitDelay?: number;
  parentElement?: HTMLElement | null;
  onPanInSketchMode?: () => void;
};

export const defaultConfig: Required<PopmotionControllerConfig> = {
  // Zoom options
  zoomOutFactor: 0.8,
  zoomInFactor: 1.25,
  maxZoomFactor: 1,
  minZoomFactor: 0.05,
  zoomDuration: 300,
  zoomWheelConstant: 20, // 30 = OSD
  // zoomWheelConstant: 15, // 15 = fast
  // zoomWheelConstant: 18,
  zoomClamp: 0.6,
  // Pan options.
  panBounceStiffness: 120,
  panBounceDamping: 15,
  panTimeConstant: 325,
  panPower: 0.1,
  enablePanMomentum: true,
  panMomentumStrength: 1,
  nudgeDistance: 100,
  panPadding: 0,
  devicePixelRatio: 1,
  // Flags
  enableWheel: true,
  elasticZoom: false,
  enableTouchRotation: true,
  touchRotationSnap: 90,
  touchRotationThreshold: 15,
  enableClickToZoom: false,
  enableDoubleClickZoom: true,
  enableDoubleTapZoom: true,
  enableHoldToHome: true,
  ignoreSingleFingerTouch: false,
  sketchTouchNavigation: 'none',
  enablePanOnWait: false,
  requireMetaKeyForWheelZoom: false,
  wheelInExploreModeOnly: false,
  holdToHomeDelayMs: 1000,
  holdToHomeMoveTolerancePx: 12,
  panOnWaitDelay: 40,
  onPanInSketchMode: () => {
    // no-op
  },
  parentElement: null,
};

export const popmotionController = (config: PopmotionControllerConfig = {}): RuntimeController => {
  if (config.touchRotationSnap !== undefined &&
      (!Number.isFinite(config.touchRotationSnap) || config.touchRotationSnap < 0 || config.touchRotationSnap > 360)) {
    throw new RangeError('touchRotationSnap must be between 0 and 360 degrees');
  }
  if (config.touchRotationThreshold !== undefined &&
      (!Number.isFinite(config.touchRotationThreshold) || config.touchRotationThreshold < 0 || config.touchRotationThreshold > 360)) {
    throw new RangeError('touchRotationThreshold must be between 0 and 360 degrees');
  }
  return {
    start: (runtime) => {
      const {
        zoomWheelConstant,
        enableWheel,
        enableTouchRotation,
        touchRotationSnap,
        touchRotationThreshold,
        enableClickToZoom,
        enableDoubleClickZoom,
        enableDoubleTapZoom,
        enableHoldToHome,
        ignoreSingleFingerTouch,
        sketchTouchNavigation,
        enablePanOnWait,
        panOnWaitDelay,
        parentElement,
        requireMetaKeyForWheelZoom,
        wheelInExploreModeOnly,
        holdToHomeDelayMs,
        holdToHomeMoveTolerancePx,
        enablePanMomentum,
        panMomentumStrength,
        panBounceStiffness,
        panBounceDamping,
        panTimeConstant,
        panPadding,
        elasticZoom,
      } = {
        ...defaultConfig,
        ...config,
      };

      const elastic = elasticZoom
        ? createElasticZoom(runtime, {
            options: typeof elasticZoom === 'object' ? () => elasticZoom : {},
            enableMomentum: enablePanMomentum,
            momentumStrength: panMomentumStrength,
            momentumTimeConstant: panTimeConstant,
          })
        : undefined;
      if (elastic) runtime.fitMinZoomToHome = true;
      let touching = false;
      /** The current press came from a finger, so elastic zoom is driving it. */
      let elasticPress = false;
      /** A click stopped elastic motion, which may need finishing when it lifts. */
      let interruptedElastic = false;
      /** Zoom points sent by the wheel, with where the cursor was on screen. */
      const wheelPoints = new WeakMap<object, { x: number; y: number }>();
      let gestureScale: number | undefined;
      /**
       * A correction which moves further than this, in pixels, gets its own gentler ease, while the
       * zoom keeps its usual one. It only happens when content was left well off centre, as a low
       * visibility ratio allows.
       */
      const LARGE_RECENTRE_PX = 40;
      const LARGE_RECENTRE = { duration: 350, easing: easingFunctions.easeOutQuart };
      let lastTouchAt = -Infinity;

      /** Client coordinates relative to the viewer. */
      function screenPoint(clientX: number, clientY: number) {
        const bounds = runtime.getRendererScreenPosition();
        return { x: clientX - (bounds?.x ?? 0), y: clientY - (bounds?.y ?? 0) };
      }

      runtime.touchRotationEnabled = enableTouchRotation;
      runtime.sketchTouchNavigation = sketchTouchNavigation;
      let sketchGestureSequence = false;
      const canPan = () => runtime.mode === 'explore' || (runtime.mode === 'sketch' && runtime.sketchPanOverride);
      const canGesture = () => canPan() || (runtime.mode === 'sketch' && sketchTouchNavigation === 'two-finger');

      const state = {
        pointerStart: { x: 0, y: 0 },
        isPressing: false,
        mousemoveBuffer: dna(5),
        multiTouch: {
          distance: 0,
        },
        hasMovedSincePress: false,
      };
      const panSamples: Array<{ x: number; y: number; t: number }> = [];
      const momentum = {
        active: false,
        vx: 0,
        vy: 0,
      };
      let rotationGesture: {
        ids: number[];
        target: ReturnType<typeof dna>;
        origin: { x: number; y: number };
        distance: number;
        angle: number;
        pendingAngle: number;
        rotating: boolean;
        catchupAngle: number;
        catchupElapsed: number;
        scale: number;
      } | undefined;
      let lastGestureTarget: any = null;
      let lastGestureOrigin: { x: number; y: number } | undefined;
      let lastTapAt = 0;
      let lastTapPoint: { x: number; y: number } | undefined;
      let currentTapPoint: { x: number; y: number } | undefined;
      let lastMouseClickAt = 0;
      let lastMouseClickPoint: { x: number; y: number } | undefined;
      let holdToHomeTimer: number | null = null;
      let holdToHomePending = false;
      let holdToHomeConsumed = false;
      let holdToHomeClientX = 0;
      let holdToHomeClientY = 0;
      const MIN_MOMENTUM_SPEED_PX_PER_MS = 0.08;
      const MOMENTUM_STOP_SPEED_PX_PER_MS = 0.02;
      const MOMENTUM_SAMPLE_WINDOW_MS = 80;
      const MOMENTUM_SAMPLE_MAX_AGE_MS = 140;
      // If the pointer hasn't moved for this long before release, treat it as a
      // deliberate placement rather than a flick and don't start momentum.
      const MOMENTUM_REST_TIMEOUT_MS = 60;
      // Minimum travel (in screen px) across the velocity window required to
      // start momentum. Prevents tiny/noisy movements from flinging the view.
      const MIN_MOMENTUM_TRAVEL_PX = 5;
      const DOUBLE_TAP_INTERVAL_MS = 350;
      const DOUBLE_TAP_DISTANCE_PX = 100;
      const MAX_TAP_DURATION_MS = 250;
      const DOUBLE_TAP_HOME_ZOOM_TOLERANCE = 0.1;
      const DOUBLE_TAP_TRANSITION_DURATION_MS = 500;
      const TOUCH_ROTATION_CATCHUP_MS = 150;

      function clearPanSamples() {
        panSamples.length = 0;
      }

      function recordPanSample(x: number, y: number) {
        const t = performance.now();
        const last = panSamples[panSamples.length - 1];
        if (last && last.x === x && last.y === y) {
          last.t = t;
          return;
        }
        panSamples.push({ x, y, t });
        while (panSamples.length > 1 && t - panSamples[0].t > MOMENTUM_SAMPLE_MAX_AGE_MS) {
          panSamples.shift();
        }
      }

      function stopPanMomentum() {
        momentum.active = false;
        momentum.vx = 0;
        momentum.vy = 0;
        runtime.panMomentumActive = false;
      }

      function clearGestureState() {
        rotationGesture = undefined;
        lastGestureTarget = null;
        lastGestureOrigin = undefined;
      }

      function clearMouseClickState() {
        lastMouseClickAt = 0;
        lastMouseClickPoint = undefined;
      }

      function clearHoldToHomeIntent() {
        if (holdToHomePending || holdToHomeConsumed) {
          setDataAttribute(undefined);
        }
      }

      function clearHoldToHomeTimer() {
        if (holdToHomeTimer !== null) {
          window.clearTimeout(holdToHomeTimer);
          holdToHomeTimer = null;
        }
      }

      function resetHoldToHomeState() {
        clearHoldToHomeTimer();
        clearHoldToHomeIntent();
        holdToHomePending = false;
        holdToHomeConsumed = false;
      }

      function maybeHandleDoubleClick(point?: { x: number; y: number }) {
        if (!enableDoubleClickZoom || runtime.mode !== 'explore' || state.hasMovedSincePress || !point) {
          clearMouseClickState();
          return false;
        }

        const now = performance.now();
        const isDoubleClick =
          lastMouseClickPoint &&
          lastMouseClickAt > 0 &&
          now - lastMouseClickAt <= DOUBLE_TAP_INTERVAL_MS &&
          distance(lastMouseClickPoint, point) <= DOUBLE_TAP_DISTANCE_PX;

        lastMouseClickAt = now;
        lastMouseClickPoint = { ...point };

        if (!isDoubleClick) {
          return false;
        }

        runtime.world.zoomIn(point);
        clearMouseClickState();
        return true;
      }

      function armHoldToHome(clientX: number, clientY: number) {
        if (!enableHoldToHome || runtime.mode !== 'explore') {
          holdToHomeConsumed = false;
          return;
        }

        clearHoldToHomeTimer();
        holdToHomePending = true;
        holdToHomeConsumed = false;
        holdToHomeClientX = clientX;
        holdToHomeClientY = clientY;
        setDataAttribute('hold-home');

        holdToHomeTimer = window.setTimeout(() => {
          holdToHomeTimer = null;
          if (!holdToHomePending || runtime.mode !== 'explore' || !state.isPressing) {
            resetHoldToHomeState();
            return;
          }

          holdToHomePending = false;
          holdToHomeConsumed = true;
          stopPanMomentum();
          clearPanSamples();
          clearGestureState();
          runtime.transitionManager.stopTransition();
          state.isPressing = false;
          state.hasMovedSincePress = false;
          clearMouseClickState();
          intent = '';
          touchStartTime = 0;
          currentTapPoint = undefined;
          setDataAttribute('hold-home');
          setDataAttribute(undefined, 'notice');
          runtime.world.goHome();
        }, holdToHomeDelayMs);
      }

      function shouldSuppressPanForHoldToHome(clientX: number, clientY: number) {
        if (holdToHomeConsumed) {
          return true;
        }
        if (!holdToHomePending) {
          return false;
        }
        if (runtime.mode !== 'explore') {
          resetHoldToHomeState();
          return false;
        }
        if (Math.hypot(clientX - holdToHomeClientX, clientY - holdToHomeClientY) <= holdToHomeMoveTolerancePx) {
          return true;
        }
        clearHoldToHomeTimer();
        clearHoldToHomeIntent();
        holdToHomePending = false;
        return false;
      }

      function maybeHandleDoubleTap() {
        if (!enableDoubleTapZoom || runtime.mode !== 'explore' || state.hasMovedSincePress || !currentTapPoint) {
          return false;
        }

        const now = performance.now();
        if (touchStartTime && now - touchStartTime > MAX_TAP_DURATION_MS) {
          return false;
        }

        const isDoubleTap =
          lastTapPoint &&
          lastTapAt > 0 &&
          now - lastTapAt <= DOUBLE_TAP_INTERVAL_MS &&
          distance(lastTapPoint, currentTapPoint) <= DOUBLE_TAP_DISTANCE_PX;

        lastTapAt = now;
        lastTapPoint = { ...currentTapPoint };

        if (!isDoubleTap) {
          return false;
        }

        const target = runtime.isViewportAtHomeZoomLevel({ tolerance: DOUBLE_TAP_HOME_ZOOM_TOLERANCE })
          ? runtime.getHomeTarget({ cover: true })
          : runtime.getHomeTarget();
        elastic?.cancel();
        runtime.transitionManager.goToRegion(target, {
          transition: {
            duration: DOUBLE_TAP_TRANSITION_DURATION_MS,
            easing: easingFunctions.easeInOutQuad,
          },
        });
        lastTapAt = 0;
        lastTapPoint = undefined;
        return true;
      }

      function stepConstrainedMomentumAxis(current: number, velocity: number, deltaMs: number, boundary: number) {
        const deltaSec = Math.min(deltaMs, 32) / 1000;
        const velocityPerSec = velocity * 1000;
        const projected = current + velocityPerSec * deltaSec;
        const displacement = projected - boundary;
        const acceleration = -panBounceStiffness * displacement - panBounceDamping * velocityPerSec;
        const nextVelocityPerSec = velocityPerSec + acceleration * deltaSec;
        const nextPosition = projected + 0.5 * acceleration * deltaSec * deltaSec;
        return {
          position: nextPosition,
          velocity: nextVelocityPerSec / 1000,
        };
      }

      function applyPanTransition(toTarget: any) {
        runtime.transitionManager.customTransition((pendingTransition) => {
          pendingTransition.from = dna(runtime.target);
          pendingTransition.to = toTarget;
          pendingTransition.elapsed_time = 0;
          pendingTransition.total_time = 0;
          pendingTransition.timingFunction = easingFunctions.easeInOutExpo;
          pendingTransition.done = false;
        });
      }

      // Total screen-px travel across the whole press, from the first pan
      // sample (recorded at mousedown) to the last -- distinct from
      // state.hasMovedSincePress, which flips true on *any* mousemove that
      // nudges `nextTarget` by even a fraction of a world unit. Real pointer
      // input is never perfectly still between mousedown and mouseup (a click
      // routinely delivers a mousemove or two of a pixel or so of jitter), so
      // hasMovedSincePress is true for nearly every click, not just real
      // drags -- unusable as a "was this actually a pan" signal. This reuses
      // calculateReleaseVelocity's own MIN_MOMENTUM_TRAVEL_PX noise floor
      // instead.
      function releaseTravelPx() {
        if (panSamples.length < 2) {
          return 0;
        }
        const first = panSamples[0];
        const last = panSamples[panSamples.length - 1];
        return Math.hypot(last.x - first.x, last.y - first.y) * runtime.getScaleFactor();
      }

      function calculateReleaseVelocity() {
        if (panSamples.length < 2) {
          return null;
        }
        const now = performance.now();
        const last = panSamples[panSamples.length - 1];
        // The pointer came to rest before release (samples are only recorded on
        // movement), so there's no real velocity to carry - don't fling.
        if (now - last.t > MOMENTUM_REST_TIMEOUT_MS) {
          return null;
        }
        let first = panSamples[0];
        for (let i = panSamples.length - 2; i >= 0; i--) {
          first = panSamples[i];
          if (last.t - first.t >= MOMENTUM_SAMPLE_WINDOW_MS) {
            break;
          }
        }
        const dt = last.t - first.t;
        if (dt <= 0) {
          return null;
        }
        // Ignore tiny movements. A short window can otherwise turn a couple of
        // pixels of noisy movement into a high (distance / small-time) velocity
        // that launches an outsized, jittery glide.
        const travelPx = Math.hypot(last.x - first.x, last.y - first.y) * runtime.getScaleFactor();
        if (travelPx < MIN_MOMENTUM_TRAVEL_PX) {
          return null;
        }
        return {
          vx: (last.x - first.x) / dt,
          vy: (last.y - first.y) / dt,
        };
      }

      function maybeStartPanMomentum() {
        if (!enablePanMomentum || !state.hasMovedSincePress || panSamples.length < 2) {
          return false;
        }
        const releaseVelocity = calculateReleaseVelocity();
        if (!releaseVelocity) {
          return false;
        }
        const strength = Math.max(0, panMomentumStrength);
        const vx = releaseVelocity.vx * strength;
        const vy = releaseVelocity.vy * strength;
        const speedPxPerMs = Math.hypot(vx, vy) * runtime.getScaleFactor();
        if (speedPxPerMs < MIN_MOMENTUM_SPEED_PX_PER_MS) {
          return false;
        }
        momentum.active = true;
        runtime.panMomentumActive = true;
        momentum.vx = vx;
        momentum.vy = vy;
        runtime.updateNextFrame();
        return true;
      }

      function releasePointer(cancelled = false) {
        if (holdToHomePending || holdToHomeConsumed) {
          resetHoldToHomeState();
        }
        if (!state.isPressing) {
          clearGestureState();
          resetState();
          return;
        }
        if (elastic && elasticPress) {
          if (canPan()) elastic.panEnd(cancelled);
          else elastic.cancel();
          state.isPressing = false;
          state.hasMovedSincePress = false;
          clearPanSamples();
          clearGestureState();
          resetState();
          return;
        }
        if (elastic && interruptedElastic) {
          interruptedElastic = false;
          if (!state.hasMovedSincePress) elastic.rest();
        }
        const startedMomentum = runtime.mode === 'explore' ? maybeStartPanMomentum() : false;
        // Only correct out-of-bounds position on release if the pointer
        // actually panned by more than noise (releaseTravelPx, not the far
        // more sensitive state.hasMovedSincePress -- see that function's own
        // comment for why). A plain click/tap never moves `target` itself,
        // so it has nothing of its own to correct -- but without this guard,
        // a click that happens to land while inertial momentum is still
        // carrying the view through its elastic overshoot (stopped dead by
        // onMouseDown's stopPanMomentum, *before* it had settled back within
        // bounds on its own) would unconditionally kick off a fresh,
        // click-triggered 500ms constrain-bounds snap -- visibly moving the
        // view as a side effect of a click that never dragged anything.
        if (canPan() && !startedMomentum && releaseTravelPx() >= MIN_MOMENTUM_TRAVEL_PX) {
          runtime.world.constraintBounds();
        }
        state.isPressing = false;
        state.hasMovedSincePress = false;
        clearPanSamples();
        clearGestureState();
        resetState();
      }

      /** The angle the view should come to rest at after a touch rotation. */
      function releaseRotation() {
        if (!rotationGesture?.rotating || !runtime.touchRotationEnabled) return undefined;
        const remaining = rotationGesture.catchupAngle *
          (1 - easingFunctions.easeOutCubic(rotationGesture.catchupElapsed / TOUCH_ROTATION_CATCHUP_MS));
        const fingerAngle = runtime.viewRotation + remaining;
        return touchRotationSnap > 0 ? Math.round(fingerAngle / touchRotationSnap) * touchRotationSnap : fingerAngle;
      }

      function releaseGesturePointer(snapRotation = false, remainingFinger?: { x: number; y: number }) {
        if (!state.isPressing) {
          clearGestureState();
          resetState();
          return;
        }

        stopPanMomentum();

        if (elastic) {
          if (canGesture()) {
            elastic.pinchEnd({
              cancelled: !snapRotation,
              rotation: snapRotation ? releaseRotation() : undefined,
              remaining: remainingFinger,
            });
          }
        } else if (canGesture()) {
          const pendingTransition = runtime.transitionManager.getPendingTransition();
          const sourceTarget =
            lastGestureTarget ||
            (pendingTransition && pendingTransition.total_time === 0 && !pendingTransition.done
              ? pendingTransition.to
              : runtime.target);

          const destination = snapRotation ? releaseRotation() : undefined;
          if (destination !== undefined && rotationGesture) {
            // Release may precede the frame that applies the last touchmove.
            runtime.target.set(sourceTarget);
            runtime.transitionManager.stopTransition();
            runtime.transitionManager.rotateTo(destination, {
              origin: rotationGesture.origin,
              panPadding,
              transition: touchRotationSnap > 0 ? undefined : { duration: TOUCH_ROTATION_CATCHUP_MS },
            });
          } else {
            runtime.transitionManager.constrainTarget(sourceTarget, {
              origin: lastGestureOrigin,
              panPadding,
            });
          }
        }

        state.isPressing = false;
        state.hasMovedSincePress = false;
        clearPanSamples();
        clearGestureState();
        resetState();
      }

      runtime.world.activatedEvents.push(
        // List of events we are supporting.
        'onMouseUp',
        'onMouseDown',
        'onMouseMove',
        'onTouchStart',
        'onTouchEnd',
        'onTouchCancel',
        'onTouchMove',
        'onContextMenu'
      );

      /**
       * Resets the event state after the gesture of behavior has finished
       */
      function resetState() {
        currentDistance = 0;
        intent = '';
        setDataAttribute();
        setDataAttribute(undefined, 'notice');
        touchStartTime = 0;
        currentTapPoint = undefined;
      }

      function onMouseUp() {
        if (holdToHomePending || holdToHomeConsumed) {
          resetHoldToHomeState();
        }
        releasePointer();
      }

      function onTouchEnd(e: TouchEvent) {
        if (!e.touches) return;
        if (e.touches.length === 0) {
          sketchGestureSequence = false;
          touching = false;
        }
        lastTouchAt = performance.now();
        if (!state.isPressing) return;
        const lostRotationFinger = rotationGesture && rotationGesture.ids.some(
          (id) => !Array.from(e.touches).some((touch) => touch.identifier === id)
        );
        if (intent === INTENT_GESTURE && (e.touches.length < 2 || lostRotationFinger)) {
          // With three or more fingers, rebase onto a remaining pair without a jump.
          if (e.touches.length >= 2) {
            if (lastGestureTarget) runtime.target.set(lastGestureTarget);
            clearGestureState();
            const bounds = runtime.getRendererScreenPosition();
            (e as any).atlasTouches = Array.from(e.touches).map(touch => ({
              id: touch.identifier,
              ...runtime.viewerToWorld(touch.clientX - (bounds?.x ?? 0), touch.clientY - (bounds?.y ?? 0)),
            }));
            onTouchStart(e as TouchEvent & { atlasTouches: Array<{ id: number; x: number; y: number }> });
            return;
          }
          if (elastic && e.touches.length === 1 && canPan()) {
            // Let the zoom settle, and let the finger that stayed down carry on as a drag.
            releaseGesturePointer(true, screenPoint(e.touches[0].clientX, e.touches[0].clientY));
            state.isPressing = true;
            intent = INTENT_PAN;
            return;
          }
          releaseGesturePointer(true);
          return;
        }

        if (e.touches.length === 0) {
          maybeHandleDoubleTap();
          releasePointer();
        }
      }

      function onTouchCancel(e: TouchEvent) {
        if (!e.touches || e.touches.length === 0) {
          sketchGestureSequence = false;
          touching = false;
        }
        lastTouchAt = performance.now();
        if (intent === INTENT_GESTURE) {
          releaseGesturePointer();
          return;
        }

        releasePointer(true);
      }

      function onMouseDown(e: MouseEvent & { atlas: { x: number; y: number } }) {
        if (e.which > 1) {
          resetHoldToHomeState();
          state.isPressing = false;
          return;
        }
        if (canPan()) {
          e.preventDefault();
          stopPanMomentum();
          clearPanSamples();
          state.hasMovedSincePress = false;
          state.pointerStart.x = e.atlas.x;
          state.pointerStart.y = e.atlas.y;
          recordPanSample(runtime.target[1], runtime.target[2]);

          elasticPress = false;
          if (elastic) {
            interruptedElastic = elastic.phase !== 'idle';
            elastic.cancel();
          }
          runtime.transitionManager.stopTransition();

          state.isPressing = true;
          armHoldToHome(typeof e.clientX === 'number' ? e.clientX : 0, typeof e.clientY === 'number' ? e.clientY : 0);
        }
      }

      function onWindowMouseUp() {
        if (holdToHomePending || holdToHomeConsumed) {
          resetHoldToHomeState();
        }
        releasePointer();
      }

      let currentDistance = 0;
      // the performance.now() time at 'touch-start'
      let touchStartTime = 0;
      // what the user's intent would be for the behavior
      let intent = '';
      function onTouchStart(
        e: TouchEvent & {
          atlasTouches: Array<{ id: number; x: number; y: number }>;
        }
      ) {
        if (runtime.mode === 'sketch') {
          if (e.touches.length >= 2 && canGesture()) sketchGestureSequence = true;
          if (e.touches.length < 2 && (sketchGestureSequence || !runtime.sketchPanOverride)) return;
        }
        touching = true;
        elasticPress = true;
        lastTouchAt = performance.now();
        if (canGesture()) {
          if (rotationGesture && rotationGesture.ids.every(id => Array.from(e.touches).some(t => t.identifier === id))) return;
          stopPanMomentum();
          clearPanSamples();
          state.hasMovedSincePress = false;
          if (e.atlasTouches.length === 1) {
            touchStartTime = performance.now();
            if (runtime.mode === 'sketch' || ignoreSingleFingerTouch == false) {
              // this prevents the touch propagation to the window, and thus doesn't drag the page
              e.preventDefault();
            }
            state.pointerStart.x = e.atlasTouches[0].x;
            state.pointerStart.y = e.atlasTouches[0].y;
            currentTapPoint = { x: e.atlasTouches[0].x, y: e.atlasTouches[0].y };
            recordPanSample(runtime.target[1], runtime.target[2]);
            elastic?.panStart(screenPoint(e.touches[0].clientX, e.touches[0].clientY));
          }
          if (e.atlasTouches.length >= 2) {
            intent = INTENT_GESTURE;
            e.preventDefault();
            const x1 = e.atlasTouches[0].x;
            const x2 = e.atlasTouches[1].x;
            state.pointerStart.x = (x1 + x2) / 2;
            const y1 = e.atlasTouches[0].y;
            const y2 = e.atlasTouches[1].y;
            state.pointerStart.y = (y1 + y2) / 2;

            currentDistance = distance(
              { x: e.touches[0].clientX, y: e.touches[0].clientY },
              { x: e.touches[1].clientX, y: e.touches[1].clientY }
            );
            clearPanSamples();
            clearGestureState();
          }

          runtime.transitionManager.stopTransition();

          state.isPressing = true;
          if ((runtime.touchRotationEnabled || runtime.mode === 'sketch' || elastic) && e.touches.length >= 2) {
            const [a, b] = Array.from(e.touches);
            const bounds = runtime.getRendererScreenPosition();
            if (bounds && currentDistance > 0) {
              const origin = runtime.viewerToWorld(
                (a.clientX + b.clientX) / 2 - bounds.x,
                (a.clientY + b.clientY) / 2 - bounds.y
              );
              rotationGesture = {
                ids: [a.identifier, b.identifier],
                target: dna(runtime.target),
                origin,
                distance: currentDistance,
                angle: Math.atan2(b.clientY - a.clientY, b.clientX - a.clientX),
                pendingAngle: 0,
                rotating: false,
                catchupAngle: 0,
                catchupElapsed: 0,
                scale: runtime.getScaleFactor(),
              };
              runtime.rotateBy(0, origin);
              elastic?.pinchStart(screenPoint((a.clientX + b.clientX) / 2, (a.clientY + b.clientY) / 2));
            }
          }
        }
      }

      /**
       * Sets a data attribute to expose the current intent/behavior/note to the user
       *
       * @param value {string} - the data-attribute value
       * @param dataAttribute {string} - the data-attribute name
       */
      function setDataAttribute(value?: string, dataAttribute = 'intent') {
        if (parentElement) {
          parentElement.dataset[dataAttribute] = value;
        }
      }

      function onTouchMove(
        e: TouchEvent & {
          atlasTouches: Array<{ id: number; x: number; y: number }>;
        }
      ) {
        if (!canGesture() || (runtime.mode === 'sketch' && e.touches.length === 1 && (sketchGestureSequence || !runtime.sketchPanOverride))) return;
        if (state.isPressing && rotationGesture && e.touches.length >= 2) {
          e.preventDefault();
          const gesture = rotationGesture;
          const touches = Array.from(e.touches);
          const a = touches.find((touch) => touch.identifier === gesture.ids[0]);
          const b = touches.find((touch) => touch.identifier === gesture.ids[1]);
          const bounds = runtime.getRendererScreenPosition();
          if (!a || !b || !bounds) return;
          const separation = Math.hypot(b.clientX - a.clientX, b.clientY - a.clientY);
          if (!separation) return;
          const angle = Math.atan2(b.clientY - a.clientY, b.clientX - a.clientX);
          const delta = Math.atan2(Math.sin(angle - gesture.angle), Math.cos(angle - gesture.angle)) *
            (runtime.viewFlip ? -1 : 1);
          if (runtime.touchRotationEnabled) {
            if (!gesture.rotating) {
              gesture.pendingAngle += delta;
              if (gesture.pendingAngle !== 0 && Math.abs(gesture.pendingAngle * 180 / Math.PI) >= touchRotationThreshold) {
                gesture.rotating = true;
                const degrees = gesture.pendingAngle * 180 / Math.PI;
                // Ease the held-back threshold angle; any movement beyond it follows the fingers now.
                gesture.catchupAngle = Math.sign(degrees) * touchRotationThreshold;
                runtime.rotateBy(degrees - gesture.catchupAngle, gesture.origin);
              }
            } else {
              runtime.rotateBy(delta * 180 / Math.PI, gesture.origin);
            }
          }
          gesture.angle = angle;
          if (elastic) {
            elastic.pinchMove(
              screenPoint((a.clientX + b.clientX) / 2, (a.clientY + b.clientY) / 2),
              separation / gesture.distance
            );
            state.hasMovedSincePress = true;
            setDataAttribute(INTENT_GESTURE);
            return;
          }
          // Derive the full transform from touchstart: touch events can outpace animation frames.
          const ratio = gesture.distance / separation;
          const nextTarget = dna(gesture.target);
          const width = (gesture.target[3] - gesture.target[1]) * ratio;
          const height = (gesture.target[4] - gesture.target[2]) * ratio;
          const [dx, dy] = rotatePoint(
            ((a.clientX + b.clientX) / 2 - bounds.x - bounds.width / 2) * ratio / gesture.scale *
              (runtime.viewFlip ? -1 : 1),
            ((a.clientY + b.clientY) / 2 - bounds.y - bounds.height / 2) * ratio / gesture.scale,
            0, 0, -runtime.viewRotation
          );
          nextTarget[1] = gesture.origin.x - dx - width / 2;
          nextTarget[2] = gesture.origin.y - dy - height / 2;
          nextTarget[3] = nextTarget[1] + width;
          nextTarget[4] = nextTarget[2] + height;
          lastGestureTarget = dna(nextTarget);
          lastGestureOrigin = gesture.origin;
          state.hasMovedSincePress = true;
          setDataAttribute(INTENT_GESTURE);
          applyPanTransition(nextTarget);
          return;
        }
        let clientX = null;
        let clientY = null;
        let newDistance = 0;
        let shouldRecordMomentum = false;
        if (state.isPressing && e.touches.length >= 2) {
          // We have 2?
          const x1 = e.touches[0].clientX;
          const x2 = e.touches[1].clientX;
          clientX = (x1 + x2) / 2;
          const y1 = e.touches[0].clientY;
          const y2 = e.touches[1].clientY;
          clientY = (y1 + y2) / 2;

          newDistance = distance(
            { x: e.touches[0].clientX, y: e.touches[0].clientY },
            { x: e.touches[1].clientX, y: e.touches[1].clientY }
          );
        }
        setDataAttribute(intent);

        if (state.isPressing && e.touches.length === 1) {
          if (enablePanOnWait && runtime.mode === 'explore') {
            // if there is a delay between the touch-start and the 1st touch-move of < xms, then treat that as a PAN,
            // anything faster is a window scroll
            if (performance.now() - touchStartTime < panOnWaitDelay && intent == '') {
              intent = INTENT_SCROLL;
            }
            if (intent == '') {
              intent = INTENT_PAN;
            }
          }
          setDataAttribute(intent);
          // if we are ignoring a single finger touch, or it's a window-scroll, just 'return'
          if (runtime.mode !== 'sketch' && ((intent == '' && ignoreSingleFingerTouch == true) || intent == INTENT_SCROLL)) {
            // have CanvasPanel do nothing... scroll the page
            setDataAttribute('require-two-finger', 'notice');
            return;
          }
          const touch = e.touches[0];
          clientX = touch.clientX;
          clientY = touch.clientY;
          shouldRecordMomentum = true;
          if (elastic && elastic.panMove(screenPoint(clientX, clientY))) {
            state.hasMovedSincePress = true;
          }
        }

        // Translate.
        if (!elastic && clientX !== null && clientY !== null) {
          const bounds = runtime.getRendererScreenPosition();
          if (bounds) {
            const { x, y } = runtime.viewerToWorld(clientX - bounds.x, clientY - bounds.y);

            const deltaDistance = newDistance && currentDistance ? newDistance / currentDistance : 1;
            const nextTarget = transform(
              dna(runtime.target),
              compose(
                translate(state.pointerStart.x - x, state.pointerStart.y - y),
                scaleAtOrigin(1 / deltaDistance, x, y)
              ),
              state.mousemoveBuffer
            );

            if (shouldRecordMomentum) {
              const previousSample = panSamples[panSamples.length - 1];
              if (previousSample && (previousSample.x !== nextTarget[1] || previousSample.y !== nextTarget[2])) {
                state.hasMovedSincePress = true;
              }
              recordPanSample(nextTarget[1], nextTarget[2]);
            }

            if (e.touches.length >= 2) {
              lastGestureTarget = dna(nextTarget);
              lastGestureOrigin = { x, y };
            }

            applyPanTransition(nextTarget);
          }
          currentDistance = newDistance;
        }

        if (intent === INTENT_PAN || intent === INTENT_GESTURE) {
          // if we're panning, prevent default
          // this does the same thing as touchEvents: none; pointerEvents: none;
          e.preventDefault();
        }
      }

      function onMouseMove(e: MouseEvent | PointerEvent) {
        if (!canPan()) return;
        if (runtime.mode !== 'explore' && (holdToHomePending || holdToHomeConsumed)) {
          resetHoldToHomeState();
        }
        if (state.isPressing) {
          if (shouldSuppressPanForHoldToHome(e.clientX, e.clientY)) {
            return;
          }
          const bounds = runtime.getRendererScreenPosition();
          if (bounds) {
            const { x, y } = runtime.viewerToWorld(e.clientX - bounds.x, e.clientY - bounds.y);
            const nextTarget = transform(
              dna(runtime.target),
              translate(state.pointerStart.x - x, state.pointerStart.y - y),
              state.mousemoveBuffer
            );
            const previousSample = panSamples[panSamples.length - 1];
            if (previousSample && (previousSample.x !== nextTarget[1] || previousSample.y !== nextTarget[2])) {
              state.hasMovedSincePress = true;
            }
            recordPanSample(nextTarget[1], nextTarget[2]);
            applyPanTransition(nextTarget);
          }
        }
      }

      function onClick(e: MouseEvent & { atlas: { x: number; y: number } }) {
        if (holdToHomeConsumed || state.hasMovedSincePress) {
          clearMouseClickState();
          return;
        }
        if (runtime.mode === 'explore') {
          if (maybeHandleDoubleClick(e.atlas)) {
            return;
          }
          if (enableDoubleClickZoom) {
            return;
          }
          if (enableClickToZoom) {
            runtime.world.zoomIn(e.atlas);
          }
        } else {
          clearMouseClickState();
        }
      }

      function onWheel(e: WheelEvent & { atlas: { x: number; y: number } }) {
        if (wheelInExploreModeOnly && runtime.mode !== 'explore') {
          clearMouseClickState();
          return;
        }
        if (holdToHomePending || holdToHomeConsumed) {
          resetHoldToHomeState();
        }
        stopPanMomentum();
        const normalized = normalizeWheel(e);
        const zoomFactor = 1 + normalized.spinY / zoomWheelConstant;
        let point = e.atlas;
        if (elastic) {
          if (elastic.phase === 'pinch') return;
          point = { x: e.atlas.x, y: e.atlas.y };
          wheelPoints.set(point, screenPoint(e.clientX, e.clientY));
        }
        runtime.world.zoomTo(
          // Generating a zoom from the wheel delta
          zoomFactor,
          point,
          true
        );
      }

      function onWheelGuard(e: WheelEvent) {
        if (requireMetaKeyForWheelZoom && e.metaKey == false) {
          setDataAttribute('meta-required', 'notice');
          e.stopPropagation();
          return false;
        }
        return true;
      }

      /** Run the zoom towards `plain` on its own curve, and add the recentring more gently. */
      function easeRecentre(pending: PendingTransition, plain: Strand) {
        const from = dna(pending.from);
        const to = pending.to;
        const zoomTime = pending.total_time;
        const zoomEase = pending.timingFunction;
        const total = Math.max(zoomTime, LARGE_RECENTRE.duration);
        pending.total_time = total;
        pending.timingFunction = (step: number) => step;
        pending.path = (strand, step) => {
          const zoom = step >= 1 || !zoomTime ? 1 : zoomEase(Math.min(1, (step * total) / zoomTime));
          const move = step >= 1 ? 1 : LARGE_RECENTRE.easing(step);
          for (let i = 1; i < 5; i++) {
            strand[i] = from[i] + (plain[i] - from[i]) * zoom + (to[i] - plain[i]) * move;
          }
        };
      }

      /** Safari reports a trackpad pinch as gesture events rather than ctrl+wheel. */
      function onSafariGesture(e: Event & { scale: number; clientX: number; clientY: number; metaKey?: boolean }) {
        if (!elastic || (requireMetaKeyForWheelZoom && !e.metaKey)) return;
        e.preventDefault();
        // iOS sends these alongside touch events, which already drive the pinch.
        if (touching || performance.now() - lastTouchAt < 1000) return;
        if (wheelInExploreModeOnly && runtime.mode !== 'explore') return;
        if (e.type === 'gesturestart') {
          stopPanMomentum();
          elastic.cancel();
          runtime.transitionManager.stopTransition();
          gestureScale = 1;
          return;
        }
        if (gestureScale === undefined) return;
        if (e.type === 'gestureend') {
          gestureScale = undefined;
          runtime.transitionManager.constrainBounds();
          return;
        }
        if (!(e.scale > 0)) return;
        const factor = gestureScale / e.scale;
        gestureScale = e.scale;
        const point = screenPoint(e.clientX, e.clientY);
        const from = dna(runtime.target);
        // Copied: the zoomed position is a buffer the runtime reuses.
        const plain = dna(runtime.getZoomedPosition(factor, { origin: runtime.viewerToWorld(point.x, point.y) }));
        let to = plain;
        let shift = 0;
        if (factor > 1) ({ target: to, shift } = elastic.retraced(from, plain, point));
        runtime.transitionManager.stopTransition();
        if (shift > LARGE_RECENTRE_PX && !elastic.reducesMotion()) {
          runtime.target.set(plain);
          runtime.transitionManager.applyTransition(to, LARGE_RECENTRE);
        } else {
          runtime.target.set(to);
        }
        runtime.updateNextFrame();
      }
      const SAFARI_GESTURES = ['gesturestart', 'gesturechange', 'gestureend'];

      runtime.world.addEventListener('mouseup', onMouseUp);
      runtime.world.addEventListener('touchend', onTouchEnd);
      runtime.world.addEventListener('touchcancel', onTouchCancel);
      runtime.world.addEventListener('touchstart', onTouchStart);
      runtime.world.addEventListener('mousedown', onMouseDown);

      window.addEventListener('touchend', onTouchEnd);
      window.addEventListener('mouseup', onWindowMouseUp);

      window.addEventListener('mousemove', onMouseMove);

      if (parentElement) {
        // if this is bound to the window, then the entire interaction model goes haywire
        // unclear 100% why
        parentElement.addEventListener('touchmove', onTouchMove as any, { passive: false });
      }

      if (enableClickToZoom || enableDoubleClickZoom) {
        runtime.world.activatedEvents.push('onClick');
        runtime.world.addEventListener('click', onClick);
      }

      if (enableWheel) {
        runtime.world.activatedEvents.push('onWheel');
        if (requireMetaKeyForWheelZoom) {
          // add an event listener above the world to guard the wheel event if the 'meta' key is pressed
          parentElement?.addEventListener('wheel', onWheelGuard as any, {
            passive: true,
            capture: true,
          });
        }
        runtime.world.addEventListener('wheel', onWheel);
        if (elastic) {
          for (const type of SAFARI_GESTURES) {
            parentElement?.addEventListener(type, onSafariGesture as any, { passive: false });
          }
        }
      }

      // Layout subscriber - move more into here.
      const removeLayout = runtime.world.addLayoutSubscriber((type, data?: any) => {
        if ((holdToHomePending || holdToHomeConsumed) && runtime.mode !== 'explore') {
          resetHoldToHomeState();
        }
        if (elastic && ['zoom-to', 'go-home', 'goto-region', 'constrain-bounds', 'rotate-by'].includes(type)) {
          elastic.cancel();
        }
        if (type === 'zone-changed') {
          stopPanMomentum();
          if (elastic) {
            if (elastic.phase === 'settle') runtime.transitionManager.stopTransition();
            elastic.cancel();
          }
          // Avoid overriding an in-flight zone-fit transition (e.g. goToZone).
          if (!runtime.transitionManager.hasPending()) {
            runtime.transitionManager.constrainBounds();
          }
        }
        if (type === 'rotate-by' && data) {
          stopPanMomentum();
          const pending = runtime.transitionManager.getPendingTransition();
          const angle = !pending.done && pending.rotation ? pending.rotation.to : runtime.viewRotation;
          runtime.transitionManager.rotateTo(angle + data.degrees, {
            origin: data.point,
            panPadding,
            transition: data.immediate ? { duration: 0 } : undefined,
          });
        }
        if (type === 'zoom-to' && data) {
          stopPanMomentum();
          // zoomTo(data.factor, data.point, data.stream);
          runtime.transitionManager.zoomTo(data.factor, {
            origin: data.point,
            stream: data.stream,
          });
          if (elastic) {
            const pending = runtime.transitionManager.getPendingTransition();
            // A zoom pressed while stretched past a limit must not come to rest out there.
            const limited = elastic.limitZoom(pending.to, data.point);
            if (limited) pending.to = limited;
            const cursor = data.point && wheelPoints.get(data.point);
            if (data.factor > 1 && cursor) {
              const plain = dna(pending.to);
              const { target, shift } = elastic.retraced(runtime.target, plain, cursor);
              pending.to = target;
              if (shift > LARGE_RECENTRE_PX && !elastic.reducesMotion()) easeRecentre(pending, plain);
            }
          }
        }
        if (type === 'go-home') {
          stopPanMomentum();
          const transition = data.immediate ? { duration: 0 } : undefined;
          // Use getHomeTarget to calculate the padded home position
          const paddingPx = data?.paddingPx;
          const homeTarget = runtime.getHomeTarget({ paddingPx });
          runtime.transitionManager.goToRegion(homeTarget, { transition });
        }
        if (type === 'goto-region' && data) {
          stopPanMomentum();
          const transition = data.immediate ? { duration: 0 } : {};
          // If paddingPx is provided, use getHomeTarget to calculate the padded region
          if (data.paddingPx !== undefined) {
            const targetRegion = runtime.getHomeTarget({
              position: DnaFactory.singleBox(data.width, data.height, data.x, data.y),
              paddingPx: data.paddingPx,
            });
            runtime.transitionManager.goToRegion(targetRegion, {
              transition,
            });
          } else {
            runtime.transitionManager.goToRegion(data, { transition });
          }
        }
        if (type === 'constrain-bounds') {
          stopPanMomentum();
          runtime.transitionManager.constrainBounds({
            panPadding,
            transition: data?.immediate ? { duration: 0 } : undefined,
          });
        }
      });

      const removeMomentumHook = runtime.registerHook('useFrame', (delta: number) => {
        if ((holdToHomePending || holdToHomeConsumed) && runtime.mode !== 'explore') {
          resetHoldToHomeState();
        }
        if (!momentum.active) {
          return;
        }
        const decay = Math.exp(-delta / Math.max(1, panTimeConstant));
        const width = runtime.target[3] - runtime.target[1];
        const height = runtime.target[4] - runtime.target[2];
        const proposed = transform(
          dna(runtime.target),
          translate(momentum.vx * delta, momentum.vy * delta),
          state.mousemoveBuffer
        );
        const [, constrained] = runtime.constrainBounds(proposed, { panPadding });

        const xConstrained = proposed[1] !== constrained[1];
        const yConstrained = proposed[2] !== constrained[2];

        let nextVx = xConstrained ? momentum.vx : momentum.vx * decay;
        let nextVy = yConstrained ? momentum.vy : momentum.vy * decay;
        const nextTarget = dna(proposed);

        if (xConstrained) {
          const stepped = stepConstrainedMomentumAxis(runtime.target[1], momentum.vx, delta, constrained[1]);
          nextTarget[1] = stepped.position;
          nextTarget[3] = stepped.position + width;
          nextVx = stepped.velocity;
        } else {
          nextTarget[1] = runtime.target[1] + nextVx * delta;
          nextTarget[3] = nextTarget[1] + width;
        }

        if (yConstrained) {
          const stepped = stepConstrainedMomentumAxis(runtime.target[2], momentum.vy, delta, constrained[2]);
          nextTarget[2] = stepped.position;
          nextTarget[4] = stepped.position + height;
          nextVy = stepped.velocity;
        } else {
          nextTarget[2] = runtime.target[2] + nextVy * delta;
          nextTarget[4] = nextTarget[2] + height;
        }

        momentum.vx = nextVx;
        momentum.vy = nextVy;

        const [, constrainedNext] = runtime.constrainBounds(nextTarget, { panPadding });
        const overshootPx =
          Math.hypot(nextTarget[1] - constrainedNext[1], nextTarget[2] - constrainedNext[2]) * runtime.getScaleFactor();
        const speedPxPerMs = Math.hypot(momentum.vx, momentum.vy) * runtime.getScaleFactor();

        if (overshootPx <= 0.5 && speedPxPerMs <= MOMENTUM_STOP_SPEED_PX_PER_MS) {
          stopPanMomentum();
          applyPanTransition(constrainedNext);
          return;
        }

        applyPanTransition(nextTarget);
        runtime.updateNextFrame();
      });

      const removeRotationCatchupHook = runtime.registerHook('useBeforeFrame', (delta: number) => {
        const gesture = rotationGesture;
        if (!gesture?.rotating || !gesture.catchupAngle || !runtime.touchRotationEnabled) return;
        const previous = easingFunctions.easeOutCubic(gesture.catchupElapsed / TOUCH_ROTATION_CATCHUP_MS);
        gesture.catchupElapsed = Math.min(TOUCH_ROTATION_CATCHUP_MS, gesture.catchupElapsed + Math.max(0, delta));
        const next = easingFunctions.easeOutCubic(gesture.catchupElapsed / TOUCH_ROTATION_CATCHUP_MS);
        runtime.rotateBy(gesture.catchupAngle * (next - previous), gesture.origin);
        if (elastic) elastic.pinchRefresh();
        else lastGestureTarget = dna(runtime.target);
        if (gesture.catchupElapsed === TOUCH_ROTATION_CATCHUP_MS) gesture.catchupAngle = 0;
      });

      const removeElasticHook = elastic
        ? runtime.registerHook('useFrame', (delta: number) => elastic.frame(delta))
        : undefined;

      return () => {
        runtime.sketchTouchNavigation = 'none';
        if (elastic) {
          elastic.cancel();
          runtime.fitMinZoomToHome = false;
          for (const type of SAFARI_GESTURES) (parentElement as any)?.removeEventListener(type, onSafariGesture);
        }
        removeElasticHook?.();
        stopPanMomentum();
        resetHoldToHomeState();
        runtime.world.removeEventListener('mouseup', onMouseUp);
        runtime.world.removeEventListener('touchend', onTouchEnd);
        runtime.world.removeEventListener('touchcancel', onTouchCancel);
        runtime.world.removeEventListener('touchstart', onTouchStart);
        runtime.world.removeEventListener('mousedown', onMouseDown);

        window.removeEventListener('touchend', onTouchEnd);
        window.removeEventListener('mouseup', onWindowMouseUp);

        window.removeEventListener('mousemove', onMouseMove);
        if (parentElement) {
          (parentElement as any).removeEventListener('touchmove', onTouchMove);
          (parentElement as any).removeEventListener('wheel', onWheelGuard, {
            passive: true,
            capture: true,
          });
        }
        if (enableClickToZoom || enableDoubleClickZoom) {
          runtime.world.removeEventListener('click', onClick);
        }

        if (enableWheel) {
          runtime.world.removeEventListener('wheel', onWheel);
        }

        removeMomentumHook();
        removeRotationCatchupHook();
        removeLayout();
      };
    },
    updatePosition() {
      // no-op
    },
  };
};
