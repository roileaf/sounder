/**
 * The tension dial: how tense the GM wants the music, from calm to dread. Pure.
 *
 * A level is what the director listens for on top of the scene: moods it wants or avoids, and how
 * intense a track should have been heard to sound (0 quiet and sparse, 1 loud and driving).
 * `fierce` lets in music that only sounds like a fight; music named for fights stays out of all of
 * them, so the fight itself still hits. Level 0 leaves it to the scene.
 *
 * In a fight a level stands for a stage of the fight instead (`fight`: see combat-intensity.js), and
 * level 0 lets the music follow the fight by itself.
 */
export const TENSION_LEVELS = Object.freeze([
  { id: 'scene' },
  { id: 'calm', moods: { calm: 4, sad: 0.5, tension: -4, dark: -3 }, intensity: 0.1, fight: { stage: 'fight', heat: 0, intensity: 0.35 } },
  { id: 'uneasy', moods: { mystery: 4, tension: 1.5, sad: 0.5, festive: -3, heroic: -2 }, intensity: 0.25, fight: { stage: 'fight', heat: 1, intensity: 0.48 } },
  { id: 'tense', moods: { tension: 4, dark: 0.5, mystery: 0.5, calm: -3, festive: -4 }, intensity: 0.45, fight: { stage: 'fight', heat: 2, intensity: 0.6 } },
  { id: 'menacing', moods: { dark: 4, tension: 3, calm: -4, festive: -5, travel: -1 }, intensity: 0.5, fight: { stage: 'fight', heat: 3, intensity: 0.72 } },
  { id: 'dread', moods: { dark: 4, tension: 4, calm: -5, festive: -6, travel: -2, sad: -1 }, intensity: 0.75, fierce: true, fight: { stage: 'boss', heat: 4, intensity: 0.88 } },
]);

/** A whole level within range; anything unreadable is 0. */
export const tensionLevel = (value) => Math.max(0, Math.min(TENSION_LEVELS.length - 1, Math.round(Number(value) || 0)));

/** What a perfectly matching intensity is worth, and how fast that falls (below 0) as it drifts off. */
const INTENSITY_BONUS = 2;
const INTENSITY_SLOPE = 7;

/** How well a measured intensity suits a wanted one. */
export const intensityNear = (intensity, wanted) => INTENSITY_BONUS - INTENSITY_SLOPE * Math.abs(intensity - wanted);

/** The stage of a fight a level stands for, or null when the fight decides. */
export const fightTension = (level) => TENSION_LEVELS[tensionLevel(level)].fight ?? null;

/** How well a music track suits a level: its moods, and its intensity once it was heard. */
export function tensionFit(item, level) {
  const { moods, intensity } = TENSION_LEVELS[tensionLevel(level)];
  if (!moods) return 0;
  let score = 0;
  for (const tag of item.tags) score += moods[tag] ?? 0;
  if (Number.isFinite(item.intensity)) score += intensityNear(item.intensity, intensity);
  return score;
}

/** Music that sounds like a fight but isn't named for one: right for dread, too much for the rest. */
export function fierceEnough(item, level) {
  if (!TENSION_LEVELS[tensionLevel(level)].fierce) return false;
  const heard = item.heardTags ?? [];
  return item.tags.every((t) => (t !== 'combat' && t !== 'boss') || heard.includes(t));
}

/** The moods of a track that a level asks for, strongest first. */
export function tensionMoods(item, level) {
  const moods = TENSION_LEVELS[tensionLevel(level)].moods ?? {};
  return item.tags.filter((t) => moods[t] >= 1).sort((a, b) => moods[b] - moods[a]);
}
