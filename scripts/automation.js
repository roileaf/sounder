import { MODULE_ID } from './constants.js';
import { planCombatEnd, planCombatStart } from './combat-plan.js';
import { nextPick, rank, spreadPicks, suggestMix } from './director.js';
import { currentContext, directorPool } from './library.js';
import { isSyrinscapeUuid } from './syrinscape-catalog.js';
import { isActiveGM } from './music.js';
import * as service from './service.js';
import { DIRECTOR_MODES, SETTINGS, getActiveState, getSetting, getSoundscape } from './settings.js';

/** Scene and combat automation. Runs only on the active GM so nothing fires twice. */
export function registerAutomation() {
  Hooks.on('updateScene', onUpdateScene);
  Hooks.on('combatStart', onCombatStart);
  Hooks.on('updateCombat', onUpdateCombat);
  Hooks.on('deleteCombat', onCombatGone);
}

const autopilot = () => getSetting(SETTINGS.directorMode) === DIRECTOR_MODES.auto;

/** The director's pick for the current situation. */
export function currentSuggestion() {
  const context = currentContext();
  const history = context.scene ? service.sceneHistory(context.scene.id) : {};
  return { context, ...suggestMix(directorPool(), context, { history }) };
}

/** Fight music: tagged combat or boss (by its own name, a label folder, or the GM's hand). */
export const isFightMusic = (item) => item.tags.includes('combat') || item.tags.includes('boss');

/**
 * The tracks the director would play if a fight started now, best first.
 * Empty when the director is off.
 * @returns {Array<{item:object, score:number}>}
 */
/** Combat tracks the director played lately (newest first), so fights rotate through its picks. */
const recentCombat = [];
export const recentCombatPicks = () => [...recentCombat];

export function directorCombatPicks(limit = 8) {
  if (getSetting(SETTINGS.directorMode) === DIRECTOR_MODES.off) return [];
  const context = currentContext();
  // Treat the scene as a fight even before the encounter starts.
  context.combat = true;
  context.tags.set('combat', 4);
  const history = context.scene ? service.sceneHistory(context.scene.id) : {};
  // Only real fight music: a calm track that happens to fit the scene must never win a combat slot.
  const fightMusic = directorPool().filter((i) => i.kind === 'music' && isFightMusic(i));
  // Rank deep, then spread across playlists so one big "Combat" playlist doesn't fill every slot.
  return spreadPicks(rank(fightMusic, context, { kind: 'music', history, limit: limit * 10 }), { limit });
}

/** The track the director plays at the next fight. */
export function nextDirectorCombatPick() {
  return nextPick(directorCombatPicks(), recentCombat);
}

async function onUpdateScene(scene, changed) {
  if (!changed.active || !isActiveGM()) return;
  // Combat audio wins until the fight is over.
  if (getActiveState().combat) return;
  try {
    const id = scene.getFlag(MODULE_ID, 'soundscape');
    if (getSetting(SETTINGS.sceneAutomation) && id && getSoundscape(id)) {
      if (getActiveState().id !== id) await service.activateSoundscape(id);
      return;
    }
    // Scenes with their own Foundry playlist already play it; don't fight it.
    if (autopilot() && !scene.playlist) {
      const pick = currentSuggestion();
      if (pick.music || pick.ambience.length) {
        await service.applySuggestion({
          musicUuid: pick.music?.item.uuid ?? null,
          ambienceUuids: pick.ambience.map((a) => a.item.uuid),
        });
        return;
      }
    }
    if (getSetting(SETTINGS.sceneStopUnlinked) && (getActiveState().id || getActiveState().extra.length)) {
      await service.stopSoundscape();
    }
  } catch (err) {
    console.error(`${MODULE_ID} | scene audio failed`, err);
  }
}

async function onCombatStart() {
  if (!isActiveGM() || !getSetting(SETTINGS.combatAutomation)) return;
  const combatSoundscapeId = getSoundscape(getSetting(SETTINGS.combatSoundscape))?.id ?? null;
  const combatPlaylist = service.combatPlaylist();
  let autoMusicUuid = null;
  if (!combatSoundscapeId && !combatPlaylist) {
    autoMusicUuid = nextDirectorCombatPick()?.item.uuid ?? null;
    if (autoMusicUuid) {
      recentCombat.unshift(autoMusicUuid);
      recentCombat.splice(3);
    }
  }
  const plan = planCombatStart({
    combatSoundscapeId,
    combatPlaylistId: combatPlaylist?.id ?? null,
    combatPlaylistPlaying: !!combatPlaylist?.playing,
    autoMusicUuid,
    state: getActiveState(),
    playingMusicUuids: service.playingMusicUuids(),
  });
  if (!plan) return;
  try {
    if (plan.activate) {
      await service.activateSoundscape(plan.activate, { combat: plan.remember, skipMusic: plan.skipScapeMusic });
    } else {
      await service.activateCombatMemory(plan.remember);
    }
    if (plan.playlist) await service.playCombatPlaylist(combatPlaylist);
    else if (plan.music) await service.playMusic(plan.music);
  } catch (err) {
    console.error(`${MODULE_ID} | combat audio failed`, err);
  }
}

/** Combat ended without being deleted (some systems reset rounds to 0). */
function onUpdateCombat(combat, changed) {
  if ('round' in changed && changed.round === 0) onCombatGone(combat);
}

async function onCombatGone(combat) {
  if (!isActiveGM() || !getSetting(SETTINGS.combatAutomation)) return;
  const otherCombatRunning = game.combats.some((c) => c.id !== combat.id && c.started);
  const plan = planCombatEnd({ state: getActiveState(), otherCombatRunning });
  if (!plan) return;
  try {
    if (plan.activate && getSoundscape(plan.activate)) {
      await service.activateSoundscape(plan.activate, { combat: null, extra: plan.restoreExtra });
    } else {
      await service.stopSoundscape({ withMusic: true, combat: null, extra: plan.restoreExtra });
      await service.stopMusic();
    }
    // The combat playlist goes quiet unless the music before the fight came from it.
    const fight = service.combatPlaylist();
    if (fight?.playing && !plan.resumeTracks.some((uuid) => uuid.startsWith(`${fight.uuid}.`))) await fight.stopAll();
    for (const uuid of plan.resumeTracks) {
      if (isSyrinscapeUuid(uuid)) {
        await service.playMusic(uuid, { remember: false });
        continue;
      }
      const track = fromUuidSync(uuid);
      if (track && !track.playing) await service.playMusic(uuid, { remember: false });
    }
  } catch (err) {
    console.error(`${MODULE_ID} | restoring audio after combat failed`, err);
  }
}
