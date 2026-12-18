import { journeyResources } from "./stories/guide/middle-earth-plugin";
import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import storylitePlugin from '@storylite/vite-plugin';
import { runnerImport } from 'vite';
import { compileExample } from './stories/guide/compile-example';
import { resolve } from 'node:path';

export default defineConfig({
  build: {
    rollupOptions: {
      input: {
        main: resolve(__dirname, 'index.html'),
        lab: resolve(__dirname, 'lab.html'),
        nested: resolve(__dirname, 'canvas.html'),
      },
    },
    outDir: './storybook-static',
  },
  plugins: [
    journeyResources(),
    {
      name: 'atlas-example-listings',
      resolveId(id) {
        if (id === 'virtual:atlas-listings' || id.startsWith('virtual:atlas-run/')) return '\0' + id;
      },
      async load(id) {
        const run = id.startsWith('\0virtual:atlas-run/');
        if (!run && id !== '\0virtual:atlas-listings') return;
        const file = resolve(__dirname, 'stories/guide/listings.ts');
        const { module, dependencies } = await runnerImport<typeof import('./stories/guide/listings')>(file, {
          configFile: false,
        });
        this.addWatchFile(file);
        for (const dependency of dependencies) this.addWatchFile(dependency);
        const { listings } = module;
        if (run) {
          const [, name, language] = id.split('/');
          if (language !== 'JSX' && language !== 'JavaScript') throw new Error('Invalid example language');
          const source = listings[name][language].map((part) => part.source).join('\n\n');
          return 'export default ' + JSON.stringify(await compileExample(source, language === 'JSX'));
        }
        const loaders = Object.keys(listings).flatMap((name) =>
          ['JSX', 'JavaScript'].map((language) => {
            const key = name + '/' + language;
            return JSON.stringify(key) + ':()=>import(' + JSON.stringify('virtual:atlas-run/' + key) + ')';
          })
        );
        return (
          'export const listings = ' + JSON.stringify(listings) + '; export const runners = {' + loaders.join(',') + '}'
        );
      },
    },
    storylitePlugin({
      stories: 'stories/**/*.stories.tsx', // relative to process.cwd()
    }),
    react({
      fastRefresh: !process.env.VITEST,
    }),
  ],
  test: {
    include: ['**/*.{test,tests,spec}.{js,mjs,cjs,ts,mts,cts,jsx,tsx}'],
    environment: 'happy-dom', // or 'jsdom', 'node'
    globals: true,
  },
  server: {
    port: 3010,
  },
});
