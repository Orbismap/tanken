import preact from '@preact/preset-vite';
import { defineConfig } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';
import { tankerkoenig } from './worker/tankerkoenig.ts';
import { geoSearch } from './worker/geo.ts';

/** Lokal wie im Worker: /api/live/* beantwortet der Vite-Server selbst (Schlüssel aus TANKERKOENIG_KEY, sonst Demo). */
const liveApi = {
  name: 'tanken-live-api',
  configureServer(server: { middlewares: { use: (fn: (req: any, res: any, next: () => void) => void) => void } }) {
    server.middlewares.use(async (req, res, next) => {
      if (!req.url?.startsWith('/api/live/') && !req.url?.startsWith('/api/geo/')) return next();
      const url = new URL(req.url, 'http://localhost');
      const out = url.pathname.startsWith('/api/geo/') ? await geoSearch(url) : await tankerkoenig(url, process.env.TANKERKOENIG_KEY);
      res.statusCode = out.status;
      out.headers.forEach((v: string, k: string) => res.setHeader(k, v));
      res.end(await out.text());
    });
  },
};

export default defineConfig({
  plugins: [
    liveApi,
    preact(),
    VitePWA({
      registerType: 'autoUpdate',
      includeAssets: ['icon.svg', 'favicon.png', 'icons/*.png'],
      manifest: {
        name: 'Orbis Tanken',
        short_name: 'Tanken',
        description: 'Orbis Tanken: Tankbelege fotografieren, auslesen und auswerten.',
        lang: 'de',
        theme_color: '#0a0f18',
        background_color: '#0a0f18',
        display: 'standalone',
        id: '/',
        scope: '/',
        start_url: '/',
        orientation: 'any',
        icons: [
          { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png', purpose: 'any' },
          { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png', purpose: 'any' },
          { src: 'icons/icon-maskable-512.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
          { src: 'icon.svg', sizes: 'any', type: 'image/svg+xml', purpose: 'any' },
        ],
      },
      workbox: {
        globPatterns: ['**/*.{js,mjs,css,html,svg,woff2}'],
        globIgnores: ['models/**'],
        navigateFallbackDenylist: [/^\/api\//],
        maximumFileSizeToCacheInBytes: 8 * 1024 * 1024,
        // OCR-Laufzeit und Modelle sind groß: beim ersten Laden zwischenspeichern, danach offline.
        runtimeCaching: [
          {
            urlPattern: ({ url }) => url.pathname.endsWith('.wasm') || url.pathname.includes('/models/'),
            handler: 'CacheFirst',
            options: { cacheName: 'ocr-assets', expiration: { maxEntries: 20 } },
          },
        ],
      },
    }),
  ],
  resolve: {
    // Nur die WASM-Variante von ONNX Runtime: die WebGPU-Variante (JSEP) ist 29,5 MB groß und passt nicht
    // unter die 25-MiB-Grenze pro Datei von Cloudflare. PP-OCRv6 tiny ist auf der CPU schnell genug.
    alias: [{ find: /^onnxruntime-web$/, replacement: 'onnxruntime-web/wasm' }],
  },
  worker: { format: 'es' },
  optimizeDeps: { exclude: ['onnxruntime-web', 'zxing-wasm'] },
});
