/** Virtual-key codes for the key names accepted in `system.hotkey` actions. */
const VK: Record<string, number> = {
  win: 0x5b,
  ctrl: 0x11,
  control: 0x11,
  shift: 0x10,
  alt: 0x12,
  tab: 0x09,
  enter: 0x0d,
  return: 0x0d,
  esc: 0x1b,
  escape: 0x1b,
  space: 0x20,
  backspace: 0x08,
  delete: 0x2e,
  del: 0x2e,
  insert: 0x2d,
  home: 0x24,
  end: 0x23,
  pageup: 0x21,
  pagedown: 0x22,
  left: 0x25,
  up: 0x26,
  right: 0x27,
  down: 0x28,
  printscreen: 0x2c,
  capslock: 0x14,
  apps: 0x5d,
  // media
  volumemute: 0xad,
  volumedown: 0xae,
  volumeup: 0xaf,
  nexttrack: 0xb0,
  prevtrack: 0xb1,
  stop: 0xb2,
  playpause: 0xb3,
  // punctuation (US layout)
  ';': 0xba,
  '=': 0xbb,
  ',': 0xbc,
  '-': 0xbd,
  '.': 0xbe,
  '/': 0xbf,
  '`': 0xc0,
  '[': 0xdb,
  '\\': 0xdc,
  ']': 0xdd,
  "'": 0xde,
};

for (let i = 0; i < 26; i++) VK[String.fromCharCode(97 + i)] = 0x41 + i;
for (let i = 0; i <= 9; i++) VK[String(i)] = 0x30 + i;
for (let i = 1; i <= 24; i++) VK[`f${i}`] = 0x6f + i;

export function vkFor(name: string): number {
  const vk = VK[name.trim().toLowerCase()];
  if (vk === undefined) throw new Error(`Unknown key "${name}"`);
  return vk;
}

/** ["ctrl","win","right"] -> "11,5B,27" (the helper's wire format). */
export function encodeKeys(keys: string[]): string {
  if (keys.length === 0 || keys.length > 6) throw new Error('A hotkey needs 1 to 6 keys');
  return keys.map((k) => vkFor(k).toString(16).toUpperCase()).join(',');
}

/** Win+L cannot be injected (Windows blocks it); it maps to LockWorkStation instead. */
export function isLockCombo(keys: string[]): boolean {
  const k = keys.map((x) => x.toLowerCase());
  return k.length === 2 && k.includes('win') && k.includes('l');
}

/** "ctrl+alt+k" -> ["ctrl","alt","k"] */
export const parseCombo = (combo: string) => combo.split('+').map((s) => s.trim()).filter(Boolean);
