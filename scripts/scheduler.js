/** Pure helpers for spot-effect (one-shot) scheduling. */

/** Random delay in ms between min and max seconds (inclusive). */
export function nextDelayMs(minSeconds, maxSeconds, random = Math.random) {
  const lo = Math.max(0, Math.min(minSeconds, maxSeconds));
  const hi = Math.max(lo, Math.max(minSeconds, maxSeconds));
  return Math.round((lo + random() * (hi - lo)) * 1000);
}

/** Pick a source at random, avoiding an immediate repeat when there is a choice. */
export function pickSrc(srcs, lastSrc = null, random = Math.random) {
  if (!Array.isArray(srcs) || srcs.length === 0) return null;
  if (srcs.length === 1) return srcs[0];
  const pool = srcs.filter((s) => s !== lastSrc);
  return pool[Math.floor(random() * pool.length)] ?? pool[0];
}

/** Random stereo position in [-width, width]. */
export function randomPan(width, random = Math.random) {
  const w = Math.max(0, Math.min(1, Number(width) || 0));
  return Math.round((random() * 2 - 1) * w * 100) / 100;
}

/** Whether a path asks Foundry to expand a wildcard ("sounds/birds/*.ogg"). */
export function isWildcard(src) {
  return /[*?]/.test(String(src ?? ''));
}
