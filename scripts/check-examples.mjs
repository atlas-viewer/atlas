// Check the actual clipboard contents against the package declarations built by tsdown.
import { runnerImport } from 'vite';
import { createRequire } from 'node:module';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

const {
  module: { listings },
} = await runnerImport('./stories/guide/listings.ts', { configFile: false });
const tsc = createRequire(import.meta.url).resolve('typescript/bin/tsc');
const directory = mkdtempSync('.atlas-examples-');
try {
  for (const tab of ['JSX', 'JavaScript']) {
    const jsx = tab === 'JSX';
    const files = Object.entries(listings).map(([id, variants]) => {
      const file = join(directory, id + (jsx ? '.tsx' : '.js'));
      writeFileSync(file, variants[tab].map((section) => section.source).join('\n\n') + '\n');
      return file;
    });
    execFileSync(
      process.execPath,
      [
        tsc,
        '--noEmit',
        '--skipLibCheck',
        '--target',
        'es2022',
        '--module',
        'esnext',
        '--moduleResolution',
        'bundler',
        '--strict',
        ...(jsx ? ['--jsx', 'react-jsx'] : ['--allowJs', '--checkJs', '--noImplicitAny', 'false']),
        ...files,
      ],
      { stdio: 'inherit' }
    );
    console.log('Checked', files.length, tab, 'examples');
  }
} finally {
  rmSync(directory, { recursive: true, force: true });
}
