const encoder = new TextEncoder();

export function bytesToHex(bytes: Uint8Array): string {
  let out = '';
  for (const b of bytes) out += b.toString(16).padStart(2, '0');
  return out;
}

export function hexToBytes(hex: string): Uint8Array {
  if (hex.length % 2 !== 0) throw new Error('invalid hex');
  const out = new Uint8Array(hex.length / 2);
  for (let i = 0; i < out.length; i++) {
    out[i] = Number.parseInt(hex.slice(i * 2, i * 2 + 2), 16);
  }
  return out;
}

/** PBKDF2-SHA256 → hex */
export async function pbkdf2Hex(
  password: string,
  saltHex: string,
  iterations: number,
  lengthBytes = 32,
): Promise<string> {
  const key = await crypto.subtle.importKey('raw', encoder.encode(password), 'PBKDF2', false, [
    'deriveBits',
  ]);
  const bits = await crypto.subtle.deriveBits(
    { name: 'PBKDF2', salt: hexToBytes(saltHex), iterations, hash: 'SHA-256' },
    key,
    lengthBytes * 8,
  );
  return bytesToHex(new Uint8Array(bits));
}

/** 定時比較，避免長度/內容洩漏 */
export function timingSafeEqual(a: string, b: string): boolean {
  if (a.length !== b.length) return false;
  let diff = 0;
  for (let i = 0; i < a.length; i++) diff |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return diff === 0;
}

export async function sha256Hex(input: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', encoder.encode(input));
  return bytesToHex(new Uint8Array(digest));
}

export function randomHex(byteLength = 32): string {
  const bytes = new Uint8Array(byteLength);
  crypto.getRandomValues(bytes);
  return bytesToHex(bytes);
}

/** `pbkdf2$iterations$saltHex$hashHex` */
export function formatPasswordHash(iterations: number, saltHex: string, hashHex: string): string {
  return `pbkdf2$${iterations}$${saltHex}$${hashHex}`;
}

export function parsePasswordHash(
  stored: string,
): { iterations: number; saltHex: string; hashHex: string } | null {
  const parts = stored.split('$');
  if (parts.length !== 4 || parts[0] !== 'pbkdf2') return null;
  const iterations = Number.parseInt(parts[1] ?? '', 10);
  const saltHex = parts[2] ?? '';
  const hashHex = parts[3] ?? '';
  if (!Number.isFinite(iterations) || iterations < 1000) return null;
  if (!saltHex || !hashHex) return null;
  return { iterations, saltHex, hashHex };
}
