/**
 * How intense a fight is, for picking its music. Pure: the caller reads the encounter
 * (PF2e gives a threat rating and the party level) and passes plain numbers in.
 *
 * A fight moves through stages and only ever goes forward, so the music never flips back:
 *   fight   -> the encounter's own music, lighter or heavier by its threat
 *   boss    -> a foe well above the party's level is still standing
 *   turning -> the foes are nearly beaten: heroic music to carry the finish
 */

export const THREATS = Object.freeze(['trivial', 'low', 'moderate', 'severe', 'extreme']);
export const STAGES = Object.freeze(['fight', 'boss', 'turning']);

/** A foe this many levels above the party is the fight's boss. */
const BOSS_LEVELS = 2;
/** The fight turns when the foes have this share of their total hit points left. */
const TURNING_SHARE = 0.25;

/**
 * @param {object} encounter
 * @param {string|null} [encounter.threat]      PF2e threat rating, when known
 * @param {number|null} [encounter.partyLevel]
 * @param {{level?: number, hp?: number, maxHp?: number, defeated?: boolean, boss?: boolean}[]} [encounter.foes]
 * @returns {{stage: string, heat: number, boss: boolean, turning: boolean}}
 */
export function readStage({ threat = null, partyLevel = null, foes = [] } = {}) {
  const heat = Math.max(0, THREATS.indexOf(threat));
  const standing = foes.filter((f) => !f.defeated && (f.hp ?? 1) > 0);
  const boss = standing.some(
    (f) => f.boss || (Number.isFinite(partyLevel) && Number.isFinite(f.level) && f.level >= partyLevel + BOSS_LEVELS),
  );
  const total = foes.reduce((sum, f) => sum + Math.max(0, f.maxHp ?? 0), 0);
  const left = standing.reduce((sum, f) => sum + Math.max(0, Math.min(f.hp ?? 0, f.maxHp ?? 0)), 0);
  // Needs at least two foes' worth of story: one goblin at low HP is not a turning point.
  const turning = foes.length > 1 && standing.length > 0 && total > 0 && left / total <= TURNING_SHARE;
  const stage = turning ? 'turning' : boss ? 'boss' : 'fight';
  return { stage, heat, boss, turning };
}

/** Is `next` further along than `current`? Music only moves forward. */
export function isEscalation(current, next) {
  return STAGES.indexOf(next) > STAGES.indexOf(current);
}

/**
 * What the director listens for at each stage: tag weights, and which tracks may play at all.
 * @param {string} stage
 * @param {number} heat 0 (trivial) to 4 (extreme)
 * @returns {{weights: [string, number][], allow: (item: {tags: string[]}) => boolean}}
 */
export function stageMusic(stage, heat = 2) {
  const fight = (item) => item.tags.includes('combat') || item.tags.includes('boss');
  if (stage === 'turning') {
    return { weights: [['heroic', 5], ['combat', 2]], allow: (item) => item.tags.includes('heroic') };
  }
  if (stage === 'boss') {
    return { weights: [['boss', 5], ['combat', 2]], allow: fight };
  }
  if (heat <= 1) {
    // A trivial or low fight shouldn't sound like the finale.
    return { weights: [['combat', 4]], allow: (item) => item.tags.includes('combat') && !item.tags.includes('boss') };
  }
  if (heat >= 3) return { weights: [['combat', 3], ['boss', 4]], allow: fight };
  return { weights: [['combat', 4], ['boss', 1]], allow: fight };
}
