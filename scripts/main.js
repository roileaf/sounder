import { SounderApp } from './apps/sounder-app.js';
import { SounderMini } from './apps/sounder-mini.js';
import { analysisStatus, analyzeLibrary, startAudioAnalysis } from './audio-analysis.js';
import { SounderAnalyzer } from './apps/sounder-analyzer.js';
import { CreatureSounds, openCreatureSounds } from './apps/creature-sounds.js';
import { loadCompendiumSounds } from './compendium-sounds.js';
import { loadMgs } from './mgs.js';
import { loadTrpg } from './trpg-music.js';
import { loadIvanDuch } from './ivan-duch.js';
import { loadFolderSounds } from './folder-sounds.js';
import { loadDscryb } from './dscryb.js';
import { installOverflowTooltips } from './apps/ui.js';
import { SoundscapeEditor } from './apps/soundscape-editor.js';
import { currentSuggestion, registerAutomation, turnTension } from './automation.js';
import { MODULE_ID, SOCKET } from './constants.js';
import { getLibrary, invalidateLibrary, poolChanged } from './library.js';
import { carryLoop, installFadePatch, isActiveGM, startCrossfadeMonitor, syncWatched } from './music.js';
import { installPlaybackShaping } from './playback-shaping.js';
import { installTransitions } from './transitions.js';
import { onTrackUpdate } from './now-playing.js';
import { forgetReason } from './play-reason.js';
import { SoundCheck } from './apps/sound-check.js';
import { groupSettings } from './settings-groups.js';
import { installPlaylistSidebarDeferral, onDeferralSettingChange } from './perf.js';
import { registerAreaSoundscapes } from './region-sounds.js';
import { registerJournalLinks } from './journal-links.js';
import { runner } from './runner.js';
import * as service from './service.js';
import { SETTINGS, getActiveState, getSoundscapes, getSetting, onSettingChange, registerSettings } from './settings.js';
import * as syr from './syrinscape.js';
import { startSyrinscapePlayer } from './syrinscape-player.js';
import { restartSpotEffects, stopSpotEffects, triggerSpotEffect } from './spot-effects.js';

Hooks.once('init', () => {
  registerSettings();
  game.settings.registerMenu(MODULE_ID, 'creatureSoundsMenu', {
    name: 'SOUNDER.Creatures.Title',
    label: 'SOUNDER.Creatures.MenuLabel',
    hint: 'SOUNDER.Creatures.MenuHint',
    icon: 'fa-solid fa-paw',
    type: CreatureSounds,
    restricted: true,
  });
  installOverflowTooltips();
  registerAreaSoundscapes();
  registerJournalLinks();
  foundry.applications.handlebars.loadTemplates([`modules/${MODULE_ID}/templates/parts/pad.hbs`]);
  game.keybindings.register(MODULE_ID, 'open', {
    name: 'SOUNDER.Keybinding.Open',
    editable: [],
    restricted: true,
    onDown: () => {
      SounderApp.toggle();
      return true;
    },
  });
  game.keybindings.register(MODULE_ID, 'mini', {
    name: 'SOUNDER.Keybinding.Mini',
    editable: [],
    restricted: true,
    onDown: () => {
      SounderMini.toggle();
      return true;
    },
  });
});

Hooks.on('renderSettingsConfig', groupSettings);

Hooks.once('setup', () => {
  installFadePatch();
  installPlaybackShaping();
  installTransitions();
});

