import { hostname } from 'node:os';
import { Bonjour, type Service } from 'bonjour-service';

/**
 * Advertises the server as _snapdeck._tcp (and _https/_http) on the LAN
 * adapter only, so WSL/Hyper-V virtual adapters never leak into answers.
 * Windows itself already answers for <hostname>.local.
 *
 * If another instance already owns the name, republishes once as
 * "<name> (<hostname>)" so discovery keeps working.
 */
export function advertise(opts: { name: string; port: number; lanIp: string | null; secure: boolean }) {
  // `interface` is passed through to multicast-dns; bonjour-service's typings omit it.
  const mdnsOpts = (opts.lanIp ? { interface: opts.lanIp } : {}) as ConstructorParameters<typeof Bonjour>[0];
  const bonjour = new Bonjour(mdnsOpts, (err: unknown) => {
    console.warn('[mdns] error:', err instanceof Error ? err.message : err);
  });
  const txt = { path: '/', tls: opts.secure ? '1' : '0' };
  const services: Service[] = [];

  const publish = (name: string, type: string, retry: boolean) => {
    const s = bonjour.publish({ name, type, port: opts.port, txt });
    services.push(s);
    s.on('error', (err: unknown) => {
      const msg = err instanceof Error ? err.message : String(err);
      if (retry && /already in use/i.test(msg)) {
        const alt = `${opts.name} (${hostname().toLowerCase()}-${opts.port})`;
        console.warn(`[mdns] "${name}" is taken on the network; advertising as "${alt}"`);
        publish(alt, type, false);
      } else {
        console.warn(`[mdns] could not advertise ${type}: ${msg}`);
      }
    });
  };

  publish(opts.name, 'snapdeck', true);
  publish(opts.name, opts.secure ? 'https' : 'http', true);

  return {
    stop: () =>
      new Promise<void>((resolve) => {
        bonjour.unpublishAll(() => bonjour.destroy(() => resolve()));
      }),
  };
}
