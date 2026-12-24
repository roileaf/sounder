import { MODULE_ID } from './constants.js';
import { normalizeActiveState, normalizeSoundscapes } from './model.js';

export const SETTINGS = Object.freeze({
  soundscapes: 'soundscapes',
  activeState: 'activeState',
  directedTrack: 'directedTrack',
  playReason: 'playReason',
  whyPlaying: 'whyPlaying',
  neverSuggest: 'neverSuggest',
  neverSuggestButton: 'neverSuggestButton',
  soundCheck: 'soundCheck',
  combatSoundscape: 'combatSoundscape',
  combatPlaylist: 'combatPlaylist',
  combatIntensity: 'combatIntensity',
  areaSoundscapes: 'areaSoundscapes',
  journalLinks: 'journalLinks',
  crossfadeEnabled: 'crossfadeEnabled',
  defaultCrossfade: 'defaultCrossfade',
  sceneAutomation: 'sceneAutomation',
  sceneStopUnlinked: 'sceneStopUnlinked',
  combatAutomation: 'combatAutomation',
  spotEffects: 'spotEffects',
  autoSpotEffects: 'autoSpotEffects',
  stereoPan: 'stereoPan',
  nowPlayingWorld: 'nowPlayingWorld',
  nowPlayingClient: 'nowPlayingClient',
  sidebarButton: 'sidebarButton',
  directorMode: 'directorMode',
  learnHistory: 'learnHistory',
  history: 'history',
  favorites: 'favorites',
  tagOverrides: 'tagOverrides',
  deferPlaylistSidebar: 'deferPlaylistSidebar',
  miniPlayer: 'miniPlayer',
  miniState: 'miniState',
  dataVersion: 'dataVersion',
  syrinscapeEnabled: 'syrinscapeEnabled',
  syrinscapeToken: 'syrinscapeToken',
  syrinscapePlayer: 'syrinscapePlayer',
  syrinscapeInDirector: 'syrinscapeInDirector',
  syrinscapeMoodMusic: 'syrinscapeMoodMusic',
  audioAnalysis: 'audioAnalysis',
  levelVolume: 'levelVolume',
  trimSilence: 'trimSilence',
  ambienceMusicCheck: 'ambienceMusicCheck',
  combatFromPeak: 'combatFromPeak',
  directorBuilds: 'directorBuilds',
  creatureEffects: 'creatureEffects',
  evenCreatures: 'evenCreatures',
  creatureKin: 'creatureKin',
  directorIntensity: 'directorIntensity',
  tempoMatch: 'tempoMatch',
  tensionDial: 'tensionDial',
  tension: 'tension',
  djTransitions: 'djTransitions',
  miniCreatureSounds: 'miniCreatureSounds',
  creaturesInFight: 'creaturesInFight',
  miniPlaylistAmbience: 'miniPlaylistAmbience',
  layerPause: 'layerPause',
  moodParts: 'moodParts',
  sampleRings: 'sampleRings',
  libraryColumns: 'libraryColumns',
  loopButton: 'loopButton',
  suggestionCycle: 'suggestionCycle',
  suggestionRest: 'suggestionRest',
  suggestionPreview: 'suggestionPreview',
  directorContinues: 'directorContinues',
  genre: 'genre',
  compendiumPlaylists: 'compendiumPlaylists',
  mgsSounds: 'mgsSounds',
  trpgMusic: 'trpgMusic',
  ivanDuchTags: 'ivanDuchTags',
  dscrybSounds: 'dscrybSounds',
  soundModules: 'soundModules',
  disabledModuleSounds: 'disabledModuleSounds',
  soundFolders: 'soundFolders',
  folderIndex: 'folderIndex',
  syrinscapeGenres: 'syrinscapeGenres',
  syrinscapeLive: 'syrinscapeLive',
  syrinscapeMoodParts: 'syrinscapeMoodParts',
  syrinscapeSession: 'syrinscapeSession',
});

export const DIRECTOR_MODES = Object.freeze({ off: 'off', suggest: 'suggest', auto: 'auto' });

const listeners = new Map();

