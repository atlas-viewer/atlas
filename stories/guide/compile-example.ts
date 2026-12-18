// Vite only. Each variant is a separate lazy chunk, built from the same text as Copy code.
import { build } from 'esbuild';
import { resolve } from 'node:path';

export async function compileExample(source: string, jsx: boolean) {
  let contents = source;
  if (jsx) {
    const component = source.match(/export (?:function|const) (\w+)/)?.[1];
    if (!component) throw new Error('The JSX example must export a component');
    contents += `
      import { createRoot } from 'react-dom/client'
      createRoot(document.getElementById('viewer')!).render(<${component}/>)
    `;
  }
  const result = await build({
    stdin: { contents, loader: jsx ? 'tsx' : 'js', resolveDir: process.cwd() },
    bundle: true,
    write: false,
    minify: true,
    format: 'esm',
    target: 'es2022',
    jsx: 'automatic',
    define: { 'process.env.NODE_ENV': '"production"' },
    plugins: [
      {
        name: 'atlas-local-entries',
        setup(build) {
          build.onResolve({ filter: /^@atlas-viewer\/atlas(\/[a-z-]+)*$/ }, ({ path }) => ({
            path: resolve('src', (path.split('/').slice(2).join('-') || 'index') + '.ts'),
          }));
        },
      },
    ],
  });
  return result.outputFiles[0].text;
}
