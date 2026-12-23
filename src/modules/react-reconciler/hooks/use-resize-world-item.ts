import {
  useCallback,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
  type TouchEvent as ReactTouchEvent,
} from 'react';
import { Box } from '../../../objects/box';
import { useMode } from './use-mode';
import { useRuntime } from './use-runtime';
import { useAtlas } from './use-atlas';
import { useIsomorphicLayoutEffect } from '../utility/react';
import type { Projection } from '../../../types';

export type ResizeDirection =
  | 'translate'
  | 'north-west'
  | 'north-east'
  | 'south-east'
  | 'south-west'
  | 'north'
  | 'south'
  | 'east'
  | 'west';

export type ResizeHandleProps = {
  onPointerDown: (event: ReactPointerEvent<HTMLElement>) => void;
  style: { touchAction: 'none' };
};

type Start = ReactPointerEvent<HTMLElement> | ReactMouseEvent<HTMLElement> | ReactTouchEvent<HTMLElement>;
type Input = PointerEvent | MouseEvent | TouchEvent;
type Point = Pick<MouseEvent, 'clientX' | 'clientY'>;
/** Adjust the preview and commit in the same coordinate space as the input rectangle. */
export type ResizeConstraint = (region: Projection, direction: ResizeDirection) => Projection;
type Options = Projection & { maintainAspectRatio?: boolean; aspectRatio?: number; constrain?: ResizeConstraint };

function resize(rect: Options, direction: ResizeDirection, dx: number, dy: number, event: Input): Projection {
  if (direction === 'translate') return { x: dx, y: dy, width: rect.width, height: rect.height };
  const west = direction.includes('west'),
    east = direction.includes('east');
  const north = direction.includes('north'),
    south = direction.includes('south');
  const centered = event.altKey && !rect.maintainAspectRatio;
  const factor = centered ? 2 : 1;
  let width = rect.width + (east ? dx : west ? -dx : 0) * factor;
  let height = rect.height + (south ? dy : north ? -dy : 0) * factor;
  if ((rect.maintainAspectRatio || event.shiftKey) && (east || west) && (north || south)) {
    const ratio = rect.aspectRatio ?? rect.width / rect.height;
    if (Number.isFinite(ratio) && ratio > 0) {
      const w = Math.min(Math.abs(width), Math.abs(height) * ratio);
      width = (Math.sign(width) || 1) * w;
      height = ((Math.sign(height) || 1) * w) / ratio;
    }
  }
  const left = centered ? (rect.width - width) / 2 : west ? rect.width - width : 0;
  const top = centered ? (rect.height - height) / 2 : north ? rect.height - height : 0;
  return {
    x: Math.min(left, left + width),
    y: Math.min(top, top + height),
    width: Math.abs(width) || 1,
    height: Math.abs(height) || 1,
  };
}

