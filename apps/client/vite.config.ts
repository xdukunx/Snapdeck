import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import tailwindcss from '@tailwindcss/vite';
import react from '@vitejs/plugin-react';
import { defineConfig, loadEnv } from 'vite';
import { VitePWA } from 'vite-plugin-pwa';
// Same discovery code Fastify uses, so dev and prod serve the identical certificate.
import { resolveTls, type TlsOptions } from '../server/src/tls.ts';

const ROOT = resolve(fileURLToPath(new URL('.', import.meta.url)), '../..');

export default defineConfig(({ mode }) => {
  const env = loadEnv(mode, ROOT, '');
  const tls = resolveTls({
    rootDir: ROOT,
    mode: (env.TLS_MODE as TlsOptions['mode']) || 'auto',
    certPath: env.TLS_CERT,
    keyPath: env.TLS_KEY,
  });
  const serverPort = Number(env.PORT || 7420);
  const devPort = Number(env.CLIENT_DEV_PORT || 5173);
  // Proxy to loopback; the cert names a public host, so skip verification on this hop only.
  const target = `${tls ? 'https' : 'http'}://127.0.0.1:${serverPort}`;

  return {
    envDir: ROOT,
    plugins: [
      react(),
      tailwindcss(),
      VitePWA({
        registerType: 'autoUpdate',
        injectRegister: 'auto',
        includeAssets: ['icons/apple-touch-icon.png', 'icons/favicon.png'],
        manifest: {
          name: 'Snapdeck',
          short_name: 'Snapdeck',
          description: 'Stream deck and broadcast switcher for your PC',
          display: 'standalone',
          orientation: 'any',
          start_url: '/',
          scope: '/',
          background_color: '#0a0a0b',
          theme_color: '#0a0a0b',
          icons: [
            { src: 'icons/icon-192.png', sizes: '192x192', type: 'image/png' },
            { src: 'icons/icon-512.png', sizes: '512x512', type: 'image/png' },
            { src: 'icons/icon-512-maskable.png', sizes: '512x512', type: 'image/png', purpose: 'maskable' },
          ],
        },
        workbox: {
          globPatterns: ['**/*.{js,css,html,png,svg,webmanifest}'],
          navigateFallback: '/index.html',
          navigateFallbackDenylist: [/^\/api\//, /^\/ws/, /^\/host/],
          cleanupOutdatedCaches: true,
        },
      }),
    ],
    server: {
      host: true,
      port: devPort,
      strictPort: true,
      https: tls ? { cert: tls.cert, key: tls.key } : undefined,
      allowedHosts: [...(tls?.dnsNames ?? []), '.local', '.ts.net', 'localhost'],
      proxy: {
        '/api': { target, secure: false, xfwd: true },
        '/ws': { target, ws: true, secure: false, xfwd: true },
      },
    },
    preview: {
      host: true,
      https: tls ? { cert: tls.cert, key: tls.key } : undefined,
    },
    build: {
      target: 'safari16',
      sourcemap: true,
    },
  };
});
