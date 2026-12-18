import React, { lazy, Suspense, useEffect, useRef, useState } from 'react';
import type { AtlasCamera, AtlasViewer } from '../../src/atlas';
import { examples, type Example } from './examples';
import { ScrollTour } from './ScrollTour';
import { Caption } from './Overlays';
import { stops } from './collection';
import { landscapes, openScene } from './scene';
import { ZoomControls, Tool, Dial } from './Controls';
import { PolygonTools, type Editor } from './PolygonTools';
import { Icon } from './icons';

const Journey = lazy(() => import('./Journey'));
const Source = lazy(() => import('./Source'));
const ReactScene = lazy(() => import('./ReactScene'));
const groups = Array.from(new Set(examples.map((s) => s.group)));
const selected = () => examples.find((s) => s.id === location.hash.slice(1)) || examples[0];

function Stage({ story }: { story: Example }) {
  const host = useRef<HTMLDivElement>(null);
  const [controls, setControls] = useState<HTMLDivElement | null>(null);
  const [instance, setInstance] = useState<AtlasViewer>();
  const [camera, ready] = useState<AtlasCamera>();
  const [alignPrints, setAlignPrints] = useState<(enabled: boolean) => void>();
  const [polygon, setPolygon] = useState<Editor>();
  const [status, report] = useState('');
  const [error, fail] = useState(false);
  const [detail, select] = useState('');
  const [tilt, setTilt] = useState(5);
  const tiltPanels = useRef<(degrees: number) => void>();
  const [angle, setAngle] = useState(0);
  const [focus, setFocus] = useState(false);
  const [attempt, retry] = useState(0);
  useEffect(() => {
    if ('react' in story) return;
    const abort = new AbortController();
    let destroy: (() => void) | undefined;
    openScene(host.current!, story, abort.signal, (message) => {
      if (!abort.signal.aborted) report(message);
    })
      .then((viewer) => {
        if (abort.signal.aborted) return viewer.destroy();
        destroy = viewer.destroy;
        setPolygon(viewer.polygon);
        setAlignPrints(() => viewer.alignPrints);
        tiltPanels.current = viewer.tiltPanels;
        if (story.id === 'padding') setInstance(viewer);
        ready(viewer.camera);
      })
      .catch((err) => {
        if (!abort.signal.aborted) {
          console.error(err);
          fail(true);
        }
      });
    return () => {
      abort.abort();
      destroy?.();
    };
  }, [story, attempt]);
  useEffect(() => {
    if (!camera || story.id !== 'rotate') return;
    const update = ({ rotation }: ReturnType<AtlasCamera['read']>) => setAngle(Math.round(rotation));
    update(camera.read());
    return camera.subscribe(update);
  }, [camera, story.id]);
  useEffect(() => {
    if (!focus) return;
    const escape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setFocus(false);
    };
    window.addEventListener('keydown', escape);
    return () => window.removeEventListener('keydown', escape);
  }, [focus]);
  const fit = (name: string, rect: (typeof stops)[number] | (typeof landscapes)[number]) => {
    select(name);
    camera?.fit(rect, {
      padding: 28,
      duration: 1100,
    });
  };
  return (
    <section className={focus ? 'stage immersive' : 'stage'} aria-label={story.title}>
      <div ref={host} className="host">
        {instance && <Caption viewer={instance} />}
        {'react' in story && controls && (
          <Suspense fallback={null}>
            <ReactScene ready={ready} id={story.id} controls={controls} />
          </Suspense>
        )}
      </div>
      {polygon && <PolygonTools editor={polygon} />}
      {!camera && (
        <div className="loading">
          {error ? (
            <button
              onClick={() => {
                fail(false);
                retry((t) => t + 1);
              }}
            >
              Image unavailable · Retry
            </button>
          ) : story.group === 'Maps' ? (
            'Loading map…'
          ) : (
            'Loading artwork…'
          )}
        </div>
      )}
      {story.id === 'compare' && (
        <div className="prints">
          <span>JP1847</span>
          <span>JP2569</span>
        </div>
      )}
      <div className="controls">
        {story.id === 'scroll' && camera && <ScrollTour camera={camera} host={host.current!} />}
        {story.id !== 'scroll' && (
          <ZoomControls camera={camera} showScale={story.group !== 'Maps'} onReset={() => select('')} />
        )}
        {'react' in story && <div ref={setControls} className="scene-controls" />}
        {story.id === 'frames' && (
          <Dial
            label="Panel tilt"
            min={-12}
            max={12}
            value={tilt}
            onChange={(value) => {
              setTilt(value);
              tiltPanels.current?.(value);
            }}
          />
        )}
        {story.id === 'frames' && (
          <div className="choices">
            <button
              onClick={() =>
                camera?.fit({ node: 'panel-2', region: { x: 42, y: 400, width: 529, height: 380 } }, { padding: 42 })
              }
            >
              Right panel detail
            </button>
          </div>
        )}
        {story.id === 'rotate' && (
          <Dial
            label="Rotation in degrees"
            icon="rotate"
            min={-180}
            max={180}
            value={angle}
            onChange={(value) => {
              setAngle(value);
              camera?.rotateTo(value);
            }}
          />
        )}
        {alignPrints && (
          <label className="alignment">
            <input type="checkbox" defaultChecked onChange={(event) => alignPrints(event.currentTarget.checked)} />
            Align prints
          </label>
        )}
        {story.id === 'regions' && (
          <div className="choices">
            {stops.map((stop) => (
              <button key={stop.name} aria-pressed={detail === stop.name} onClick={() => fit(stop.name, stop)}>
                {stop.name}
              </button>
            ))}
          </div>
        )}
        {story.id === 'collection' && (
          <div className="choices">
            {landscapes.map((page) => (
              <button
                key={page.art.id}
                aria-pressed={detail === page.art.artist}
                onClick={() => fit(page.art.artist, page)}
              >
                {page.art.artist}
              </button>
            ))}
          </div>
        )}
        <span className="status">{status}</span>
        <Tool
          name={focus ? 'collapse' : 'expand'}
          label={focus ? 'Exit full view' : 'Full view'}
          onClick={() => setFocus(!focus)}
        />
      </div>
    </section>
  );
}

