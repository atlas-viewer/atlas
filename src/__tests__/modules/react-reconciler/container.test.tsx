/** @vitest-environment happy-dom */

import React from 'react';
import { expect, test, vi } from 'vitest';
import { BrowserEventManager } from '../../../modules/browser-event-manager/browser-event-manager';
import { CanvasRenderer } from '../../../modules/canvas-renderer/canvas-renderer';
import { ReactAtlas } from '../../../modules/react-reconciler/reconciler';
import type { Box } from '../../../objects/box';
import { Runtime } from '../../../renderer/runtime';
import { DnaFactory } from '../../../utility/precise-dna';
import { World } from '../../../world';
import { AtlasContainer } from '../../../world-objects/container';
import { act, flushRender, renderInAct, setupActEnvironment } from '../../helpers/react-act';

setupActEnvironment();

test.each([
  { world: 'runtime world', explicitWorld: false },
  { world: 'world element', explicitWorld: true },
])('reconciles nested Canvas containers in a $world', async ({ explicitWorld }) => {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 100;
  vi.spyOn(canvas, 'getBoundingClientRect').mockReturnValue({
    x: 0,
    y: 0,
    width: 100,
    height: 100,
    top: 0,
    left: 0,
    right: 100,
    bottom: 100,
    toJSON: () => ({}),
  });
  const context = {
    globalAlpha: 1,
    save: vi.fn(),
    restore: vi.fn(),
    clearRect: vi.fn(),
    setTransform: vi.fn(),
    transform: vi.fn(),
    fillRect: vi.fn(),
  };
  Object.defineProperty(canvas, 'getContext', { value: () => context });
  const renderer = new CanvasRenderer(canvas, { box: true, readiness: 'immediate' });
  const runtime = new Runtime(renderer, new World(100, 100), { x: 0, y: 0, width: 100, height: 100, scale: 1 });
  runtime.stop();
  runtime.manualHomePosition = true;
  const events = new BrowserEventManager(canvas, runtime);
  const outer = React.createRef<AtlasContainer>();
  const inner = React.createRef<AtlasContainer>();
  const red = React.createRef<Box>();
  const blue = React.createRef<Box>();
  const originalHandler = vi.fn();
  const replacementHandler = vi.fn();
  const contextHandler = vi.fn();
  const target = { x: 1, y: 2, width: 4, height: 6 };
  let moveRedBox: (x: number) => void;
  function RedBox() {
    const [x, setX] = React.useState(target.x);
    moveRedBox = setX;
    return <box ref={red} target={{ ...target, x }} style={{ backgroundColor: 'red' }} />;
  }
  const redBox = <RedBox key="red" />;
  const blueBox = <box key="blue" ref={blue} target={target} style={{ backgroundColor: 'blue' }} />;
  const yellowBox = <box key="yellow" target={target} style={{ backgroundColor: 'yellow' }} />;
  const viewport = DnaFactory.singleBox(100, 100);

  function render(content: React.ReactNode) {
    renderInAct(ReactAtlas.render, explicitWorld ? <world>{content}</world> : content, runtime);
    return flushRender();
  }
  function mouse(type: string, clientX: number, clientY: number) {
    canvas.dispatchEvent(new MouseEvent(type, { clientX, clientY }));
  }

  try {
    await render(
      <container ref={outer} x={50} y={20} scale={2} rotation={90} onMouseDown={originalHandler}>
        <container ref={inner} x={5} y={3}>
          {[redBox, blueBox]}
        </container>
      </container>
    );
    expect(outer.current).toBeInstanceOf(AtlasContainer);
    expect(outer.current?.layers).toEqual([inner.current]);
    expect(inner.current?.layers).toEqual([red.current, blue.current]);
    const originalInner = inner.current;
    const originalOuter = outer.current;
    const originalRed = red.current!;
    const originalBlue = blue.current!;

    runtime.render(performance.now());
    expect(context.transform.mock.calls[0][0]).toBeCloseTo(0);
    expect(context.transform.mock.calls[0].slice(1)).toEqual([2, -2, expect.closeTo(0), 44, 30]);
    expect(context.fillRect).toHaveBeenCalledWith(1, 2, 4, 6);
    mouse('mousedown', 34, 36);
    expect(originalHandler).toHaveBeenCalledTimes(1);

    await render(
      <container ref={outer} x={80} y={20} onMouseDown={replacementHandler}>
        <container ref={inner} x={5} y={3} onContextMenu={contextHandler}>
          {[yellowBox, blueBox, redBox]}
        </container>
      </container>
    );
    expect(outer.current).toBe(originalOuter);
    expect(inner.current).toBe(originalInner);
    expect(red.current).toBe(originalRed);
    expect(blue.current).toBe(originalBlue);
    const paints = runtime.world.getPointsAt(viewport);
    expect(paints.map(([object]) => object)).toEqual([inner.current?.layers[0], originalBlue, originalRed]);
    expect(paints[0][3]?.composition?.transform).toEqual([1, 0, 0, 1, 85, 23]);

    mouse('mousedown', 34, 36);
    expect(replacementHandler).toHaveBeenCalledTimes(0);
    mouse('mousedown', 88, 28);
    mouse('contextmenu', 88, 28);
    expect(originalHandler).toHaveBeenCalledTimes(1);
    expect(replacementHandler).toHaveBeenCalledTimes(1);
    expect(contextHandler).toHaveBeenCalledTimes(1);

    const blueDispose = vi.spyOn(originalBlue, 'dispose');
    await render(
      <container ref={outer} x={80} y={20}>
        <container ref={inner} x={5} y={3}>
          {redBox}
        </container>
      </container>
    );
    expect(inner.current?.layers).toEqual([originalRed]);
    expect(blue.current).toBeNull();
    expect(blueDispose).toHaveBeenCalledTimes(1);
    mouse('mousedown', 88, 28);
    mouse('contextmenu', 88, 28);
    expect(replacementHandler).toHaveBeenCalledTimes(1);
    expect(contextHandler).toHaveBeenCalledTimes(1);

    await act(async () => moveRedBox(10));
    expect(runtime.world.getObjectsAt(DnaFactory.singleBox(1, 1, 96, 27), true)[0][1]).toContain(originalRed);

    const redDispose = vi.spyOn(originalRed, 'dispose');
    const onUnmount = vi.fn();
    await act(async () => ReactAtlas.unmountComponentAtNode(runtime, onUnmount));
    expect(onUnmount).toHaveBeenCalledWith(runtime);
    expect(outer.current).toBeNull();
    expect(inner.current).toBeNull();
    expect(red.current).toBeNull();
    expect(runtime.world.renderOrder).toEqual([]);
    expect(runtime.world.getPointsAt(viewport)).toEqual([]);
    expect(redDispose).toHaveBeenCalledTimes(1);
  } finally {
    await act(async () => ReactAtlas.unmountComponentAtNode(runtime));
    events.stop();
    runtime.dispose();
  }
});
