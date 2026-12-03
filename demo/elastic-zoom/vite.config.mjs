import { fileURLToPath } from 'node:url';
import { defineConfig } from 'vite';

export default defineConfig({
  root: fileURLToPath(new URL('.', import.meta.url)),
  server: {
    // Listen on the local network too, so a phone can open the demo.
    host: true,
    port: 5199,
    allowedHosts: ['.local'],
  },
});
