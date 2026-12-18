import { createRoot } from 'react-dom/client';
import { Vault } from '@iiif/helpers/vault';
import { CanvasContext, VaultProvider } from 'react-iiif-vault';
import { AtlasAuto, AtlasImage } from '@atlas-viewer/atlas/canvas';
import { exhibitionImageCropEditor } from './src/right-panels/ExhibitionImageCropEditor';

const manifestId = 'https://local.test/manifest';
const canvasId = manifestId + '/canvas';
const annotationId = canvasId + '/page/annotation';
const serviceId = 'https://local.test/image';
const rotation = (window as any).cropRotation;
const parentImage = 'https://local.test/parent.jpg';
const vault = new Vault({ history: true });
vault.loadManifestSync(manifestId, {
  id: manifestId,
  type: 'Manifest',
  label: { en: ['Crop'] },
  items: [
    {
      id: canvasId,
      type: 'Canvas',
      width: 150,
      height: 300,
      items: [
        {
          id: canvasId + '/page',
          type: 'AnnotationPage',
          items: [
            {
              id: annotationId,
              type: 'Annotation',
              motivation: 'painting',
              target: canvasId,
              body: {
                type: 'SpecificResource',
                selector: { type: 'ImageApiSelector', region: '100,200,300,150', rotation },
                source: {
                  id: serviceId + '/100,200,300,150/max/' + rotation + '/default.jpg',
                  type: 'Image',
                  width: 150,
                  height: 300,
                  format: 'image/jpeg',
                  service: [{ id: serviceId, type: 'ImageService3', profile: 'level2', width: 1000, height: 800 }],
                },
              },
            },
          ],
        },
      ],
    },
  ],
} as any);
vault.history!.clear();
const editor = {
  annotation: { target: { getSourceId: () => canvasId } },
  ref: () => ({ id: annotationId, type: 'Annotation' }),
};
Object.assign(window, {
  cropEditor: editor,
  cropVault: vault,
  manifestId,
  canvasId,
  readRegion: () =>
    vault.toPresentation3<any>({ id: manifestId, type: 'Manifest' }).items[0].items[0].items[0].body.selector.region,
});
const Component = exhibitionImageCropEditor.component;
createRoot(document.getElementById('root')!).render(
  <VaultProvider vault={vault}>
    <CanvasContext canvas={canvasId}>
      <section id="parent">
        <AtlasAuto
          onCreated={({ runtime }) => {
            (window as any).parentRuntime = runtime;
          }}
          homePosition={{ x: 0, y: 0, width: 500, height: 320 }}
        >
          <AtlasImage src={parentImage} width={500} height={320} />
        </AtlasAuto>
      </section>
      <Component />
    </CanvasContext>
  </VaultProvider>
);
