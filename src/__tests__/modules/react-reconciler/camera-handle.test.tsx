import React from 'react';
import '../../../modules/react-reconciler/presets';
import { createRoot } from 'react-dom/client';
import { expect, test, vi } from 'vitest';
import { Atlas } from '../../../modules/react-reconciler/Atlas';
import { useCamera, useCameraState, type CameraHandle } from '../../../modules/react-reconciler/hooks/use-camera';
import { act, setupActEnvironment } from '../../helpers/react-act';
setupActEnvironment();

test('camera stays connected across renders and exposes selected state to external controls',async()=>{
  const host=document.createElement('div');
  const root=createRoot(host);
  let camera!:CameraHandle;
  function Scene({mounted}:{mounted:boolean}){
    camera=useCamera();
    const rotation=useCameraState(camera,view=>view.rotation);
    return <><output>{rotation??'waiting'}</output>{mounted && <Atlas camera={camera} width={400} height={300} renderPreset="static-preset"><world-object id="print" width={800} height={600}/></Atlas>}</>
  }
  try {
    await act(async()=>root.render(<Scene mounted/>));
    const initial=camera;
    expect(host.querySelector('output')!.textContent).toEqual('0');
    await act(async()=>root.render(<Scene mounted={false}/>));
    expect(host.querySelector('output')!.textContent).toEqual('waiting');
    await act(async()=>root.render(<Scene mounted/>));
    expect(camera).toBe(initial);
    expect(camera.read().zoom).toBeCloseTo(1);
  } finally { await act(async()=>root.unmount()); }
});

test('a remounted camera selector observes a return to the previous subscription’s last viewport', async () => {
  const raf = vi.spyOn(window, 'requestAnimationFrame').mockReturnValue(1);
  const host = document.createElement('div');
  const root = createRoot(host);
  let runtime!: import('../../../renderer/runtime').Runtime;
  const created = (ctx: { runtime: typeof runtime }) => {
    runtime = ctx.runtime;
  };
  function Label({ camera }: { camera: CameraHandle }) {
    return <output>{useCameraState(camera, (state) => state.viewport.x)}</output>;
  }
  function Scene({ show }: { show: boolean }) {
    const camera = useCamera();
    return (
      <>
        <Atlas camera={camera} onCreated={created} width={400} height={300} renderPreset="static-preset">
          <world-object width={800} height={600} />
        </Atlas>
        {show && <Label camera={camera} />}
      </>
    );
  }
  const pan = (x: number) =>
    act(async () => {
      runtime.setViewport({ x, y: 100, width: 400, height: 300 });
      runtime.updateNextFrame();
      runtime.render(performance.now());
    });
  try {
    await act(async () => root.render(<Scene show />));
    runtime.render(performance.now());
    await pan(100);
    await act(async () => root.render(<Scene show={false} />));
    await pan(135);
    await act(async () => root.render(<Scene show />));
    expect(host.querySelector('output')!.textContent).toBe('135');
    await pan(100);
    expect(host.querySelector('output')!.textContent).toBe('100');
  } finally {
    await act(async () => root.unmount());
    raf.mockRestore();
  }
});
