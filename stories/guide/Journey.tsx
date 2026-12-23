import React, { useEffect, useState } from 'react';
import {
  AtlasAuto,
  ImageService,
  Path,
  Marker,
  useCamera,
  useCameraTour,
  useTourState,
  useCameraState,
  type CameraHandle,
  type CameraTour,
} from '../../src/canvas';
import { ZoomControls } from './Controls';
import { readJourney } from './journey-track';
import './journey.css';

type Track = ReturnType<typeof readJourney>;
const colors = ['#19594a', '#8e3f18', '#692e51'];

type Tour = CameraTour<Track['chapters'][number]['data']>;
type Props = { track: Track; tour: Tour };
function Route({ track, tour, camera }: Props & { camera: CameraHandle }) {
  const film = useTourState(tour, (s) => s.chapter.data?.film);
  // Reconsider label collisions only when the scale changes appreciably.
  const bucket = useCameraState(camera, (s) => Math.floor(Math.log2(s.scaleFactor) * 3));
  const scale = 2 ** ((bucket ?? 0) / 3);
  const shown: { x: number; y: number }[] = [];
  return (
    <>
      {track.films.map(({ path }, i) => (
        <React.Fragment key={i}>
          <Path points={path} stroke="#fff7df" strokeWidth={5} />
          <Path points={path} stroke={colors[i]} strokeWidth={2.7} dash={i === film ? undefined : [6, 5]} />
        </React.Fragment>
      ))}
      {track.stops.map(({ name, index, film }, j) => {
        const p = track.points[index];
        const label = !shown.some((q) => Math.abs(p.x - q.x) * scale < 105 && Math.abs(p.y - q.y) * scale < 54);
        if (label) shown.push(p);
        return (
          <Marker key={name} point={p} interactive>
            <button
              className="journey-stop"
              aria-label={name}
              title={name}
              style={{ color: colors[film] }}
              onClick={() => tour.goTo(name)}
            >
              {label && <span style={{ top: j % 2 ? 22 : -16 }}>{name}</span>}
            </button>
          </Marker>
        );
      })}
      <Marker tour={tour}>
        <div className="journey-ring" />
      </Marker>
    </>
  );
}
function Notes({ track: { films, stops }, tour }: Props) {
  const active = useTourState(tour, (s) => s.chapter.data!.active);
  const filmIndex = useTourState(tour, (s) => s.chapter.data!.film);
  const stop = stops[active];
  return (
    <>
      <div className="journey-chapters">
        {films.map((film, i) => (
          <button
            key={i}
            aria-pressed={filmIndex === i}
            onClick={() => tour.goTo(stops.find((s) => s.film === i)!.name)}
          >
            <b style={{ color: colors[i] }}>{['I', 'II', 'III'][i]}</b>
            {film.title}
          </button>
        ))}
      </div>
      <div className="journey-note">
        <div>
          <span>
            {String(active + 1).padStart(2, '0')} / {stops.length}
          </span>
          <select aria-label="Visit a stop" value={active} onChange={(e) => tour.goTo(stops[+e.target.value].name)}>
            {stops.map((s, i) => (
              <option key={i} value={i}>
                {s.name}
              </option>
            ))}
          </select>
        </div>
        <p>{stop.note}</p>
      </div>
    </>
  );
}
function Playback({ tour, camera }: { tour: Tour; camera: CameraHandle }) {
  const state = useTourState(tour);
  return (
    <div className="controls journey-controls">
      <button
        className="journey-play"
        onClick={() => (state.playing ? tour.pause() : void tour.play({ approach: 1100 }))}
      >
        {state.playing ? 'Ⅱ  Pause' : state.progress === 1 ? '↻  Replay' : '▶  Play'}
      </button>
      <input
        aria-label="Journey progress"
        type="range"
        min={0}
        max={10000}
        value={Math.round(state.progress * 10000)}
        onChange={(e) => {
          tour.pause();
          tour.seek(e.currentTarget.valueAsNumber / 10000);
        }}
      />
      <ZoomControls camera={camera} compact onReset={() => tour.pause()} />
    </div>
  );
}

export default function Journey({ guided }: { guided: boolean }) {
  const camera = useCamera();
  const [source, set] = useState<{ info: import('@iiif/presentation-3').ImageService; track?: Track }>();
  const [error, fail] = useState(false);
  const track = source?.track;
  const tour = useCameraTour(camera, track?.chapters, { interpolation: 'path' });
  const ready = useCameraState(camera, () => true);
  useEffect(() => {
    const controller = new AbortController(),
      { signal } = controller;
    set(undefined);
    fail(false);
    async function open() {
      const base = new URL('./middle-earth/', location.href);
      const manifest = guided ? await (await fetch(new URL('manifest.json', base), { signal })).json() : undefined;
      const track = manifest ? readJourney(manifest) : undefined;
      // A static preview may have a different origin from the published service.
      const service = track
        ? track.service.replace(new URL('.', manifest.id).href, base.href)
        : new URL('image', base).href;
      const info = await (await fetch(service + '/info.json', { signal })).json();
      info.id = service;

      if (!signal.aborted) set({ info, track });
    }
    open().catch((e) => {
      if (!signal.aborted) {
        console.error(e);
        fail(true);
      }
    });
    return () => controller.abort();
  }, [guided]);
  return (
    <section className="stage journey" aria-label={guided ? 'Frodo’s journey' : 'Middle-earth map'}>
      <div className="host">
        {source && (
          <AtlasAuto
            camera={camera}
            homePadding={12}
            background="#e8e3d3"
            initialView={track ? { region: { x: 4600, y: 1300, width: 11900, height: 10400 } } : undefined}
          >
            <ImageService service={source.info} />
            {track && tour && <Route track={track} tour={tour} camera={camera} />}
          </AtlasAuto>
        )}
      </div>
      {track && tour ? (
        <>
          <Notes track={track} tour={tour} />
          <Playback camera={camera} tour={tour} />
        </>
      ) : ready && !guided ? (
        <div className="controls">
          <ZoomControls camera={camera} />
        </div>
      ) : (
        <div className="loading">{error ? 'Map unavailable' : 'Loading Middle-earth…'}</div>
      )}
    </section>
  );
}
