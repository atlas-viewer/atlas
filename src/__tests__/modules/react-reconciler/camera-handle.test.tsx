import React from 'react';
import '../../../modules/react-reconciler/presets';
import { createRoot } from 'react-dom/client';
import { expect, test } from 'vitest';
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
