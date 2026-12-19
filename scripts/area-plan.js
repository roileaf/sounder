/**
 * Which area soundscape should play, from who stands where. Pure.
 *
 * Areas are tracked in the order they were last entered; the newest area that still has
 * someone in it wins (step from the street into the tavern: tavern; step back out: street).
 */
export class AreaTracker {
  /** area key -> token ids inside */
  #inside = new Map();
  /** area key -> soundscape id */
  #scapes = new Map();
  /** area keys, oldest entry first */
  #order = [];

  enter(area, tokenId, scapeId) {
    const ids = this.#inside.get(area) ?? new Set();
    ids.add(tokenId);
    this.#inside.set(area, ids);
    this.#scapes.set(area, scapeId);
    this.#order = [...this.#order.filter((a) => a !== area), area];
  }

  exit(area, tokenId) {
    const ids = this.#inside.get(area);
    if (!ids) return;
    ids.delete(tokenId);
    if (ids.size) return;
    this.#inside.delete(area);
    this.#scapes.delete(area);
    this.#order = this.#order.filter((a) => a !== area);
  }

  clear() {
    this.#inside.clear();
    this.#scapes.clear();
    this.#order = [];
  }

  /** The soundscape of the newest occupied area, or null when nobody is in any area. */
  get target() {
    const area = this.#order.at(-1);
    return area ? (this.#scapes.get(area) ?? null) : null;
  }
}

/**
 * What to do now.
 * @param {object} p
 * @param {string|null} p.target      soundscape the areas ask for (null: nobody in an area)
 * @param {string|null} p.active      soundscape playing now
 * @param {string|null|undefined} p.before  what played before the party entered any area (undefined: not in one)
 * @param {boolean} p.inCombat        fights own the audio; areas wait
 * @returns {{play?: string, restore?: string|null, before: string|null|undefined}|null} null: nothing to do
 */
export function planArea({ target, active, before, inCombat }) {
  if (inCombat) return null;
  if (target) {
    const remembered = before === undefined ? active : before;
    if (target === active) return before === undefined ? { before: remembered } : null;
    return { play: target, before: remembered };
  }
  if (before === undefined) return null;
  // Everyone left the areas: back to what was playing before, unless that is already on.
  if (before === active) return { before: undefined };
  return { restore: before, before: undefined };
}
