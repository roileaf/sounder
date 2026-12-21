import { MODULE_ID } from './constants.js';
import { isEscalation, readStage, stageMusic } from './combat-intensity.js';
import { planCombatEnd, planCombatStart } from './combat-plan.js';
import { continuePick, nextPick, rank, spreadPicks, suggestMix, uniqueNames } from './director.js';
import { currentContext, directorPool } from './library.js';
import { isSyrinscapeUuid } from './syrinscape-catalog.js';
import { tagText } from './tagger.js';
import { isActiveGM, setEndingHandler, watchEnding, watchedTrack } from './music.js';
import * as service from './service.js';
import { DIRECTOR_MODES, SETTINGS, getActiveState, getSetting, getSoundscape } from './settings.js';
import { TRANSITIONS } from './transitions.js';

/** Scene and combat automation. Runs only on the active GM so nothing fires twice. */
export function registerAutomation() {
  setEndingHandler(onDirectedEnding);
  // Every GM's browser keeps track: each shows its own suggestions.
  Hooks.on('updatePlaylistSound', (_track, changed) => changed.playing && noteMusicHeard());
  Hooks.on('updateScene', onUpdateScene);
  Hooks.on('updateCombat', onUpdateCombat);
  Hooks.on('deleteCombat', onCombatGone);
  // The fight's music follows how it goes: a boss joins, the foes are nearly beaten.
  for (const hook of ['updateActor', 'updateCombatant', 'createCombatant', 'deleteCombatant']) {
    Hooks.on(hook, () => checkIntensitySoon());
  }
  // Creatures arriving or leaving (or being revealed) change a director soundscape's creature sounds.
  for (const hook of ['createToken', 'deleteToken', 'updateToken']) {
    Hooks.on(hook, (token, changed) => {
      if (hook === 'updateToken' && !('hidden' in (changed ?? {}))) return;
      if (token.parent?.active) refreshCreaturesSoon();
    });
  }
}

const autopilot = () => getSetting(SETTINGS.directorMode) === DIRECTOR_MODES.auto;

/** Tracks the director played lately, so it doesn't come back to them at once. */
const recentDirected = [];
const RECENT_DIRECTED = 8;

/**
 * A track the director picked is ending: play the next best fit for the scene.
 * @returns {boolean} false to let the track's playlist carry on instead
 */
function onDirectedEnding(track) {
  if (!getSetting(SETTINGS.directorContinues) || getSetting(SETTINGS.directorMode) === DIRECTOR_MODES.off) return false;
  if (getActiveState().combat || game.combats.active?.started) return continueFight(track);
  recentDirected.unshift(track.uuid);
  recentDirected.splice(RECENT_DIRECTED);
  const context = currentContext();
  const history = context.scene ? service.sceneHistory(context.scene.id) : {};
  const ranked = rank(directorPool(), context, { kind: 'music', history, limit: 15, minScore: 1 });
  const pick = continuePick(ranked, { uuid: track.uuid, path: track.path }, recentDirected);
  if (!pick) return false;
  playDirected(pick.item.uuid, 'follow');
  return true;
}

/**
 * A fight track the director picked is ending: play the next fight track for how the fight
 * stands, so a long fight doesn't fall silent. A combat playlist or soundscape the GM set up
 * carries the fight's music itself.
 */
function continueFight(track) {
  if (service.combatPlaylist() || getSoundscape(getSetting(SETTINGS.combatSoundscape))) return false;
  const pick = continueFightPick(track);
  if (!pick) return false;
  // The fight goes on as it was, so this blends; only a new stage hits hard.
  playDirected(pick.item.uuid, 'fight');
  return true;
}

/** The fight track to follow this one, for how the fight stands; both count as heard. */
export function continueFightPick(track) {
  const combat = game.combats.active;
  const stage = combat && getSetting(SETTINGS.combatIntensity) ? encounterStage(combat) : { stage: 'fight', heat: 2 };
  rememberCombatPick(track.uuid);
  const pick = continuePick(directorCombatPicks(FIGHT_PICKS, stage), { uuid: track.uuid, path: track.path }, recentCombat);
  if (pick) rememberCombatPick(pick.item.uuid);
  return pick;
}

function playDirected(uuid, by) {
  service
    .playMusic(uuid, { why: service.directorWhy(by, uuid), transition: TRANSITIONS.blend })
    .then((played) => watchDirected(played?.uuid))
    .catch((err) => console.error(`${MODULE_ID} | director could not continue the music`, err));
}

/** Music the director started: it picks what follows too (Syrinscape can't tell when it ends). */
function watchDirected(uuid) {
  if (uuid) restSuggestions();
  if (uuid && !isSyrinscapeUuid(uuid) && getSetting(SETTINGS.directorContinues)) watchEnding(uuid);
}

