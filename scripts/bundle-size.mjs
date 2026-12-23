// Measure a consuming ESM app, including transitive dependencies except framework peers.
import { build, version } from 'esbuild';
import { resolve } from 'node:path';
import { existsSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
const cases = [
  ['standalone', 'atlas'],
  ['index', 'AtlasAuto'],
  ['index', 'AtlasAuto,presets'],
  ['canvas', 'AtlasAuto'],
  ['standalone', 'World'],
  ['scene', 'World'],
  ['paths', 'createPath'],
  ['canvas', 'AtlasAuto,Path,Marker,useCameraTour,useTourState'],
  ['core', 'createViewer'],
  ['iiif', 'loadIIIFImageResource'],
  ['maps', 'createMapProjection'],
  ['comparison', 'compareImages'],
  ['annotations', 'createAnnotationEditor'],
  ['polygon-editor', 'createPolygonEditor'],
  ['polygon-editor-react', 'usePolygonEditorInput'],
  ['polygon-editor-react', 'PolygonEditor'],
  ['diagnostics', 'getDiagnostics'],
  ['map', 'createMap'],
  ['renderers', 'createRendererViewer'],
];
console.log('esbuild', version, 'bytes (minified / gzip)');
for (const dir of process.argv.length > 2 ? process.argv.slice(2) : ['dist']) {
  console.log(dir);
  for (const [entry, symbol] of cases) {
    const path = resolve(dir, entry + '.js');
    if (!existsSync(path)) continue;
    const result = await build({
      stdin: { contents: `export { ${symbol} } from ${JSON.stringify(path)}`, resolveDir: process.cwd() },
      external: ['react', 'react-dom', 'react-reconciler', 'scheduler', '@iiif/helpers'],
      nodePaths: [resolve('node_modules')],
      minify: true,
      target: 'es2020',
      format: 'esm',
      platform: 'browser',
      bundle: true,
      write: false,
      logLevel: 'silent',
      legalComments: 'none',
    }).catch((error) => {
      // Older releases may have the entry but lack a newly added symbol.
      if (
        process.argv.length > 2 &&
        error.errors?.length &&
        error.errors.every((e) => e.location?.file === '<stdin>' && e.text.startsWith('No matching export'))
      )
        return;
      throw error;
    });
    if (!result) continue;
    const bytes = result.outputFiles[0].contents;
    console.log(entry, symbol, bytes.length, gzipSync(bytes, { level: 9 }).length);
  }
}
