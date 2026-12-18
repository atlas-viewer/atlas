import assert from 'node:assert/strict';
import { cpSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { tmpdir } from 'node:os';
import { dirname, join, resolve, sep } from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const args = process.argv.slice(2);
if (args.length && (args.length !== 2 || args[0] !== '--root')) {
  throw new Error('Usage: node scripts/check-standalone.mjs [--root <built package root>]');
}
const root = args.length ? resolve(args[1]) : resolve(dirname(fileURLToPath(import.meta.url)), '..');
const sourceRequire = createRequire(join(root, 'package.json'));
const pkg = JSON.parse(readFileSync(join(root, 'package.json'), 'utf8'));
const temp = mkdtempSync(join(tmpdir(), 'atlas-standalone-consumer-'));
const packageDir = join(temp, 'node_modules', ...pkg.name.split('/'));
const forbidden = /^(?:react|react-dom|react-reconciler|@types\/react|@types\/react-dom)(?:\/|$)/;

// Copy installed production dependencies, never symlinks, to prevent resolution
// from escaping into the repository's development node_modules.
const copied = new Map();
function packageManifest(name, from) {
  try {
    return from.resolve(`${name}/package.json`);
  } catch {
    let directory = dirname(from.resolve(name));
    while (true) {
      const file = join(directory, 'package.json');
      if (existsSync(file) && JSON.parse(readFileSync(file, 'utf8')).name === name) return file;
      const parent = dirname(directory);
      if (directory === parent) throw new Error(`Cannot find package.json for ${name}`);
      directory = parent;
    }
  }
}
function copyDependency(name, from) {
  assert(!forbidden.test(name), `React dependency included in standalone consumer: ${name}`);
  const manifest = packageManifest(name, from);
  const dependency = JSON.parse(readFileSync(manifest, 'utf8'));
  const previous = copied.get(name);
  if (previous) {
    assert.equal(previous, dependency.version, `Conflicting installed versions of ${name}`);
    return;
  }
  copied.set(name, dependency.version);
  const source = dirname(manifest);
  const target = join(temp, 'node_modules', ...name.split('/'));
  mkdirSync(dirname(target), { recursive: true });
  cpSync(source, target, {
    recursive: true,
    dereference: true,
    filter: (path) => !path.slice(source.length).split(sep).includes('node_modules'),
  });
  const requireDependency = createRequire(manifest);
  for (const child of Object.keys(dependency.dependencies || {})) copyDependency(child, requireDependency);
}
function run(command, args) {
  const result = spawnSync(command, args, { cwd: temp, encoding: 'utf8' });
  if (result.error) throw result.error;
  if (result.status !== 0) throw new Error(`${command} ${args.join(' ')} failed:\n${result.stdout}${result.stderr}`);
  if (result.stdout) process.stdout.write(result.stdout);
  if (result.stderr) process.stderr.write(result.stderr);
}

try {
  mkdirSync(packageDir, { recursive: true });
  cpSync(join(root, 'dist'), join(packageDir, 'dist'), { recursive: true });
  cpSync(join(root, 'package.json'), join(packageDir, 'package.json'));
  for (const name of Object.keys(pkg.dependencies || {})) copyDependency(name, sourceRequire);
  for (const name of ['react', 'react-dom', 'react-reconciler', '@types/react', '@types/react-dom']) {
    assert(!existsSync(join(temp, 'node_modules', ...name.split('/'))), `${name} is installed in consumer`);
  }
  writeFileSync(join(temp, 'package.json'), JSON.stringify({ private: true, type: 'module' }));
  const extraImports = [
    'core',
    'iiif',
    'maps',
    'scene',
    'paths',
    'comparison',
    'annotations',
    'map',
    'allmaps',
    'renderers',
    'diagnostics',
  ].map((entry) => pkg.name + '/' + entry);
  const runtimeCheck = `
    if (typeof atlas.World !== 'function' || typeof atlas.atlas !== 'function') throw new Error('Missing standalone exports');
    const world = new atlas.World();
    if (!world || typeof world.getObjects !== 'function') throw new Error('World cannot be constructed');
  `;
  writeFileSync(
    join(temp, 'consumer.mjs'),
    `import * as atlas from ${JSON.stringify(pkg.name + '/standalone')};\n${extraImports
      .map((name) => `import ${JSON.stringify(name)};`)
      .join('\n')}\n${runtimeCheck}`
  );
  writeFileSync(
    join(temp, 'consumer.cjs'),
    `const atlas = require(${JSON.stringify(pkg.name + '/standalone')});\n${extraImports
      .map((name) => `require(${JSON.stringify(name)});`)
      .join('\n')}\n${runtimeCheck}`
  );
  run(process.execPath, ['consumer.mjs']);
  run(process.execPath, ['consumer.cjs']);
  console.log('Standalone ESM and CommonJS runtime consumers passed without React.');
  const typedConsumer =
    extraImports.map((name, i) => `import * as feature${i} from "${name}"; void feature${i};`).join('\n') +
    `import { createViewer, AtlasContainer, type ViewerOptions } from ${JSON.stringify(
      pkg.name + '/core'
    )};\nimport { getImageServicePreloadUrls } from ${JSON.stringify(
      pkg.name + '/iiif'
    )};\nimport * as maps from ${JSON.stringify(
      pkg.name + '/maps'
    )};\nvoid [createViewer, AtlasContainer, getImageServicePreloadUrls, maps];\nconst viewerOptions: ViewerOptions = {}; void viewerOptions;\nimport { World, atlas, type AtlasOptions } from ${JSON.stringify(
      pkg.name + '/standalone'
    )};\nconst world: World = new World();\nconst options: Partial<AtlasOptions> = {};\nvoid [world, options, atlas];\n`;
  writeFileSync(join(temp, 'consumer.mts'), typedConsumer);
  writeFileSync(join(temp, 'consumer.cts'), typedConsumer);
  writeFileSync(
    join(temp, 'tsconfig.json'),
    JSON.stringify({
      compilerOptions: {
        strict: true,
        noEmit: true,
        skipLibCheck: false,
        module: 'NodeNext',
        moduleResolution: 'NodeNext',
        target: 'ES2022',
        lib: ['ES2022', 'DOM', 'DOM.Iterable'],
        types: [],
      },
      files: ['consumer.mts', 'consumer.cts'],
    })
  );
  run(process.execPath, [sourceRequire.resolve('typescript/bin/tsc'), '-p', 'tsconfig.json']);
  console.log('Standalone ESM, CommonJS and strict TypeScript consumers passed without React.');
} finally {
  rmSync(temp, { recursive: true, force: true });
}
