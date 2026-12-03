/** Build the demo into one HTML file which opens straight from disk. */
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';

const here = (path) => fileURLToPath(new URL(path, import.meta.url));

const result = await build({
  configFile: false,
  logLevel: 'warn',
  define: { 'process.env.NODE_ENV': '"production"' },
  build: {
    write: false,
    modulePreload: false,
    rollupOptions: { input: here('./main.ts'), output: { format: 'iife', inlineDynamicImports: true } },
  },
});
const code = [result].flat()[0].output.find((chunk) => chunk.type === 'chunk').code;
const page = await readFile(here('./index.html'), 'utf8');
const html = page
  .replace('<script type="module" src="./main.ts"></script>', '')
  // A classic script at the end of the body: module scripts may not load from file://.
  .replace('</body>', () => `<script>${code.replaceAll('</script', '<\\/script')}</script>\n  </body>`);

await mkdir(here('./dist'), { recursive: true });
await writeFile(here('./dist/elastic-zoom.html'), html);
console.log(here('./dist/elastic-zoom.html'));
