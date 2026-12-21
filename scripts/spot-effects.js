import { MODULE_ID, SOCKET } from './constants.js';
import { creatureVolume } from './effect-level.js';
import { getItem, isLongSound } from './library.js';
import { oneShotVolume } from './mix.js';
import { isActiveGM } from './music.js';
import { runner } from './runner.js';
import { isWildcard, nextDelayMs, pickSrc, randomPan } from './scheduler.js';
import { SETTINGS, getActiveState, getSetting, getSoundscape } from './settings.js';
import * as syr from './syrinscape.js';
import { isSyrinscapeUuid } from './syrinscape-catalog.js';
import { fireMgs, isMgsUuid } from './mgs.js';
import { isDscrybSrc, playDscryb } from './dscryb.js';

/**
 * Spot effects (bird calls, distant thunder, a creaking beam) fire at random intervals.
 * Only the active GM rolls the dice, then tells every client exactly what to play,
 * so the whole table hears the same thing at the same moment.
 */

const timers = new Map();
const lastSrc = new Map();
const wildcardCache = new Map();

export function restartSpotEffects() {
  stopSpotEffects();
  if (!isActiveGM() || !getSetting(SETTINGS.spotEffects)) return;
  const scape = getSoundscape(getActiveState().id);
  if (!scape) return;
  for (const shot of scape.oneShots) {
    // Loops filed as effects never fire as spot effects.
    if (shot.enabled && shot.srcs.some((src) => !isLongSound(src))) schedule(scape.id, shot);
  }
}

export function stopSpotEffects() {
  for (const handle of timers.values()) clearTimeout(handle);
  timers.clear();
}

function schedule(scapeId, shot) {
  const delay = nextDelayMs(shot.minDelay, shot.maxDelay);
  timers.set(
    shot.id,
    setTimeout(async () => {
      timers.delete(shot.id);
      const state = getActiveState();
      if (state.id !== scapeId) return;
      try {
        await fire(shot, state);
      } catch (err) {
        console.warn(`${MODULE_ID} | spot effect ${shot.name} failed`, err);
      }
      if (getActiveState().id === scapeId) schedule(scapeId, shot);
    }, delay),
  );
}

async function fire(shot, state) {
  const srcs = (await expandSources(shot.srcs)).filter((src) => !isLongSound(src));
  const src = pickSrc(srcs, lastSrc.get(shot.id));
  if (!src) return;
  lastSrc.set(shot.id, src);
  // A Syrinscape one-shot plays through the Syrinscape session, which every player is already on.
  if (isSyrinscapeUuid(src)) {
    const item = getItem(src);
    if (item && syr.canControlSyrinscape()) await syr.fireElement(item);
    return;
  }
  // An MGS effect streams from MGS Toolbox, which plays it for every player itself.
  if (isMgsUuid(src)) return fireMgs(src);
  // A dScryb effect plays by name through the dScryb module, which sends it to every player.
  if (isDscrybSrc(src)) return playDscryb(src, { volume: oneShotVolume(shot, state) });
  const volume = oneShotVolume(shot, state);
  const payload = {
    action: 'oneShot',
    src,
    volume: shot.creature ? await creatureVolume(src, { at: volume }) : volume,
    pan: getSetting(SETTINGS.stereoPan) ? randomPan(shot.pan) : 0,
  };
  game.socket.emit(SOCKET, payload);
  runner.playOneShot(payload);
}

/** Expand "folder/*.ogg" style entries into real files (GM only, cached per session). */
export async function expandSources(srcs) {
  const out = [];
  for (const src of srcs) {
    if (!isWildcard(src)) {
      out.push(src);
      continue;
    }
    if (!wildcardCache.has(src)) {
      try {
        const FP = foundry.applications.apps.FilePicker.implementation;
        const result = await FP.browse('data', src, { wildcard: true });
        wildcardCache.set(src, result?.files ?? []);
      } catch (err) {
        console.warn(`${MODULE_ID} | could not expand ${src}`, err);
        wildcardCache.set(src, []);
      }
    }
    out.push(...wildcardCache.get(src));
  }
  return out;
}

/** Fire one spot effect now, for everyone. Used by the "play now" button. */
export async function triggerSpotEffect(scapeId, shotId) {
  const scape = getSoundscape(scapeId);
  const shot = scape?.oneShots.find((s) => s.id === shotId);
  if (shot) await fire(shot, getActiveState().id === scapeId ? getActiveState() : { master: 1 });
}
