import { hostname, networkInterfaces } from 'node:os';

export interface NetAddresses {
  /** IPv4 of the physical LAN adapter phones can reach directly. */
  lan: string | null;
  lanInterface: string | null;
  /** Tailscale IPv4 (100.64.0.0/10), if Tailscale is up. */
  tailscale: string | null;
  /** mDNS name Windows answers for, e.g. mindlab02.local. */
  mdnsHost: string;
}

const VIRTUAL = /vEthernet|WSL|Hyper-V|VirtualBox|VMware|Loopback|Docker|npcap|Bluetooth|ZeroTier|Tailscale/i;
const PREFERRED = /^(Ethernet|Wi-?Fi|WLAN|en\d|eth\d|wlan\d)/i;

const isTailscaleIp = (ip: string) => {
  const [a, b] = ip.split('.').map(Number);
  return a === 100 && b !== undefined && b >= 64 && b <= 127;
};

export function getAddresses(): NetAddresses {
  const candidates: Array<{ name: string; ip: string }> = [];
  let tailscale: string | null = null;

  for (const [name, list] of Object.entries(networkInterfaces())) {
    for (const addr of list ?? []) {
      if (addr.family !== 'IPv4' || addr.internal) continue;
      if (addr.address.startsWith('169.254.')) continue;
      if (isTailscaleIp(addr.address) || /tailscale/i.test(name)) {
        tailscale ??= addr.address;
        continue;
      }
      if (VIRTUAL.test(name)) continue;
      candidates.push({ name, ip: addr.address });
    }
  }

  candidates.sort((x, y) => Number(PREFERRED.test(y.name)) - Number(PREFERRED.test(x.name)));
  const best = candidates[0];
  return {
    lan: best?.ip ?? null,
    lanInterface: best?.name ?? null,
    tailscale,
    mdnsHost: `${hostname().toLowerCase()}.local`,
  };
}