Hooks.once('ready', () => {
  installPlaylistSidebarDeferral();
  onSettingChange(SETTINGS.deferPlaylistSidebar, onDeferralSettingChange);
  onSettingChange(SETTINGS.miniPlayer, (on) => {
    if (on) SounderMini.restore();
    else foundry.applications.instances.get('sounder-mini')?.close({ keepOpenState: true });
  });
  SounderMini.restore();
  // Compendium playlists join the library first, so the listening covers them too.
  Promise.all([
    loadCompendiumSounds().catch((err) => console.error(`${MODULE_ID} | compendium playlists`, err)),
    loadMgs().catch((err) => console.error(`${MODULE_ID} | MGS`, err)),
    loadTrpg().catch((err) => console.error(`${MODULE_ID} | Tabletop RPG Music`, err)),
    loadIvanDuch().catch((err) => console.error(`${MODULE_ID} | Ivan Duch`, err)),
    loadFolderSounds().catch((err) => console.error(`${MODULE_ID} | sound folders`, err)),
    loadDscryb(() => {
      invalidateLibrary();
      SounderApp.refresh();
    }).catch((err) => console.error(`${MODULE_ID} | dScryb`, err)),
  ])
    .then(() => {
      invalidateLibrary();
      SounderApp.refresh();
      return startAudioAnalysis();
    })
    .catch((err) => console.error(`${MODULE_ID} | audio analysis`, err));
  Hooks.on(`${MODULE_ID}.analysisProgress`, (progress) => {
    SounderAnalyzer.refresh();
    const line = document.querySelector('#sounder-app .sounder-listening span');
    if (line && progress.running) line.textContent = game.i18n.format('SOUNDER.Listening', progress);
    else SounderApp.refresh(['nav']);
  });
  onSettingChange(SETTINGS.audioAnalysis, (on) => {
    if (on && isActiveGM()) analyzeLibrary().catch((err) => console.error(`${MODULE_ID} | audio analysis`, err));
  });
  if (isActiveGM()) service.upgradeSoundscapes().catch((err) => console.error(`${MODULE_ID} | soundscape upgrade`, err));
  game.socket.on(SOCKET, (msg) => {
    if (msg?.action === 'oneShot') runner.playOneShot(msg);
  });

  // Every client follows the world's ambience state. The window only re-renders the deck for
  // level changes, so a slider being dragged in the mixer isn't replaced mid-drag.
  let last = getActiveState();
  onSettingChange(SETTINGS.activeState, () => {
    runner.reconcile();
    const now = getActiveState();
    const idChanged = now.id !== last.id;
    const layersChanged =
      now.extra.map((l) => l.id).join() !== last.extra.map((l) => l.id).join() || now.off.join() !== last.off.join() || now.paused.join() !== last.paused.join();
    const shapeChanged = idChanged || layersChanged || !!now.combat !== !!last.combat
      || (Object.keys(now.mix).length > 0) !== (Object.keys(last.mix).length > 0);
    last = now;
    if (idChanged) restartSpotEffects();
    if (shapeChanged) SounderApp.refresh();
  });
  onSettingChange(SETTINGS.soundscapes, () => {
    runner.reconcile();
    restartSpotEffects();
    SounderApp.refresh();
  });
  onSettingChange(SETTINGS.combatSoundscape, () => SounderApp.refresh(['deck', 'body']));
  onSettingChange(SETTINGS.favorites, () => SounderApp.refresh(['body']));
  onSettingChange(SETTINGS.directorMode, () => SounderApp.refresh(['director']));
  onSettingChange(SETTINGS.spotEffects, () => {
    restartSpotEffects();
    SounderApp.refresh(['body']);
  });
  runner.reconcile();

  // The active GM drives timed parts; hand them over if a different GM becomes active.
  restartSpotEffects();
  Hooks.on('userConnected', () => (isActiveGM() ? restartSpotEffects() : stopSpotEffects()));
  if (game.user.isGM) {
    syncWatched();
    startCrossfadeMonitor();
  }

  registerAutomation();

  // Library index follows playlist edits.
  const libraryChanged = () => {
    invalidateLibrary();
    SounderApp.refresh();
  };
  for (const hook of ['createPlaylist', 'deletePlaylist', 'createPlaylistSound', 'deletePlaylistSound']) Hooks.on(hook, libraryChanged);
  Hooks.on('updatePlaylist', (playlist, changed, options, userId) => {
    // Only the browser that stopped it: another one's late write could wipe the next track's reason.
    if (changed.playing === false && userId === game.user.id) forgetReason({ playlist: playlist.id });
    if ('name' in changed || 'folder' in changed || 'mode' in changed || 'channel' in changed) return libraryChanged();
    if (options?.render !== false) SounderApp.refresh(['deck', 'body']);
  });
  Hooks.on('updatePlaylistSound', (track, changed, options, userId) => {
    onTrackUpdate(track, changed);
    // Note what plays even while no window shows it.
    if (changed.playing) service.shownMusicTrack();
    carryLoop(track, changed, options);
    // Paused (or seeking) music keeps its reason; stopped music loses it.
    if (changed.playing === false && !changed.pausedTime && userId === game.user.id) forgetReason({ uuid: track.uuid });
    if ('name' in changed || 'path' in changed || 'channel' in changed || 'repeat' in changed) return libraryChanged();
    if (options?.render !== false && ('playing' in changed || 'pausedTime' in changed)) {
      // The director offers music that isn't playing, so a track starting changes its suggestion.
      SounderApp.refresh('playing' in changed ? ['deck', 'body', 'director'] : ['deck', 'body']);
    }
  });
  // The director reads the scene, its darkness and combat.
  Hooks.on('canvasReady', () => {
    SounderApp.refresh(['director', 'body']);
    SounderMini.refresh();
  });
  // The mini player's creature sounds follow the selected token and the creatures on the scene.
  for (const hook of ['controlToken', 'createToken', 'deleteToken']) Hooks.on(hook, () => SounderMini.refresh());
  // Moving a token changes nothing here; hiding or revealing one does.
  Hooks.on('updateToken', (_token, changed) => 'hidden' in changed && SounderMini.refresh());
  Hooks.on('updateScene', (scene, changed) => {
    if ('active' in changed || 'name' in changed || 'environment' in changed || 'weather' in changed || 'flags' in changed) {
      SounderApp.refresh(['director', 'body']);
    }
  });
  for (const hook of ['combatStart', 'deleteCombat']) Hooks.on(hook, () => SounderApp.refresh(['director', 'body']));
  // combatStart fires before the fight is saved as started, and only for whoever pressed it.
  Hooks.on('updateCombat', (_combat, changed) => ('round' in changed || 'active' in changed) && SounderMini.refresh());
  for (const hook of ['createCombatant', 'deleteCombatant']) Hooks.on(hook, () => SounderMini.refresh());
  onSettingChange(SETTINGS.creaturesInFight, () => SounderMini.refresh());
  for (const key of [SETTINGS.playReason, SETTINGS.whyPlaying]) onSettingChange(key, () => SounderApp.refresh(['deck']));
  for (const key of [SETTINGS.neverSuggest, SETTINGS.neverSuggestButton]) {
    onSettingChange(key, () => {
      poolChanged();
      SounderApp.refresh(['director', 'deck']);
    });
  }
  for (const key of [SETTINGS.tension, SETTINGS.tensionDial]) onSettingChange(key, () => SounderApp.refresh(['director']));
  onSettingChange(SETTINGS.genre, () => SounderApp.refresh(['director', 'body']));

  // Syrinscape: catalog joins the library once loaded; live state shows on the deck.
  Hooks.on(`${MODULE_ID}.libraryChanged`, libraryChanged);
  onSettingChange(SETTINGS.tagOverrides, libraryChanged);
  onSettingChange(SETTINGS.combatPlaylist, () => SounderApp.refresh(['deck']));
  onSettingChange(SETTINGS.syrinscapeLive, () => SounderApp.refresh(['deck', 'body', 'director']));
  onSettingChange(SETTINGS.syrinscapeGenres, () => {
    syr.resetSyrinscapeItems();
    libraryChanged();
  });
  onSettingChange(SETTINGS.syrinscapeInDirector, () => SounderApp.refresh(['director', 'body']));
  if (syr.canControlSyrinscape()) {
    syr.loadCatalog();
  }
  startSyrinscapePlayer();

  game.modules.get(MODULE_ID).api = {
    /** Listen to library tracks not analyzed yet (force: all of them again). */
    analyzeAudio: (options) => analyzeLibrary(options),
    analysisStatus: () => analysisStatus(),
    analyzer: () => SounderAnalyzer.toggle(),
    /** The window linking creature types and traits to effect names. */
    creatureSounds: () => openCreatureSounds(),
    /** Look for files that playlists and soundscapes use but that are gone. */
    findBrokenSounds: () => SoundCheck.open(),
    /** Build (or reuse) the director's soundscape for the scene's biome and play it. */
    buildSceneSoundscape: (options) => service.buildSceneSoundscape(options),
    open: () => SounderApp.instance.render({ force: true }),
    toggle: () => SounderApp.toggle(),
    mini: () => SounderMini.toggle(),
    list: () => getSoundscapes(),
    active: () => getActiveState(),
    activate: (idOrName) => service.activateSoundscape(resolveId(idOrName)),
    stop: (options) => service.stopSoundscape(options),
    stopEverything: () => service.stopEverything(),
    edit: (idOrName) => new SoundscapeEditor({ soundscapeId: resolveId(idOrName) }).render({ force: true }),
    fireSpotEffect: (idOrName, shotIdOrName) => {
      const scape = getSoundscapes().find((s) => s.id === resolveId(idOrName));
      const shot = scape?.oneShots.find((o) => o.id === shotIdOrName || o.name === shotIdOrName);
      return shot ? triggerSpotEffect(scape.id, shot.id) : undefined;
    },
    library: () => getLibrary(),
    suggest: () => currentSuggestion(),
    playSuggestion: () => {
      const pick = currentSuggestion();
      return service.applySuggestion({ musicUuid: pick.music?.item.uuid ?? null, ambienceUuids: pick.ambience.map((a) => a.item.uuid) });
    },
    playMusic: (uuid) => service.playMusic(uuid),
    /** Turn the tension dial: 0 (as the scene has it), 1 (calm) to 5 (dread). */
    tension: (level) => turnTension(level),
    addLayer: (uuid) => service.toggleLayer(uuid),
    syrinscape: {
      reload: () => syr.loadCatalog({ force: true }),
      live: () => syr.getSyrinscapeLive(),
      stopAll: () => syr.stopAllSyrinscape(),
      toggleMood: (uuid) => service.toggleMood(uuid),
    },
  };
});

