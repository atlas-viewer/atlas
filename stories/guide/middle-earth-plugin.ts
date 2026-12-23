import type { Plugin } from 'vite';
import { middleEarth } from './middle-earth';

export function journeyResources(): Plugin {
  const files = { 'middle-earth/manifest.json': 'manifest', 'middle-earth/image/info.json': 'info' } as const;
  const json = (origin: string, key: 'manifest' | 'info') =>
    JSON.stringify(middleEarth(origin.replace(/\/$/, '') + '/middle-earth')[key], null, 2);
  return {
    name: 'middle-earth-iiif',
    configureServer(server) {
      server.middlewares.use((req, res, next) => {
        const path = req.url?.split('?')[0].slice(1);
        if (!path || !Object.hasOwn(files, path)) return next();
        res.setHeader('Content-Type', 'application/ld+json');
        res.end(json('http://' + req.headers.host, files[path as keyof typeof files]));
      });
    },
    generateBundle() {
      for (const [fileName, key] of Object.entries(files))
        this.emitFile({
          type: 'asset',
          fileName,
          source: json(process.env.ATLAS_PUBLIC_URL || 'https://atlas-viewer.github.io/atlas', key),
        });
    },
  };
}
