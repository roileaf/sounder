/**
 * A file's content key: its size plus an FNV-1a 64-bit hash of its first 64 KB. Two copies of the
 * same file match under any name or folder, for one small download and no decoding. Plain
 * arithmetic, so it works where crypto.subtle doesn't (Foundry served over plain http) and
 * tools/build-known-tracks.py computes the same key.
 */
export const KEY_BYTES = 65536;

const OFFSET = 0xcbf29ce484222325n;
const PRIME = 0x100000001b3n;
const MASK = 0xffffffffffffffffn;

/** FNV-1a 64-bit of the bytes, as 16 hex digits. */
export function fnv1a64(bytes) {
  let hash = OFFSET;
  for (let i = 0; i < bytes.length; i++) hash = ((hash ^ BigInt(bytes[i])) * PRIME) & MASK;
  return hash.toString(16).padStart(16, '0');
}

/** "size:hash" of a file's first KEY_BYTES (fewer for a smaller file). */
export const contentKey = (head, size) => `${size}:${fnv1a64(head.subarray(0, KEY_BYTES))}`;
