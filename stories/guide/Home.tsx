import React, { lazy, Suspense, useEffect, useRef, useState } from 'react';
import type { AtlasViewer } from '../../src/atlas';
import { ZoomControls } from './Controls';
import { Icon } from './icons';
import { works } from './collection';
import { fujiCredit, met } from './credits';
import { cloth, details, fujiAtSea, openFujiAtSea } from './fuji-at-sea';
import wave from './art/thumbs/wave.jpg';
import print from './art/thumbs/print.jpg';
import socrates from './art/thumbs/socrates.jpg';
import venice from './art/thumbs/venice.jpg';
import winthrop from './art/thumbs/winthrop.jpg';

const QuickStart = lazy(() => import('./QuickStart'));

/** The current view, written as the camera call that would reproduce it. */
function ViewAsCode({ viewer }: { viewer?: AtlasViewer }) {
  const code = useRef<HTMLElement>(null);
  useEffect(() => {
    if (!viewer) return;
    const { camera } = viewer;
    function update({ isHome, viewport }: ReturnType<typeof camera.read>) {
      const [x, y, width, height] = [viewport.x, viewport.y, viewport.width, viewport.height].map(Math.round);
      code.current!.textContent = isHome
        ? 'camera.home()'
        : `camera.fit({ x: ${x}, y: ${y}, width: ${width}, height: ${height} })`;
    }
    update(camera.read());
    return camera.subscribe(update);
  }, [viewer]);
  return (
    <code ref={code} title="The current view as an Atlas camera call">
      camera.home()
    </code>
  );
}

function Hero() {
  const host = useRef<HTMLDivElement>(null);
  const poster = useRef<HTMLImageElement>(null);
  const [viewer, setViewer] = useState<AtlasViewer>();
  const [detail, setDetail] = useState('');
  const [offline, setOffline] = useState(false);
  useEffect(() => {
    const abort = new AbortController();
    let current: AtlasViewer | undefined;
    async function mount() {
      const [{ atlas }] = await Promise.all([import('../../src/atlas'), poster.current!.decode()]);
      if (abort.signal.aborted) return;
      current = openFujiAtSea(atlas, host.current!, {
        signal: abort.signal,
        onUnavailable: () => setOffline(true),
        label: fujiAtSea.title + ' by ' + fujiAtSea.artist,
        background: cloth,
        controllerConfig: { requireMetaKeyForWheelZoom: true, ignoreSingleFingerTouch: true },
        frameMode: 'demand',
        maxOverZoom: 3,
      });
      setViewer(current);
    }
    mount().catch((error) => {
      if (!abort.signal.aborted) console.warn(error);
    });
    return () => {
      abort.abort();
      current?.destroy();
    };
  }, []);
  const release = () => setDetail('');
  return (
    <section className="hero">
      <div className="intro">
        <h1>Deep zoom for the web</h1>
        <p>
          Atlas is an open-source viewer for high-resolution images, IIIF collections and maps. Use it from JavaScript
          or React.
        </p>
        <div className="calls">
          <a href="#docs">Get started</a>
          <a href="#examples">Browse examples</a>
        </div>
      </div>
      <div className="details" role="group" aria-label={'Details of ' + fujiAtSea.title}>
        {details.map((item) => (
          <button
            key={item.name}
            disabled={!viewer}
            aria-pressed={detail === item.name}
            onClick={() => {
              if (detail === item.name) {
                release();
                viewer?.camera.home({ duration: 900 });
                return;
              }
              setDetail(item.name);
              viewer?.camera.fit(item, { padding: 24, duration: 1200 });
            }}
          >
            <strong>{item.name}</strong>
            <span>{item.note}</span>
          </button>
        ))}
      </div>
      <figure>
        <div className="canvas" onPointerDown={release} onWheel={(e) => e.metaKey && release()} onKeyDown={release}>
          <img ref={poster} src={fujiAtSea.url} alt="" />
          <div ref={host} />
        </div>
        <div className="view">
          <ViewAsCode viewer={viewer} />
          <ZoomControls camera={viewer?.camera} compact onReset={release} />
        </div>
        <figcaption>
          <p>
            <em>{fujiCredit.title}</em> {fujiCredit.byline}. {fujiCredit.rights}
            {offline && ' Some tiles are unavailable, so parts may show a lower-resolution preview.'}
          </p>
          <span>
            {fujiCredit.links.map(({ label, href }) => (
              <a key={label} href={href} target="_blank" rel="noreferrer">
                {label}
              </a>
            ))}
          </span>
        </figcaption>
      </figure>
    </section>
  );
}

const featured = [
  {
    id: 'compare',
    title: 'Compare two impressions',
    description: 'Register separate scans on shared landmarks, then drag a divider between them.',
    image: (
      <div className="split">
        <img src={wave} alt="" loading="lazy" />
        <img src={print} alt="" loading="lazy" />
      </div>
    ),
    credit: 'Hokusai, Under the Wave off Kanagawa. The Met, public domain.',
    links: [
      ['JP1847', met(works.wave.id)],
      ['JP2569', met(works.print.id)],
    ],
  },
  {
    id: 'harbor',
    title: 'Lay a historic sheet over a map',
    description: 'Warp a IIIF scan to its control points and fade it against modern streets.',
    image: <img src={winthrop} alt="" loading="lazy" />,
    credit: 'Winthrop Steamboat Co. sheet. Digital Commonwealth.',
    links: [['Allmaps', 'https://annotations.allmaps.org/maps/a9458d2f895dcdfb']],
  },
  {
    id: 'popup',
    title: 'Pin a note to a detail',
    description: 'Anchor HTML to a region. It follows the painting and stays inside the frame.',
    image: <img src={socrates} alt="" loading="lazy" />,
    credit: 'David, The Death of Socrates. The Met, public domain.',
    links: [['Source', met(works.socrates.id)]],
  },
  {
    id: 'padding',
    title: 'Fit around your interface',
    description: 'Reserve space for captions and panels. The image refits as they open and close.',
    image: <img src={venice} alt="" loading="lazy" />,
    credit: 'Turner, Venice, from the Porch of Madonna della Salute. The Met, public domain.',
    links: [['Source', met(works.venice.id)]],
  },
];

export default function Home() {
  return (
    <main className="home">
      <Hero />
      <section className="featured">
        <header>
          <h2>What you can build</h2>
          <a href="#examples">
            All examples <Icon name="right" size={15} />
          </a>
        </header>
        <div className="works">
          {featured.map(({ id, title, description, image, credit, links }) => (
            <article key={id}>
              <a href={'#' + id}>
                <div className="crop">{image}</div>
                <h3>{title}</h3>
              </a>
              <p>{description}</p>
              <small>
                {credit}{' '}
                {links.map(([label, href]) => (
                  <a key={label} href={href} target="_blank" rel="noreferrer">
                    {label}
                  </a>
                ))}
              </small>
            </article>
          ))}
        </div>
      </section>
      <section className="quick">
        <div>
          <h2>Start with an image service</h2>
          <p>
            This loads the image at the top of the page. A small preview fills the frame at once, and sharper tiles load
            over it as you zoom.
          </p>
          <pre>npm install @atlas-viewer/atlas</pre>
          <a href="#docs">
            Read the guide <Icon name="right" size={15} />
          </a>
        </div>
        <Suspense fallback={<div className="listing" />}>
          <QuickStart />
        </Suspense>
      </section>
    </main>
  );
}