/** Which of the director's suggestions the GM stepped to on this scene (0 = its best). */
let variant = 0;
let variantScene = null;

/** Music heard lately (uuids and file paths, newest first), so the panels offer something else. */
const RECENT_MUSIC = 16;
const recentMusic = [];
let recentLoaded = false;
/** Kept for this browser tab, so a reload doesn't bring what was just used back to the top. */
const recentKey = () => `${MODULE_ID}.recentMusic.${game.world?.id ?? ''}`;

function loadRecentMusic() {
  if (recentLoaded) return;
  recentLoaded = true;
  try {
    const saved = JSON.parse(sessionStorage.getItem(recentKey()));
    if (Array.isArray(saved)) recentMusic.push(...saved.filter((k) => typeof k === 'string'));
  } catch {
    /* storage is off: the list starts empty */
  }
}

function noteMusicHeard() {
  loadRecentMusic();
  const before = recentMusic.join('|');
  for (const key of service.playingMusicKeys()) {
    const at = recentMusic.indexOf(key);
    if (at >= 0) recentMusic.splice(at, 1);
    recentMusic.unshift(key);
  }
  recentMusic.splice(RECENT_MUSIC);
  if (recentMusic.join('|') === before) return;
  try {
    sessionStorage.setItem(recentKey(), JSON.stringify(recentMusic));
  } catch {
    /* storage is off */
  }
}

/**
 * Once the director's pick plays there is nothing left to suggest: the panels go quiet until the
 * scene changes, a fight starts or ends, or the music stops. {moment, music, asked}: when it was
 * taken, whether it brought music, and whether the GM asked for another since.
 */
let rest = null;
let restLoaded = false;
const restKey = () => `${MODULE_ID}.suggestionRest.${game.world?.id ?? ''}`;
const moment = () => `${(game.scenes.active ?? canvas?.scene)?.id ?? ''}|${!!game.combats.active?.started}`;

function setRest(value) {
  rest = value;
  restLoaded = true;
  try {
    sessionStorage.setItem(restKey(), JSON.stringify(rest));
  } catch {
    /* storage is off */
  }
}

const restSuggestions = (music = true) => setRest({ moment: moment(), music, asked: false });

function loadRest() {
  if (restLoaded) return;
  restLoaded = true;
  try {
    rest = JSON.parse(sessionStorage.getItem(restKey()));
  } catch {
    /* storage is off */
  }
}

/** Has the GM (or the director itself) already used a suggestion that still plays? */
export function suggestionResting() {
  if (!getSetting(SETTINGS.suggestionRest)) return false;
  loadRest();
  // Opened while the director's music was already on.
  if (!rest && watchedTrack() && fromUuidSync(watchedTrack())?.playing) restSuggestions();
  if (!rest || rest.asked || rest.moment !== moment()) return false;
  if (!rest.music) return service.playingAmbienceKeys().length > 0;
  return service.playingMusicKeys().length > 0 || !!(watchedTrack() && fromUuidSync(watchedTrack())?.pausedTime);
}

/** The GM took the suggestion: go quiet, and start again from the best of what is left. */
export function suggestionTaken({ music = true } = {}) {
  variant = 0;
  restSuggestions(music);
}

/** Step to the director's next suggestion for this scene; when it had gone quiet, bring it back. */
export function cycleSuggestion() {
  if (suggestionResting()) setRest({ ...rest, asked: true });
  else variant += 1;
}

/** How many times the GM stepped on this scene (for caches). */
export const suggestionStep = () => variant;

/**
 * The director's pick for the current situation. `cycled` follows the GM's steps through its
 * suggestions (the panels do); autopilot always takes the best.
 */