export const useResizeWorldItem = (props: Options, onSave: (item: Projection) => void) => {
  const mode = useMode();
  const runtime = useRuntime();
  const preset = useAtlas();
  const surface = preset?.canvas ?? preset?.container;
  const portalRef = useRef<Box | null>(null);
  const active = useRef<{ cancel: () => void; move: (event: Input) => void }>();
  const [isEditing, setIsEditing] = useState(false);
  const save = useRef(onSave);
  const constrain = useRef(props.constrain);
  useIsomorphicLayoutEffect(() => {
    save.current = onSave;
    constrain.current = props.constrain;
  }, [onSave, props.constrain]);
  useIsomorphicLayoutEffect(
    () => () => active.current?.cancel(),
    [surface, runtime, mode, props.x, props.y, props.width, props.height]
  );

  // Keep the original entry point for consumers binding mouse and touch separately.
  const mouseEvent = useCallback(
    (direction: ResizeDirection) => (event: Start) => {
      if (!surface || !runtime || mode !== 'sketch' || active.current) return;
      if ('button' in event && event.button !== 0) return;
      const target = event.currentTarget;
      const win = target.ownerDocument.defaultView;
      if (!win) return;
      const touch = 'touches' in event ? event.changedTouches[0] : undefined;
      const id = 'pointerId' in event ? event.pointerId : undefined;
      const family = id !== undefined ? 'pointer' : touch ? 'touch' : 'mouse';
      if ('touches' in event && !touch) return;
      event.preventDefault();
      function world(point: Point) {
        const { left, top } = surface!.getBoundingClientRect();
        return runtime!.viewerToWorld(point.clientX - left, point.clientY - top);
      }
      const origin = world('touches' in event ? event.changedTouches[0] : event);
      const initial = { ...props };
      const listeners: Array<() => void> = [];
      function listen<K extends keyof WindowEventMap>(
        target: EventTarget,
        name: K,
        fn: (e: WindowEventMap[K]) => void,
        options?: AddEventListenerOptions
      ) {
        target.addEventListener(name, fn as EventListener, options);
        listeners.push(() => target.removeEventListener(name, fn as EventListener));
      }
      const paint = ({ x, y, width, height }: Projection) => {
        const box = portalRef.current;
        if (box) {
          box.points.set([1, x, y, x + width, y + height]);
          box.__owner.value?.invalidateLayerSelection();
        }
        runtime.updateNextFrame();
      };
      function position(e: Input) {
        if (active.current?.cancel !== cancel) return;
        const point =
          'changedTouches' in e ? Array.from(e.changedTouches).find((p) => p.identifier === touch?.identifier) : e;
        if (!point || ('pointerId' in e && id !== undefined && e.pointerId !== id)) return;
        const next = world(point);
        const region = resize(initial, direction, next.x - origin.x, next.y - origin.y, e);
        if (!constrain.current) return region;
        const constrained = constrain.current(
          { ...region, x: initial.x + region.x, y: initial.y + region.y },
          direction
        );
        return { ...constrained, x: constrained.x - initial.x, y: constrained.y - initial.y };
      }
      const release = () => {
        active.current = undefined;
        for (const detach of listeners) detach();
        if (id !== undefined && target.hasPointerCapture?.(id)) target.releasePointerCapture(id);
        setIsEditing(false);
      };
      const cancel = () => {
        if (active.current?.cancel !== cancel) return;
        release();
        paint({ ...initial, x: 0, y: 0 });
      };
      const move = (e: Input) => {
        const next = position(e);
        if (!next) return;
        if (e.cancelable) e.preventDefault();
        paint(next);
      };
      const finish = (e: Input) => {
        const next = position(e);
        if (!next) return;
        if (runtime.mode !== 'sketch') return cancel();
        release();
        paint(next);
        save.current({ ...next, x: initial.x + next.x, y: initial.y + next.y });
      };
      active.current = { cancel, move };
      setIsEditing(true);
      listen(win, 'blur', cancel);
      listen(win, 'keydown', (e) => {
        if (e.key === 'Escape') cancel();
      });
      if (family === 'pointer') {
        const lost = (e: PointerEvent) => {
          if (e.pointerId === id) cancel();
        };
        listen(target, 'lostpointercapture', lost);
        listen(win, 'pointermove', move);
        listen(win, 'pointerup', finish);
        listen(win, 'pointercancel', lost);
        try {
          target.setPointerCapture?.(id!);
        } catch {
          /* Window listeners still track this pointer. */
        }
      } else if (family === 'touch') {
        listen(win, 'touchmove', move, { passive: false });
        listen(win, 'touchend', finish);
        listen(win, 'touchcancel', (e) => {
          if (!e.changedTouches.length || Array.from(e.changedTouches).some((p) => p.identifier === touch?.identifier))
            cancel();
        });
      } else {
        listen(win, 'mousemove', move);
        listen(win, 'mouseup', finish);
      }
    },
    [surface, runtime, mode, props.width, props.height, props.x, props.y, props.maintainAspectRatio, props.aspectRatio]
  );

  const getHandleProps = useCallback(
    (direction: ResizeDirection): ResizeHandleProps => ({
      onPointerDown: mouseEvent(direction),
      style: { touchAction: 'none' },
    }),
    [mouseEvent]
  );
  const onPointerMoveCallback = useCallback((e: PointerEvent) => active.current?.move(e), []);
  return { portalRef, mode, mouseEvent, onPointerMoveCallback, isEditing, getHandleProps };
};
