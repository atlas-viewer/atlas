import React, { useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { AtlasCamera } from '../../src/viewport-camera';
import { waveTour } from './wave-tour';

const chapters = [
  ['Under the wave', 'Follow the arc of the wave, from its crest to the distant mountain.'],
  ['The crest', 'At the lip of the wave, each curl of foam breaks into smaller fingers.'],
  ['The boats', 'Low in the trough, the rowers bend with the sweep of the hull.'],
  ['Mount Fuji', 'The white triangle on the horizon echoes the shape of the nearer wave.'],
  ['The whole print', 'From here the mountain looks small enough to fit under the crest.'],
];

export function ScrollTour({ camera, host }: { camera: AtlasCamera; host: HTMLElement }) {
  const scroller = useRef<HTMLDivElement>(null);
  const caption = useRef<HTMLDivElement>(null);
  const track = useRef<HTMLInputElement>(null);
  const [chapter, setChapter] = useState(0);
  const tour = useMemo(() => camera.tour(waveTour), [camera]);
  useLayoutEffect(() => {
    const el = scroller.current!,
      panel = caption.current!,
      slider = track.current!;
    const unbind = tour.bindScroll(el, { smoothing: 65 });
    const unsubscribe = tour.subscribe(({ progress, index }) => {
      slider.value = String(progress * 1000);
      setChapter(index);
    });
    const layout = () => {
      const stacked = panel.offsetWidth > el.clientWidth / 2;
      camera.setHomePadding({
        left: stacked ? 14 : panel.offsetWidth + 24,
        top: 16,
        right: 20,
        bottom: stacked ? panel.offsetHeight + 16 : 16,
      });
      el.scrollTop = tour.progress * (el.scrollHeight - el.clientHeight);
      tour.seek(tour.progress);
    };
    layout();
    const observer = new ResizeObserver(layout);
    observer.observe(el);
    observer.observe(panel);
    return () => {
      observer.disconnect();
      unbind();
      unsubscribe();
    };
  }, [camera, tour]);
  return (
    <>
      {createPortal(
        <>
          <div className="tour-scroll" tabIndex={0} aria-label="Scroll through the print" ref={scroller}>
            <div />
          </div>
          <div className="tour-caption" ref={caption}>
            <small>0{chapter + 1} / 05</small>
            <strong>{chapters[chapter][0]}</strong>
            <p>{chapters[chapter][1]}</p>
          </div>
        </>,
        host
      )}
      <input
        className="tour-track"
        ref={track}
        type="range"
        aria-label="Tour progress"
        min={0}
        max={1000}
        defaultValue={0}
        onInput={(event) => {
          const el = scroller.current!;
          const value = event.currentTarget.valueAsNumber / 1000;
          tour.seek(value);
          el.scrollTop = value * (el.scrollHeight - el.clientHeight);
        }}
      />
    </>
  );
}