function resolveId(idOrName) {
  const list = getSoundscapes();
  return (list.find((s) => s.id === idOrName) ?? list.find((s) => s.name === idOrName))?.id ?? idOrName;
}

/** A "Sounder" button at the top of the Playlists sidebar. */
Hooks.on('renderPlaylistDirectory', (app, html) => {
  if (!game.user.isGM || !getSetting(SETTINGS.sidebarButton)) return;
  const root = html instanceof HTMLElement ? html : html?.[0];
  if (!root || root.querySelector('.sounder-open')) return;
  const button = document.createElement('button');
  button.type = 'button';
  button.className = 'sounder-open';
  button.innerHTML = `<i class="fa-solid fa-music"></i> ${game.i18n.localize('SOUNDER.Open')}`;
  button.dataset.tooltip = game.i18n.localize('SOUNDER.OpenHint');
  button.addEventListener('click', () => SounderApp.toggle());
  // Right-click: the mini player.
  button.addEventListener('contextmenu', (event) => {
    event.preventDefault();
    event.stopPropagation();
    if (SounderMini.enabled()) SounderMini.toggle();
    else SounderApp.toggle();
  });
  const header = root.querySelector('.header-actions') ?? root.querySelector('.directory-header');
  if (header) header.append(button);
  else root.prepend(button);
});
