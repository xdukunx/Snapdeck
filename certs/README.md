TLS certificates live here and are git-ignored. Generate them with `pnpm certs`
(Tailscale, the default) or `pnpm certs:mkcert` (plain-LAN fallback).
Both Fastify and the Vite dev server read the same files.
