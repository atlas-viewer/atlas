import React, { useEffect, useRef, useState } from 'react';
import { works } from './collection';
import { ZoomControls } from './Controls';
import { Icon } from './icons';
import harbor from './art/winthrop.jpg';
import type { AtlasViewer } from '../../src/atlas';

function Print() {
  const host = useRef<HTMLDivElement>(null);
  const [viewer, setViewer] = useState<AtlasViewer>();
  useEffect(() => {
    const abort = new AbortController();
    let current: AtlasViewer | undefined;
    async function mount() {
      const { atlas } = await import('../../src/atlas');
      if (abort.signal.aborted) return;
      const view = await atlas.image(host.current!, works.wave.url, {
        signal: abort.signal,
        label: works.wave.title,
        background: '#e9e4d3',
        controllerConfig: { requireMetaKeyForWheelZoom: true, ignoreSingleFingerTouch: true },
        frameMode: 'demand',
        maxOverZoom: 5,
      });
      if (abort.signal.aborted) return view.destroy();
      current = view;
      setViewer(view);
    }
    mount().catch((error) => {
      if (!abort.signal.aborted) console.warn(error);
    });
    return () => {
      abort.abort();
      current?.destroy();
    };
  }, []);
  return (
    <figure>
      <div className="print" style={{ backgroundImage: 'url(' + works.wave.url + ')' }}>
        <div ref={host} />
        {viewer && <ZoomControls camera={viewer.camera} compact />}
      </div>
      <figcaption>
        <em>{works.wave.title}</em> · Hokusai{' '}
        <a href="https://www.metmuseum.org/art/collection/search/45434">
          The Met <Icon name="link" size={13} />
        </a>
      </figcaption>
    </figure>
  );
}

const featured = [
  ['popup', 'Annotation popups', 'Keep a note beside a detail as the viewer moves.', works.socrates.url],
  ['harbor', 'Historic maps', 'Align a nineteenth-century chart with modern streets.', harbor],
  ['padding', 'Responsive layouts', 'Make room for a caption as it opens and closes.', works.venice.url],
];
export default function Home() {
  return (
    <main className="home">
      <section className="hero">
        <div>
          <h1>
            Zoom into
            <br />
            <em>every detail.</em>
          </h1>
          <p>
            Atlas is an open-source deep zoom viewer for high-resolution images, IIIF collections and maps. Build with
            JavaScript or React.
          </p>
          <div className="calls">
            <a href="#docs">
              Get started <Icon name="right" size={16} />
            </a>
            <a href="#examples">Explore examples</a>
          </div>
        </div>
        <Print />
      </section>
      <section className="featured">
        <header>
          <h2>Explore Atlas</h2>
          <a href="#examples">
            All examples <Icon name="right" size={15} />
          </a>
        </header>
        <div>
          {featured.map(([id, title, description, url]) => (
            <a key={id} href={'#' + id}>
              <img src={url} alt="" loading="lazy" />
              <strong>
                {title}
                <Icon name="right" size={16} />
              </strong>
              <p>{description}</p>
            </a>
          ))}
        </div>
      </section>
    </main>
  );
}
