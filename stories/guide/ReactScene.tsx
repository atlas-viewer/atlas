import '../../src/modules/react-reconciler/presets';
import React, { useCallback, useState } from 'react';
import type { RendererStatus } from '../../src/diagnostics';
import { createPortal } from 'react-dom';
import { AtlasAuto } from '../../src/modules/react-reconciler/components/AtlasAuto';
import { AnnotationEditor, useAnnotationEditor } from '../../src/modules/react-reconciler/components/AnnotationEditor';
import { AtlasImage } from '../../src/modules/react-reconciler/components/AtlasImage';
import { createCamera, type AtlasCamera } from '../../src/viewport-camera';
import type { Preset } from '../../src/modules/react-reconciler/presets/_types';
import { Dial } from './Controls';
import { works } from './collection';
import { AnnotationNote, cup } from './Overlays';
import { AnnotationPopup } from '../../src/modules/react-reconciler/components/AnnotationPopup';
import { paper } from './scene';

const MapScene = React.lazy(() => import('./MapScene'));
type Props = {
  ready: (camera: AtlasCamera) => void;
  controls: HTMLElement;
  id: 'react' | 'popup' | 'annotate' | 'mat' | 'renderers' | 'harbor' | 'sailings';
};
const layout = { width: '100%', height: '100%', background: paper, homePadding: 20, maxOverZoom: 5 };

export default function ReactScene({ ready, controls, id }: Props) {
  const [camera, setCamera] = useState<AtlasCamera>();
  const onCreated = useCallback(
    ({ runtime }: Preset) => {
      const next = createCamera(runtime);
      setCamera(next);
      ready(next);
    },
    [ready]
  );
  const props = { ...layout, onCreated };
  if (id === 'harbor' || id === 'sailings')
    return <MapScene historic={id === 'harbor'} controls={controls} onCreated={onCreated} />;
  if (id === 'popup') {
    const { url, width, height } = works.socrates;
    return (
      <AtlasAuto {...props}>
        <AtlasImage src={url} width={width} height={height}>
          <box
            target={cup}
            relativeStyle
            style={{ border: '2px solid white', backgroundColor: 'rgba(255,224,146,.14)' }}
          />
        </AtlasImage>
        {camera && (
          <AnnotationPopup region={cup} placement="right" offset={12}>
            <AnnotationNote camera={camera} />
          </AnnotationPopup>
        )}
      </AtlasAuto>
    );
  }
  if (id === 'annotate') return <Annotations {...props} controls={controls} />;
  if (id === 'renderers') return <Triptych {...props} controls={controls} />;
  if (id === 'mat') return <Mount {...props} controls={controls} />;
  const { url, width, height } = works.park;
  return (
    <AtlasAuto {...props}>
      <AtlasImage src={url} width={width} height={height} />
    </AtlasAuto>
  );
}

type SceneProps = typeof layout & { controls: HTMLElement; onCreated: (preset: Preset) => void };

function Annotations({ controls, ...props }: SceneProps) {
  const { url, width, height } = works.socrates;
  const editor = useAnnotationEditor({
    items: [{ id: 'cup', ...cup }],
    style: { border: '2px solid #fff', backgroundColor: 'rgba(255,225,131,.22)' },
  });
  const active = editor.mode !== 'idle';
  return (
    <>
      <AtlasAuto {...props}>
        <AtlasImage src={url} width={width} height={height} />
        <AnnotationEditor editor={editor} />
      </AtlasAuto>
      {createPortal(
        <div className="choices">
          {editor.selected && <button onClick={editor.removeSelected}>Delete</button>}
          <button aria-pressed={active} onClick={active ? editor.cancel : editor.draw}>
            {editor.mode === 'drawing' ? 'Cancel drawing' : editor.selected ? 'Done' : 'Draw region'}
          </button>
          <span className="count" aria-live="polite">
            {editor.items.length} {editor.items.length === 1 ? 'region' : 'regions'}
          </span>
        </div>,
        controls
      )}
    </>
  );
}

function Mount({ controls, ...props }: SceneProps) {
  const [tilt, setTilt] = useState(-7);
  const { url, width, height } = works.park;
  return (
    <>
      <AtlasAuto {...props}>
        <container id="mat" width={2020} height={1460} clip style={{ backgroundColor: '#fffdf6' }}>
          <container x={80} y={80} width={1860} height={1300} clip>
            <container width={1860} height={1300} rotation={tilt} transformOrigin="center">
              <world-image
                uri={url}
                display={{ width, height }}
                target={{ x: -330, y: -207, width: 2520, height: 1714 }}
              />
            </container>
          </container>
        </container>
      </AtlasAuto>
      {createPortal(<Dial label="Print angle" min={-15} max={15} value={tilt} onChange={setTilt} />, controls)}
    </>
  );
}

const triptychBounds = { x: 0, y: 0, width: 2140, height: 1120 };
const engines = ['Canvas', 'WebGL', 'DOM'] as const;
type Engine = (typeof engines)[number];

const rendererNames = { Canvas: 'canvas', WebGL: 'webgl', DOM: 'dom' } as const;
function Triptych({ controls, ...props }: SceneProps) {
  const [engine, select] = useState<Engine>('Canvas');
  const [status, publish] = useState<RendererStatus>();
  const { url, width, height } = works.wave;
  return (
    <>
      <AtlasAuto
        {...props}
        renderer={rendererNames[engine]}
        onRendererChange={publish}
        resetWorldOnChange={false}
        homePosition={triptychBounds}
      >
        <container width={2140} height={1120} clip>
          {[
            [80, 940],
            [880, 180],
            [2100, 1200],
          ].map(([left, top], i) => (
            <container key={left} x={i * 720} width={700} height={1120} clip>
              <container width={700} height={1120} rotation={(i - 1) * 4} transformOrigin="center">
                <world-image uri={url} display={{ width, height }} target={{ x: -left, y: -top, width, height }} />
              </container>
            </container>
          ))}
        </container>
      </AtlasAuto>
      {createPortal(
        <div className="choices" role="group" aria-label="Renderer">
          {engines.map((name) => (
            <button key={name} aria-pressed={name === engine} onClick={() => select(name)}>
              {name}
            </button>
          ))}
          {(status?.fallback || status?.compositionFallback) && (
            <span role="status" className="count">
              {status.fallback ? 'WebGL unavailable · Canvas' : 'Canvas composition'}
            </span>
          )}
        </div>,
        controls
      )}
    </>
  );
}
