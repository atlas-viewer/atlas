import React from 'react';
import { afterEach, expect, test } from 'vitest';
import { act, flushRender, renderInAct, setupActEnvironment } from '../../helpers/react-act';
import { Runtime } from '../../../renderer/runtime';
import type { Renderer } from '../../../renderer/renderer';
import { World } from '../../../world';
import type { Paint } from '../../../world-objects/paint';
import { ReactAtlas } from '../../../modules/react-reconciler/reconciler';
import { AtlasContext } from '../../../modules/react-reconciler/components/AtlasContext';
import { RegionHighlight } from '../../../modules/react-reconciler/components/RegionHighlight';
import { DrawBox } from '../../../modules/react-reconciler/components/BoxDraw';
import { ModeProvider } from '../../../modules/react-reconciler/hooks/use-mode';
import { useControlledAnnotationList } from '../../../modules/react-reconciler/hooks/use-controlled-annotation-list';
import type { PositionPair } from '../../../types';

setupActEnvironment();

class MockRenderer implements Renderer {
  beforeFrame(): void {}
  paint(): void {}
  afterFrame(): void {}
  getScale(): number {
    return 1;
  }
  prepareLayer(): void {}
  finishLayer(): void {}
  afterPaintLayer(): void {}
  pendingUpdate(): boolean {
    return false;
  }
  getPointsAt(world: World, target: any, aggregate: any, scaleFactor: number): Paint[] {
    return world.getPointsAt(target, aggregate, scaleFactor);
  }
  getViewportBounds(): PositionPair | null {
    return null;
  }
  isReady(): boolean {
    return true;
  }
  resize(): void {}
  reset(): void {}
  getRendererScreenPosition() {
    return { x: 0, y: 0, top: 0, left: 0, width: 100, height: 100 };
  }
}

const first = { id: 'first', x: 10, y: 10, width: 20, height: 20 };
const second = { id: 'second', x: 50, y: 10, width: 20, height: 20 };
type AnnotationList = ReturnType<typeof useControlledAnnotationList>;

let runtime: Runtime | undefined;

function Annotations({ report }: { report: (list: AnnotationList) => void }) {
  const list = useControlledAnnotationList([first, second]);
  report(list);
  const drawing = list.isEditing && !list.selectedAnnotation;
  return (
    <AtlasContext.Provider value={{ runtime: runtime! } as any}>
      <ModeProvider mode={list.isEditing ? 'sketch' : 'explore'}>
        <world onClick={list.selectedAnnotation ? list.onDeselect : undefined}>
          {drawing && <DrawBox onCreate={list.onCreateNewAnnotation} />}
          {list.annotations.map((region) => (
            <RegionHighlight
              key={region.id}
              region={region}
              style={{ backgroundColor: 'orange', outline: '2px solid red' }}
              isEditing={list.selectedAnnotation === region.id}
              onSave={list.onUpdateAnnotation}
              onClick={(annotation) => {
                if (!drawing) list.editAnnotation(annotation.id);
              }}
            />
          ))}
        </world>
      </ModeProvider>
    </AtlasContext.Provider>
  );
}

function click(x: number, y: number) {
  act(() => {
    runtime!.world.propagatePointerEvent('onClick', { preventDefault() {} } as MouseEvent, x, y);
  });
}

afterEach(() => {
  const mountedRuntime = runtime;
  if (mountedRuntime) act(() => ReactAtlas.unmountComponentAtNode(mountedRuntime));
  runtime = undefined;
});

test('annotation clicks select and switch, while background clicks only exit a selected edit', async () => {
  runtime = new Runtime(new MockRenderer(), new World(100, 100), { x: 0, y: 0, width: 100, height: 100, scale: 1 });
  runtime.stop();
  let list: AnnotationList | undefined;
  renderInAct(ReactAtlas.render, <Annotations report={(value) => (list = value)} />, runtime!);
  await flushRender();

  click(15, 15);
  await flushRender();
  expect(list!.selectedAnnotation).toBe('first');
  expect(list!.isEditing).toBe(true);

  // The portal takes over the live bounds, keeping one styled box through a drag.
  const layers = runtime.world.getObjects()[0]!.layers;
  expect(layers).toHaveLength(1);
  expect(layers[0]).toMatchObject({
    props: { html: true, style: { backgroundColor: 'orange', outline: '2px solid red' } },
  });

  // Clicking an already selected region should still stop propagation in sketch mode.
  click(15, 15);
  await flushRender();
  expect(list!.selectedAnnotation).toBe('first');

  click(55, 15);
  await flushRender();
  expect(list!.selectedAnnotation).toBe('second');
  expect(list!.isEditing).toBe(true);

  click(90, 90);
  await flushRender();
  expect(list!.selectedAnnotation).toBeUndefined();
  expect(list!.isEditing).toBe(false);

  act(() => list!.addNewAnnotation());
  await flushRender();
  expect(list!.selectedAnnotation).toBeUndefined();
  expect(list!.isEditing).toBe(true);

  click(90, 90);
  await flushRender();
  expect(list!.selectedAnnotation).toBeUndefined();
  expect(list!.isEditing).toBe(true);
});
