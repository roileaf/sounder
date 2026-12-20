/**
 * Pure mixing logic: which ambience layers should be audible, and at what level,
 * and what has to change to get there from what is currently playing.
 */

const EPSILON = 0.005;

/**
 * @param {object|null} soundscape  normalized soundscape, or null when nothing is active
 * @param {{master:number, mix:Record<string,number>}} state
 * @returns {Array<{id:string, src:string, volume:number}>}
 */
export function desiredLayers(soundscape, state) {
  const master = state?.master ?? 1;
  const mix = state?.mix ?? {};
  const off = new Set([...(state?.off ?? []), ...(state?.paused ?? [])]);
  const out = [];
  for (const layer of [...(soundscape?.layers ?? []), ...(state?.extra ?? [])]) {
    if (!layer.enabled || !layer.src || off.has(layer.id)) continue;
    const level = mix[layer.id] ?? layer.volume;
    const volume = level * master;
    if (volume <= 0) continue;
    out.push({ id: layer.id, src: layer.src, volume });
  }
  return out;
}

/**
 * Diff what is playing against what should play.
 * A layer whose src changed is stopped and started again.
 * @param {Map<string,{src:string, volume:number}>} current
 * @param {Array<{id:string, src:string, volume:number}>} desired
 */
export function planLayerChanges(current, desired) {
  const start = [];
  const stop = [];
  const volume = [];
  const wanted = new Map(desired.map((d) => [d.id, d]));

  for (const [id, playing] of current) {
    const target = wanted.get(id);
    if (!target || target.src !== playing.src) stop.push(id);
  }
  for (const target of desired) {
    const playing = current.get(target.id);
    if (!playing || playing.src !== target.src) start.push(target);
    else if (Math.abs(playing.volume - target.volume) > EPSILON) volume.push(target);
  }
  return { start, stop, volume };
}

/** Effective volume for a spot effect, after the live master level. */
export function oneShotVolume(oneShot, state) {
  return (oneShot?.volume ?? 0) * (state?.master ?? 1);
}