export default function Examples() {
  const [story, choose] = useState<Example>(selected);
  const [menu, toggle] = useState(false);
  const [query, search] = useState('');
  const [code, show] = useState(false);
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => {
    const change = () => {
      choose(selected());
      toggle(false);
      show(false);
      search('');
    };
    const keys = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        toggle(false);
        search('');
        field.current?.blur();
      }
      if (e.key === '/' && document.activeElement !== field.current && !document.querySelector('dialog')) {
        e.preventDefault();
        toggle(true);
        requestAnimationFrame(() => field.current?.focus());
      }
    };
    window.addEventListener('hashchange', change);
    window.addEventListener('keydown', keys);
    return () => {
      window.removeEventListener('hashchange', change);
      window.removeEventListener('keydown', keys);
    };
  }, []);
  useEffect(() => {
    document.title = story.title + ' · Atlas';
  }, [story]);
  const matches = examples.filter((s) =>
    (s.title + ' ' + s.group + ' ' + s.art.artist).toLowerCase().includes(query.trim().toLowerCase())
  );
  const middleEarth = story.id === 'middle-earth' || story.id === 'frodo';
  const museum = story.id === 'iiif';
  const isMap = story.group === 'Maps';
  const art = story.art;
  const next = examples[(examples.indexOf(story) + 1) % examples.length];
  return (
    <div className="shell">
      {menu && <button className="shade" aria-label="Dismiss examples" onClick={() => toggle(false)} />}
      <aside className={menu ? 'open' : ''}>
        <label className="search">
          <Icon name="search" size={16} />
          <input
            value={query}
            ref={field}
            aria-label="Search examples"
            placeholder="Search examples"
            onChange={(e) => search(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Enter' && matches.length) {
                location.hash = matches[0].id;
                toggle(false);
                search('');
                field.current?.blur();
              }
            }}
          />
          <kbd>/</kbd>
        </label>
        <nav aria-label="Examples">
          {groups.map((group) => {
            const items = matches.filter((s) => s.group === group);
            return items.length ? (
              <section key={group}>
                <h2>{group}</h2>
                {items.map((item) => (
                  <a
                    key={item.id}
                    href={'#' + item.id}
                    onClick={() => {
                      toggle(false);
                      search('');
                    }}
                    aria-current={item === story ? 'page' : undefined}
                  >
                    <Icon name={item.icon} size={17} />
                    {item.title}
                  </a>
                ))}
              </section>
            ) : null;
          })}
          {!matches.length && <p>No matching examples</p>}
        </nav>
        <div className="resources">
          <a href="./lab.html">
            <Icon name="layers" size={16} />
            Development stories
            <Icon name="link" size={15} />
          </a>
          <a href="#docs">
            <Icon name="book" size={16} />
            Documentation
            <Icon name="link" size={15} />
          </a>
        </div>
      </aside>
      <main>
        <header className="top">
          <button className="mobile" aria-label="Open examples" aria-expanded={menu} onClick={() => toggle(true)}>
            <Icon name="menu" />
            <b>Examples</b>
          </button>
          <span>Examples</span>
          <Icon name="right" size={13} />
          {story.group}
          <button className="source" onClick={() => show(true)}>
            <Icon name="code" size={16} />
            View code
          </button>
        </header>
        <div className="content" data-story={story.id}>
          <h1>{story.title}</h1>
          <p>{story.hint}</p>
          {middleEarth ? (
            <Suspense fallback={null}>
              <Journey key={story.id} guided={story.id === 'frodo'} />
            </Suspense>
          ) : (
            <Stage story={story} key={story.id} />
          )}
          <footer className="credit">
            <div>
              <strong>{story.id === 'collection' ? 'La Grande Jatte & Venice' : art.title}</strong>
              <span>
                {story.id === 'collection' ? 'Georges Seurat and J. M. W. Turner' : art.artist + ' · ' + art.date}
              </span>
            </div>
            {middleEarth ? (
              <div className="journey-links">
                <a href="./middle-earth/manifest.json" target="_blank" rel="noreferrer">
                  IIIF manifest
                </a>
                <a href="./middle-earth/image/info.json" target="_blank" rel="noreferrer">
                  Image API
                </a>
                <a href="./middle-earth/credits.html" target="_blank" rel="noreferrer">
                  Credits
                </a>
                <a href={story.id === 'frodo' ? '#middle-earth' : '#frodo'}>
                  {story.id === 'frodo' ? 'Map only' : 'Follow Frodo'} →
                </a>
              </div>
            ) : (
              <a
                target="_blank"
                rel="noreferrer"
                href={
                  isMap
                    ? 'https://annotations.allmaps.org/maps/a9458d2f895dcdfb'
                    : museum
                    ? 'https://harvardartmuseums.org/collections/object/299843'
                    : 'https://www.metmuseum.org/art/collection/search/' + art.id
                }
              >
                {isMap ? 'Allmaps' : museum ? 'Harvard Art Museums' : 'The Met'}
                <Icon name="link" size={15} />
              </a>
            )}
          </footer>
          <a className="next" href={'#' + next.id}>
            <span>Next example</span>
            {next.title}
            <Icon name="right" size={16} />
          </a>
        </div>
      </main>
      {code && (
        <Suspense fallback={null}>
          <Source story={story} close={() => show(false)} />
        </Suspense>
      )}
    </div>
  );
}
