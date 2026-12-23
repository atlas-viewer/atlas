// Exercise the tarball with its real peer resolution, independent of the workspace.
import { buildSync } from 'esbuild';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, writeFileSync, rmSync, readdirSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createRequire } from 'node:module';
const require = createRequire(import.meta.url);
const scratch = mkdtempSync(join(tmpdir(), 'atlas-packed-'));
const run = (cwd, cmd, args) => execFileSync(cmd, args, { cwd, stdio: 'inherit' });
try {
  if (!process.argv[2])
    run(process.cwd(), 'npm', ['pack', '--silent', '--ignore-scripts', '--pack-destination', scratch]);
  const tarball =
    process.argv[2] ||
    join(
      scratch,
      readdirSync(scratch).find((name) => name.endsWith('.tgz'))
    );
  for (const [version, reconciler] of [
    ['standalone'],
    ['18.2.0', '0.29.0'],
    ['18', '0.29.2'],
    ['19.2.0', '0.33.0'],
    ['19', '0.33.0'],
  ]) {
    const dir = join(scratch, version);
    mkdirSync(dir);
    writeFileSync(join(dir, 'package.json'), JSON.stringify({ private: true, type: 'module' }));
    const peers =
      version === 'standalone'
        ? []
        : [
            'react@' + version,
            'react-dom@' + version,
            '@types/react@' + version.split('.')[0],
            '@types/react-dom@' + version.split('.')[0],
          ];
    run(dir, 'npm', [
      'install',
      '--prefer-offline',
      '--ignore-scripts',
      '--no-fund',
      '--no-audit',
      '--fetch-retries=1',
      tarball,
      ...peers,
    ]);
    // Exercise an existing React app upgrading without an explicit reconciler.
    // Optional peers must leave React-free consumers clean.
    if (reconciler) {
      run(dir, process.execPath, [
        '--input-type=module',
        '-e',
        `
        import assert from 'node:assert/strict';
        await assert.rejects(import('@atlas-viewer/atlas/canvas'), /react-reconciler/);
      `,
      ]);
      run(dir, 'npm', [
        'install',
        '--prefer-offline',
        '--ignore-scripts',
        '--no-audit',
        '--no-fund',
        'react-reconciler@' + reconciler,
      ]);
    }
    const entries = [
      'standalone',
      'scene',
      'core',
      'annotations',
      'comparison',
      'map',
      'maps',
      'allmaps',
      'iiif',
      'diagnostics',
      'renderers',
      'paths',
    ];
    if (reconciler) entries.push('', 'canvas', 'react');
    // Browser bundlers resolve dynamic imports even when the app never calls them.
    buildSync({
      stdin: {
        contents: entries
          .map((entry, i) => `export * as api${i} from '@atlas-viewer/atlas${entry ? '/' + entry : ''}';`)
          .join('\n'),
        resolveDir: dir,
      },
      platform: 'browser',
      format: 'esm',
      bundle: true,
      treeShaking: false,
      write: false,
    });
    if (!peers.length) {
      run(dir, process.execPath, [
        '--input-type=module',
        '-e',
        `
        import assert from 'node:assert/strict';
        import { createRequire } from 'node:module';
        const require = createRequire(import.meta.url);
        for (const peer of ['react','react-dom','react-reconciler','polygon-editor','@iiif/helpers']) assert.throws(()=>require.resolve(peer), {code:'MODULE_NOT_FOUND'});
        for(const entry of ['standalone','scene','core','annotations','comparison','map','maps','allmaps','iiif','diagnostics','renderers']){
          const name='@atlas-viewer/atlas/'+entry;
          for(const api of [require(name), await import(name)]) {
            if(entry === 'scene') {
              assert.equal(typeof api.Geometry,'function');
              assert.equal(typeof api.createSceneGeometry,'function');
            }
          }
        }
      `,
      ]);
      run(dir, 'npm', [
        'install',
        '--prefer-offline',
        '--ignore-scripts',
        '--no-audit',
        '--no-fund',
        'polygon-editor@1.0.0',
      ]);
      run(dir, process.execPath, [
        '--input-type=module',
        '-e',
        `
        import assert from 'node:assert/strict';
        import { createRequire } from 'node:module';
        const name = '@atlas-viewer/atlas/polygon-editor';
        for(const api of [createRequire(import.meta.url)(name), await import(name)]) {
          assert.equal(typeof api.createPolygonEditor,'function');
        }
      `,
      ]);
      continue;
    }
    // A React viewer must also work without the optional editor installed.
    run(dir, process.execPath, [
      '--input-type=module',
      '-e',
      `
      import assert from 'node:assert/strict';
      import {createRequire} from 'node:module';
      const require = createRequire(import.meta.url);
      assert.throws(()=>require.resolve('polygon-editor'), {code:'MODULE_NOT_FOUND'});
      for (const entry of ['','/react','/canvas']) {
        const name = '@atlas-viewer/atlas'+entry;
        require(name);
        await import(name);
      }
    `,
    ]);
    run(dir, 'npm', [
      'install',
      '--prefer-offline',
      '--ignore-scripts',
      '--no-audit',
      '--no-fund',
      'polygon-editor@1.0.0',
    ]);
    writeFileSync(
      join(dir, 'consumer.tsx'),
      `
      import { useResizeWorldItem, AtlasAuto } from '@atlas-viewer/atlas/canvas';
      import { useCamera } from '@atlas-viewer/atlas';
      import { createHelper } from 'polygon-editor';
      import { PolygonEditor, usePolygonEditorInput } from '@atlas-viewer/atlas/polygon-editor/react';
      function ExistingOverlay({helper, enabled}: {helper: ReturnType<typeof createHelper>, enabled: boolean}) {
        usePolygonEditorInput({helper, enabled, background:'select', cursor:false});
        return null;
      }
      function Handles(){
        const { mouseEvent, getHandleProps } = useResizeWorldItem({ x:0,y:0,width:30,height:10 }, () => {});
        const drag = mouseEvent('translate');
        return <><div onMouseDown={drag} onTouchStart={drag}/><div {...getHandleProps('east')}/></>;
      }
      function Scene(){
        const camera=useCamera();
        return <AtlasAuto width={400} height={200} camera={camera} interactionMode="popmotion">
          <PolygonEditor initialShape={{open:true,points:[]}} onChange={shape => console.log(shape.points)} />
          <world-object width={400} height={200}><box target={{x:0,y:0,width:40,height:20}}/></world-object>
        </AtlasAuto>;
      }
    `
    );
    run(dir, process.execPath, [
      require.resolve('typescript/bin/tsc'),
      '--noEmit',
      '--jsx',
      'react-jsx',
      '--strict',
      '--target',
      'es2022',
      '--module',
      'nodenext',
      'consumer.tsx',
    ]);
    run(dir, process.execPath, [
      '--input-type=module',
      '-e',
      `
      import * as root from '@atlas-viewer/atlas';
      import * as canvas from '@atlas-viewer/atlas/canvas';
      import * as scene from '@atlas-viewer/atlas/scene';
      import React from 'react';
      import assert from 'node:assert/strict';
      import {setTimeout as delay} from 'node:timers/promises';
      for(const key of ['AtlasContext','ReactAtlas','World','useCamera']) {
        assert.ok(root[key],key);
        assert.equal(root[key],canvas[key],key);
      }
      assert.equal(scene.World,canvas.World);
      const editorName='@atlas-viewer/atlas/polygon-editor/react';
      const {createRequire}=await import('node:module');
      for(const api of [createRequire(import.meta.url)(editorName), await import(editorName)]) {
        assert.ok(api.PolygonEditor);
        assert.equal(typeof api.usePolygonEditorInput,'function');
      }
      const runtime={world:new scene.World()};
      for(const width of [100,200]){
        canvas.ReactAtlas.render(React.createElement('world-object',{width,height:50}),runtime);
        for(let i=0;i<50 && runtime.world.getObjects()[0]?.width!==width;i++)await delay(10);
        assert.equal(runtime.world.getObjects()[0]?.width,width);
      }
      await new Promise(resolve=>root.ReactAtlas.unmountComponentAtNode(runtime,resolve));
      assert.equal(runtime.world.getObjects().filter(Boolean).length,0);
      console.log('Packed Atlas mount, update and teardown passed with React', React.version);
    `,
    ]);
  }
} finally {
  rmSync(scratch, { recursive: true, force: true });
}