/** Subscribe to a setting change; several modules can listen to one setting. */
export function onSettingChange(key, fn) {
  if (!listeners.has(key)) listeners.set(key, new Set());
  listeners.get(key).add(fn);
}

function emit(key) {
  return (value) => {
    for (const fn of listeners.get(key) ?? []) {
      try {
        fn(value);
      } catch (err) {
        console.error(`${MODULE_ID} | setting listener for ${key} failed`, err);
      }
    }
  };
}

export function registerSettings() {
  const reg = (key, data) => game.settings.register(MODULE_ID, key, { onChange: emit(key), ...data });
  const name = (key) => `SOUNDER.Settings.${key}.Name`;
  const hint = (key) => `SOUNDER.Settings.${key}.Hint`;

  // Data (hidden)
  reg(SETTINGS.soundscapes, { scope: 'world', config: false, type: Array, default: [] });
  reg(SETTINGS.activeState, { scope: 'world', config: false, type: Object, default: {} });
  // The playing track the director picked (its uuid), so a reload or another GM's browser keeps following it.
  reg(SETTINGS.directedTrack, { scope: 'world', config: false, type: String, default: '' });
  // Where the GM set the tension dial (see tension.js).
  reg(SETTINGS.tension, { scope: 'world', config: false, type: Number, default: 0 });
  // What started the music playing now (see play-reason.js).
  reg(SETTINGS.playReason, { scope: 'world', config: false, type: Object, default: {} });
  // Sounds the director leaves out, everywhere or per scene (see never-suggest.js).
  reg(SETTINGS.neverSuggest, { scope: 'world', config: false, type: Object, default: {} });
  reg(SETTINGS.combatSoundscape, { scope: 'world', config: false, type: String, default: '' });
  reg(SETTINGS.history, { scope: 'world', config: false, type: Object, default: {} });
  reg(SETTINGS.favorites, { scope: 'world', config: false, type: Array, default: [] });

  // Director
  reg(SETTINGS.directorMode, {
    name: name('directorMode'),
    hint: hint('directorMode'),
    scope: 'world',
    config: true,
    type: String,
    choices: {
      off: 'SOUNDER.Director.Mode.off',
      suggest: 'SOUNDER.Director.Mode.suggest',
      auto: 'SOUNDER.Director.Mode.auto',
    },
    default: DIRECTOR_MODES.suggest,
  });
  reg(SETTINGS.genre, {
    name: name('genre'),
    hint: hint('genre'),
    scope: 'world',
    config: true,
    type: String,
    choices: {
      auto: 'SOUNDER.Genre.auto',
      fantasy: 'SOUNDER.Genre.fantasy',
      modern: 'SOUNDER.Genre.modern',
      scifi: 'SOUNDER.Genre.scifi',
      off: 'SOUNDER.Genre.off',
    },
    default: 'auto',
  });
  reg(SETTINGS.learnHistory, {
    name: name('learnHistory'),
    hint: hint('learnHistory'),
    scope: 'world',
    config: true,
    type: Boolean,
    default: true,
  });

  // Music player
  reg(SETTINGS.crossfadeEnabled, {
    name: name('crossfadeEnabled'),
    hint: hint('crossfadeEnabled'),
    scope: 'world',
    config: true,
    type: Boolean,
    default: true,
  });
  reg(SETTINGS.defaultCrossfade, {
    name: name('defaultCrossfade'),
    hint: hint('defaultCrossfade'),
    scope: 'world',
    config: true,
    type: Number,
    range: { min: 0, max: 15, step: 0.5 },
    default: 4,
  });
  reg(SETTINGS.nowPlayingWorld, {
    name: name('nowPlayingWorld'),
    hint: hint('nowPlayingWorld'),
    scope: 'world',
    config: true,
    type: Boolean,
    default: true,
  });
  reg(SETTINGS.nowPlayingClient, {
    name: name('nowPlayingClient'),
    hint: hint('nowPlayingClient'),
    scope: 'client',
    config: true,
    type: Boolean,
    default: true,
  });
  reg(SETTINGS.sidebarButton, {
    name: name('sidebarButton'),
    hint: hint('sidebarButton'),
    scope: 'world',
    config: true,
    type: Boolean,
    default: true,
    requiresReload: true,
  });

  // Soundscapes
  reg(SETTINGS.spotEffects, {
    name: name('spotEffects'),
    hint: hint('spotEffects'),
    scope: 'world',
    config: true,
    type: Boolean,
    default: true,
  });
  reg(SETTINGS.stereoPan, {
    name: name('stereoPan'),
    hint: hint('stereoPan'),
    scope: 'world',
    config: true,
    type: Boolean,
    default: true,
  });

  // Automation
  reg(SETTINGS.sceneAutomation, {
    name: name('sceneAutomation'),
    hint: hint('sceneAutomation'),
    scope: 'world',
    config: true,
    type: Boolean,
    default: true,
  });
  reg(SETTINGS.sceneStopUnlinked, {
    name: name('sceneStopUnlinked'),
    hint: hint('sceneStopUnlinked'),
    scope: 'world',
    config: true,
    type: Boolean,
    default: false,
  });
  reg(SETTINGS.combatIntensity, {
    name: name('combatIntensity'),
    hint: hint('combatIntensity'),
    scope: 'world',
    config: true,
    type: Boolean,
    default: true,
  });
  reg(SETTINGS.areaSoundscapes, {
    name: name('areaSoundscapes'),
    hint: hint('areaSoundscapes'),
    scope: 'world',
    config: true,
    type: Boolean,
    default: true,
  });
  reg(SETTINGS.journalLinks, {
    name: name('journalLinks'),
    hint: hint('journalLinks'),
    scope: 'world',
    config: true,
    type: Boolean,
    default: true,
    requiresReload: true,
  });
  reg(SETTINGS.miniPlayer, {
    name: name('miniPlayer'),
    hint: hint('miniPlayer'),
    scope: 'client',
    config: true,
    type: Boolean,
    default: true,
  });
  // Where the mini player sits and whether it was open, per browser.
  reg(SETTINGS.miniState, { scope: 'client', config: false, type: Object, default: {} });
  // One-time fixes to saved soundscapes that have run in this world.
  reg(SETTINGS.dataVersion, { scope: 'world', config: false, type: Number, default: 0 });
  reg(SETTINGS.deferPlaylistSidebar, {
    name: name('deferPlaylistSidebar'),
    hint: hint('deferPlaylistSidebar'),
    scope: 'client',
    config: true,
    type: Boolean,
    default: true,
  });
  reg(SETTINGS.autoSpotEffects, {
    name: name('autoSpotEffects'),
    hint: hint('autoSpotEffects'),
    scope: 'world',
    config: true,
    type: Boolean,
    default: true,
  });
  for (const key of [SETTINGS.directorBuilds, SETTINGS.creatureEffects, SETTINGS.directorIntensity, SETTINGS.tempoMatch, SETTINGS.tensionDial, SETTINGS.djTransitions, SETTINGS.suggestionRest, SETTINGS.evenCreatures]) {
    reg(key, { name: name(key), hint: hint(key), scope: 'world', config: true, type: Boolean, default: true });
  }
  reg(SETTINGS.compendiumPlaylists, {
    name: name('compendiumPlaylists'),
    hint: hint('compendiumPlaylists'),
    scope: 'world',
    config: true,
    type: Boolean,
    default: true,
    requiresReload: true,
  });
  reg(SETTINGS.disabledModuleSounds, {
    name: name('disabledModuleSounds'),
    hint: hint('disabledModuleSounds'),
    scope: 'world',
    config: true,
    type: Boolean,
    default: true,
    requiresReload: true,
  });
  reg(SETTINGS.soundModules, {
    name: name('soundModules'),
    hint: hint('soundModules'),
    scope: 'world',
    config: true,
    type: Boolean,
    default: true,
    requiresReload: true,
  });
  reg(SETTINGS.soundFolders, {
    name: name('soundFolders'),
    hint: hint('soundFolders'),
    scope: 'world',
    config: true,
    type: String,
    default: '',
    requiresReload: true,
  });
  // This browser's last scan of the sound folders (client: thousands of paths stay off the world).
  reg(SETTINGS.folderIndex, { scope: 'client', config: false, type: Object, default: {} });
  reg(SETTINGS.dscrybSounds, {
    name: name('dscrybSounds'),
    hint: hint('dscrybSounds'),
    scope: 'world',
    config: true,
    type: Boolean,
    default: true,
    requiresReload: true,
  });
  reg(SETTINGS.trpgMusic, {
    name: name('trpgMusic'),
    hint: hint('trpgMusic'),
    scope: 'world',
    config: true,
    type: Boolean,
    default: true,
    requiresReload: true,
  });
  reg(SETTINGS.ivanDuchTags, {
    name: name('ivanDuchTags'),
    hint: hint('ivanDuchTags'),
    scope: 'world',
    config: true,
    type: Boolean,
    default: true,
    requiresReload: true,
  });
  reg(SETTINGS.mgsSounds, {
    name: name('mgsSounds'),
    hint: hint('mgsSounds'),
    scope: 'world',
    config: true,
    type: Boolean,
    default: true,
    requiresReload: true,
  });
  reg(SETTINGS.directorContinues, {
    name: name('directorContinues'),
    hint: hint('directorContinues'),
    scope: 'world',
    config: true,
    type: Boolean,
    default: true,
  });
  reg(SETTINGS.suggestionPreview, {
    name: name('suggestionPreview'),
    hint: hint('suggestionPreview'),
    scope: 'client',
    config: true,
    type: Boolean,
    default: true,
    onChange: () => foundry.applications.instances.get('sounder-app')?.render({ parts: ['director'] }),
  });
  reg(SETTINGS.suggestionCycle, {
    name: name('suggestionCycle'),
    hint: hint('suggestionCycle'),
    scope: 'client',
    config: true,
    type: Boolean,
    default: true,
    onChange: () => {
      foundry.applications.instances.get('sounder-app')?.render({ parts: ['director'] });
      foundry.applications.instances.get('sounder-mini')?.render();
    },
  });
  reg(SETTINGS.loopButton, {
    name: name('loopButton'),
    hint: hint('loopButton'),
    scope: 'client',
    config: true,
    type: Boolean,
    default: true,
    onChange: () => {
      foundry.applications.instances.get('sounder-app')?.render({ parts: ['deck'] });
      foundry.applications.instances.get('sounder-mini')?.render();
    },
  });
  reg(SETTINGS.libraryColumns, {
    name: name('libraryColumns'),
    hint: hint('libraryColumns'),
    scope: 'client',
    config: true,
    type: Boolean,
    default: true,
    onChange: () => foundry.applications.instances.get('sounder-app')?.render({ parts: ['body'] }),
  });
  for (const key of ['whyPlaying', 'neverSuggestButton', 'soundCheck']) {
    reg(SETTINGS[key], { name: name(key), hint: hint(key), scope: 'world', config: true, type: Boolean, default: true });
  }
  reg(SETTINGS.sampleRings, {
    name: name('sampleRings'),
    hint: hint('sampleRings'),
    scope: 'client',
    config: true,
    type: Boolean,
    default: true,
  });
  reg(SETTINGS.moodParts, {
    name: name('moodParts'),
    hint: hint('moodParts'),
    scope: 'client',
    config: true,
    type: Boolean,
    default: true,
  });
  reg(SETTINGS.layerPause, {
    name: name('layerPause'),
    hint: hint('layerPause'),
    scope: 'client',
    config: true,
    type: Boolean,
    default: true,
  });
  reg(SETTINGS.miniPlaylistAmbience, {
    name: name('miniPlaylistAmbience'),
    hint: hint('miniPlaylistAmbience'),
    scope: 'client',
    config: true,
    type: Boolean,
    default: true,
  });
  reg(SETTINGS.miniCreatureSounds, {
    name: name('miniCreatureSounds'),
    hint: hint('miniCreatureSounds'),
    scope: 'client',
    config: true,
    type: Boolean,
    default: true,
  });
  reg(SETTINGS.creaturesInFight, {
    name: name('creaturesInFight'),
    hint: hint('creaturesInFight'),
    scope: 'client',
    config: true,
    type: Boolean,
    default: true,
  });
  // word -> the names its sounds go by, the GM's own rows over the built-in ones ([] hides a built-in row).
  reg(SETTINGS.creatureKin, { scope: 'world', config: false, type: Object, default: {} });
  // uuid -> tags the GM picked by hand, replacing the automatic ones.
  reg(SETTINGS.tagOverrides, { scope: 'world', config: false, type: Object, default: {} });
  // '' = the director picks combat music, otherwise a playlist id.
  reg(SETTINGS.combatPlaylist, { scope: 'world', config: false, type: String, default: '' });
  reg(SETTINGS.combatAutomation, {
    name: name('combatAutomation'),
    hint: hint('combatAutomation'),
    scope: 'world',
    config: true,
    type: Boolean,
    default: true,
  });

  // Syrinscape
  reg(SETTINGS.syrinscapeLive, { scope: 'world', config: false, type: Object, default: {} });
  // A mood's sounds as last seen, per browser: moodSid -> { seen, stopped }.
  reg(SETTINGS.syrinscapeMoodParts, { scope: 'client', config: false, type: Object, default: {} });
  reg(SETTINGS.syrinscapeSession, { scope: 'world', config: false, type: String, default: '' });
  reg(SETTINGS.syrinscapeEnabled, {
    name: name('syrinscapeEnabled'),
    hint: hint('syrinscapeEnabled'),
    scope: 'world',
    config: true,
    type: Boolean,
    default: true,
    requiresReload: true,
  });
  reg(SETTINGS.syrinscapeToken, {
    name: name('syrinscapeToken'),
    hint: hint('syrinscapeToken'),
    scope: 'client',
    config: true,
    type: String,
    default: '',
    requiresReload: true,
  });
  reg(SETTINGS.syrinscapePlayer, {
    name: name('syrinscapePlayer'),
    hint: hint('syrinscapePlayer'),
    scope: 'world',
    config: true,
    type: Boolean,
    default: true,
    requiresReload: true,
  });
  reg(SETTINGS.syrinscapeInDirector, {
    name: name('syrinscapeInDirector'),
    hint: hint('syrinscapeInDirector'),
    scope: 'world',
    config: true,
    type: Boolean,
    default: true,
  });
  reg(SETTINGS.audioAnalysis, {
    name: name('audioAnalysis'),
    hint: hint('audioAnalysis'),
    scope: 'world',
    config: true,
    type: Boolean,
    default: true,
  });
  for (const key of ['levelVolume', 'trimSilence', 'ambienceMusicCheck', 'combatFromPeak']) {
    reg(SETTINGS[key], {
      name: name(key),
      hint: hint(key),
      scope: 'world',
      config: true,
      type: Boolean,
      default: true,
    });
  }
  reg(SETTINGS.syrinscapeMoodMusic, {
    name: name('syrinscapeMoodMusic'),
    hint: hint('syrinscapeMoodMusic'),
    scope: 'world',
    config: true,
    type: Boolean,
    default: true,
  });
  reg(SETTINGS.syrinscapeGenres, {
    name: name('syrinscapeGenres'),
    hint: hint('syrinscapeGenres'),
    scope: 'world',
    config: true,
    type: String,
    choices: {
      all: 'SOUNDER.Syrinscape.Genre.all',
      fantasy: 'SOUNDER.Syrinscape.Genre.fantasy',
      pathfinder: 'SOUNDER.Syrinscape.Genre.pathfinder',
      dnd: 'SOUNDER.Syrinscape.Genre.dnd',
      scifi: 'SOUNDER.Syrinscape.Genre.scifi',
    },
    default: 'fantasy',
  });
}

export const getSetting = (key) => game.settings.get(MODULE_ID, key);
export const setSetting = (key, value) => game.settings.set(MODULE_ID, key, value);

export const getSoundscapes = () => normalizeSoundscapes(getSetting(SETTINGS.soundscapes));
export const getActiveState = () => normalizeActiveState(getSetting(SETTINGS.activeState));
export const getSoundscape = (id) => (id ? (getSoundscapes().find((s) => s.id === id) ?? null) : null);