export function currentSuggestion({ cycled = false } = {}) {
  // The panels offer something new: not what plays now, and music heard lately only as a last resort.
  if (cycled) noteMusicHeard();
  const inUse = cycled ? { skipMusic: service.playingMusicKeys(), recentMusic, playingAmbience: service.playingAmbienceKeys() } : {};
  const context = currentContext();
  const sceneId = context.scene?.id ?? null;
  if (sceneId !== variantScene) {
    variantScene = sceneId;
    variant = 0;
  }
  const history = context.scene ? service.sceneHistory(context.scene.id) : {};
  return { context, ...suggestMix(directorPool(), context, { history, variant: cycled ? variant : 0, ...inUse }) };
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
/** How many tracks each stage of a fight goes through before one comes round again. */
const FIGHT_PICKS = 12;
/** Enough to remember what every stage of a long fight played. */
const RECENT_COMBAT = 3 * FIGHT_PICKS;
export const recentCombatPicks = () => [...recentCombat];

export function directorCombatPicks(limit = FIGHT_PICKS, { stage = 'fight', heat = 2 } = {}) {
  if (getSetting(SETTINGS.directorMode) === DIRECTOR_MODES.off) return [];
  const context = currentContext();
  // Treat the scene as a fight even before the encounter starts.
  context.combat = true;
  const wanted = stageMusic(stage, heat);
  for (const [tag, weight] of wanted.weights) context.tags.set(tag, weight);
  const history = context.scene ? service.sceneHistory(context.scene.id) : {};
  // Only music for this stage of the fight: a calm track that happens to fit the scene must never win.
  const fightMusic = directorPool().filter((i) => i.kind === 'music' && wanted.allow(i));
  // Rank deep, then spread across playlists so one big "Combat" playlist doesn't fill every slot.
  // Packs ship a track in several copies (a loop, a full version): one place each.
  return spreadPicks(uniqueNames(rank(fightMusic, context, { kind: 'music', history, limit: limit * 10 })), { limit });
}

/** The track the director plays at the next fight (or the next stage of this one). */
export function nextDirectorCombatPick(stage = {}) {
  return nextPick(directorCombatPicks(FIGHT_PICKS, stage), recentCombat);
}

function rememberCombatPick(uuid) {
  const at = recentCombat.indexOf(uuid);
  if (at >= 0) recentCombat.splice(at, 1);
  recentCombat.unshift(uuid);
  recentCombat.splice(RECENT_COMBAT);
}

/* -------------------------------------------- */
/*  Combat intensity                            */
/* -------------------------------------------- */

/** Fights whose music the director chose, by combat id: the stage it is playing for. */
/**
 * Fights whose music the director picked, and the stage it is playing for. Kept on the combat
 * (a flag), so a reload mid-fight keeps following it.
 */
const FIGHT_FLAG = 'directorStage';
const fightStage = (combat) => combat?.getFlag(MODULE_ID, FIGHT_FLAG) ?? null;
const setFightStage = (combat, stage) => combat.setFlag(MODULE_ID, FIGHT_FLAG, stage).catch(() => null);

/** Where a fight stands, from PF2e's encounter metrics when there are any. */
export function encounterStage(combat) {
  if (!combat) return readStage();
  const metrics = combat?.metrics ?? null;
  const actors = metrics?.participants?.opposition ?? combat.combatants.filter((c) => c.actor && !c.actor.hasPlayerOwner).map((c) => c.actor);
  const foes = actors.map((actor) => {
    const combatant = combat.combatants.find((c) => c.actor === actor || c.actorId === actor.id);
    const hp = actor.system?.attributes?.hp;
    return {
      level: actor.level ?? actor.system?.details?.level?.value,
      hp: hp?.value,
      maxHp: hp?.max,
      defeated: !!combatant?.isDefeated,
      boss: tagText(actor.name ?? '').has('boss'),
    };
  });
  return readStage({ threat: metrics?.threat ?? null, partyLevel: metrics?.budget?.partyLevel ?? null, foes });
}

const checkIntensitySoon = foundry.utils.debounce(() => checkIntensity().catch((err) => console.error(`${MODULE_ID} | combat intensity`, err)), 800);

async function checkIntensity() {
  if (!isActiveGM() || !getSetting(SETTINGS.combatAutomation) || !getSetting(SETTINGS.combatIntensity)) return;
  const combat = game.combats.find((c) => c.started && fightStage(c));
  if (!combat) return;
  const now = encounterStage(combat);
  if (!isEscalation(fightStage(combat), now.stage)) return;
  await setFightStage(combat, now.stage);
  // The GM stopped (or paused) the fight's music: a new stage doesn't bring it back.
  if (!service.playingMusicUuids().length) return;
  const pick = nextDirectorCombatPick(now);
  if (!pick || service.playingMusicUuids().includes(pick.item.uuid)) return;
  rememberCombatPick(pick.item.uuid);
  const played = await service.playMusic(pick.item.uuid, { fromPeak: true, why: service.directorWhy('fightTurn', pick.item.uuid) });
  watchDirected(played?.uuid);
}

async function onUpdateScene(scene, changed) {
  if (!changed.active || !isActiveGM()) return;
  // Combat audio wins until the fight is over.
  if (getActiveState().combat) return;
  try {
    const id = scene.getFlag(MODULE_ID, 'soundscape');
    if (getSetting(SETTINGS.sceneAutomation) && id && getSoundscape(id)) {
      if (getActiveState().id !== id) await service.activateSoundscape(id, { by: 'sceneScape' });
      return;
    }
    // Scenes with their own Foundry playlist already play it; don't fight it.
    if (autopilot() && !scene.playlist && getSetting(SETTINGS.directorBuilds)) {
      const { scape } = await service.buildSceneSoundscape();
      if (scape) return;
    }
    if (autopilot() && !scene.playlist) {
      const pick = currentSuggestion();
      if (pick.music || pick.ambience.length) {
        await service.applySuggestion({
          musicUuid: pick.music?.item.uuid ?? null,
          ambienceUuids: pick.ambience.map((a) => a.item.uuid),
          by: 'autopilot',
        });
        restSuggestions(!!pick.music);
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

const refreshCreaturesSoon = foundry.utils.debounce(async () => {
  if (!isActiveGM() || !getSetting(SETTINGS.directorBuilds) || !getSetting(SETTINGS.creatureEffects)) return;
  try {
    await service.refreshSceneCreatures();
  } catch (err) {
    console.error(`${MODULE_ID} | creature sounds`, err);
  }
}, 1500);

async function onCombatStart(combat) {
  if (!isActiveGM() || !getSetting(SETTINGS.combatAutomation)) return;
  const combatSoundscapeId = getSoundscape(getSetting(SETTINGS.combatSoundscape))?.id ?? null;
  const combatPlaylist = service.combatPlaylist();
  let autoMusicUuid = null;
  if (!combatSoundscapeId && !combatPlaylist) {
    // The director picks for how hard this fight is; it then follows it as it goes.
    const stage = combat && getSetting(SETTINGS.combatIntensity) ? encounterStage(combat) : { stage: 'fight', heat: 2 };
    autoMusicUuid = nextDirectorCombatPick(stage)?.item.uuid ?? null;
    if (autoMusicUuid) {
      rememberCombatPick(autoMusicUuid);
      if (combat) await setFightStage(combat, stage.stage);
    }
  }
  const plan = planCombatStart({
    combatSoundscapeId,
    combatPlaylistId: combatPlaylist?.id ?? null,
    combatPlaylistPlaying: !!combatPlaylist?.playing,
    autoMusicUuid,
    state: getActiveState(),
    playingMusicUuids: service.playingMusicUuids(),
    directedUuid: watchedTrack(),
  });
  if (!plan) return;
  try {
    if (plan.activate) {
      await service.activateSoundscape(plan.activate, { combat: plan.remember, skipMusic: plan.skipScapeMusic, by: 'combatScape' });
    } else {
      await service.activateCombatMemory(plan.remember);
    }
    if (plan.playlist) await service.playCombatPlaylist(combatPlaylist);
    else if (plan.music) {
      const played = await service.playMusic(plan.music, { fromPeak: plan.music === autoMusicUuid, why: service.directorWhy('fight', plan.music) });
      if (plan.music === autoMusicUuid) watchDirected(played?.uuid);
    }
  } catch (err) {
    console.error(`${MODULE_ID} | combat audio failed`, err);
  }
}

/**
 * A fight starts when its round leaves 0. Every client hears of that, while Foundry's combatStart
 * hook runs only in the browser of whoever pressed Begin, who may not be the active GM.
 * Rounds going back to 0 end it without deleting it (some systems do).
 */
function onUpdateCombat(combat, changed) {
  if (!('round' in changed)) return;
  if (!changed.round) return onCombatGone(combat);
  if (!combat.previous?.round) return onCombatStart(combat);
}

async function onCombatGone(combat) {
  if (!isActiveGM() || !getSetting(SETTINGS.combatAutomation)) return;
  const otherCombatRunning = game.combats.some((c) => c.id !== combat.id && c.started);
  const plan = planCombatEnd({ state: getActiveState(), otherCombatRunning });
  if (!plan) return;
  try {
    if (plan.activate && getSoundscape(plan.activate)) {
      await service.activateSoundscape(plan.activate, { combat: null, extra: plan.restoreExtra, by: 'afterFight' });
    } else {
      await service.stopSoundscape({ withMusic: true, combat: null, extra: plan.restoreExtra });
      await service.stopMusic();
    }
    // The combat playlist goes quiet unless the music before the fight came from it.
    const fight = service.combatPlaylist();
    if (fight?.playing && !plan.resumeTracks.some((uuid) => uuid.startsWith(`${fight.uuid}.`))) await fight.stopAll();
    for (const uuid of plan.resumeTracks) {
      if (isSyrinscapeUuid(uuid)) {
        await service.playMusic(uuid, { remember: false, why: { by: 'afterFight' } });
        continue;
      }
      const track = fromUuidSync(uuid);
      if (track && !track.playing) await service.playMusic(uuid, { remember: false, why: { by: 'afterFight' } });
    }
    // Music the director had picked goes on being the director's.
    if (plan.directed && fromUuidSync(plan.directed)?.playing) watchDirected(plan.directed);
  } catch (err) {
    console.error(`${MODULE_ID} | restoring audio after combat failed`, err);
  }
}
