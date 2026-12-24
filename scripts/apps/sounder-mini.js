import { currentSuggestion, cycleSuggestion, suggestionResting, suggestionStep, suggestionTaken, tensionAvailable, tensionName, turnTension } from '../automation.js';
import { MODULE_ID } from '../constants.js';
import { creatureVolume, prepareLevels } from '../effect-level.js';
import { explainMatch } from '../director.js';
import { currentContext, gameGenre, getItem, isLongSound, libraryVersion } from '../library.js';
import * as music from '../music.js';
import * as service from '../service.js';
import { DIRECTOR_MODES, SETTINGS, getActiveState, getSetting, getSoundscape, setSetting } from '../settings.js';
import { triggerSpotEffect } from '../spot-effects.js';
import { runner } from '../runner.js';
import { isSyrinscapeUuid } from '../syrinscape-catalog.js';
import { mgsNoPreview } from '../mgs.js';
import { openCreatureSounds } from './creature-sounds.js';
import { isPlaylistAmbience } from '../playlist-ambience.js';
import { isAudioPath } from '../folder-sounds.js';
import * as syr from '../syrinscape.js';
import { reasonFor } from '../play-reason.js';
import { TENSION_LEVELS, tensionLevel } from '../tension.js';
import { SounderApp } from './sounder-app.js';

/** Narrow enough to sit under a clock or calendar widget (PF2e Docker's clock is 262px). */
const MINI_WIDTH = 262;
import { paintRanges } from './ui.js';

const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;

const PADS = 6;

/**
 * A small always-handy player for running a session: what plays, a few one-tap effects,
 * the director's pick when a scene changes, and a way to fade everything out.
 * The full Sounder window is for setting things up.
 */
/** Playing playlist tracks that are ambience (the scene's own playlist, tracks tagged ambience). */
function playlistAmbience() {
  if (!getSetting(SETTINGS.miniPlaylistAmbience)) return [];
  const shown = service.shownMusicTrack();
  const sceneId = canvas?.scene?.playlist?.id ?? null;
  return music.getPlayingTracks().filter((t) => {
    if (!t.playing || t.uuid === shown?.uuid) return false;
    const item = getItem(t.uuid);
    return isPlaylistAmbience({ playlistId: t.parent.id, kind: item?.kind ?? null, channel: t.channel || t.parent.channel, repeat: !!t.repeat }, sceneId);
  });
}

export class SounderMini extends HandlebarsApplicationMixin(ApplicationV2) {
  static #instance = null;

  static get instance() {
    return (this.#instance ??= new SounderMini());
  }

  static enabled() {
    return game.user.isGM && getSetting(SETTINGS.miniPlayer);
  }

  static toggle() {
    if (!this.enabled()) return null;
    const app = this.instance;
    if (app.rendered) return app.close();
    return app.render({ force: true });
  }

  static refresh() {
    if (this.#instance?.rendered) this.#instance.#renderSoon();
  }

  /** Reopen it after a reload if it was open. */
  static restore() {
    if (this.enabled() && getSetting(SETTINGS.miniState)?.open) this.instance.render({ force: true });
  }

  static DEFAULT_OPTIONS = {
    id: 'sounder-mini',
    classes: ['sounder', 'sounder-mini'],
    window: { title: 'SOUNDER.Mini.Title', icon: 'fa-solid fa-music', resizable: false, minimizable: true },
    position: { width: MINI_WIDTH, height: 'auto' },
    actions: {
      pause: SounderMini.#onPause,
      next: SounderMini.#onNext,
      loop: SounderMini.#onLoop,
      nextSuggestion: () => {
        cycleSuggestion();
        SounderMini.refresh();
        SounderApp.refresh(['director']);
      },
      stopMusic: () => service.stopMusic(),
      syrStop: (_event, target) => syr.stopLive(target.dataset.sid),
      stopAmbience: async () => {
        // Playlist tracks shown with the ambience stop with it.
        const tracks = playlistAmbience();
        await Promise.all(tracks.map((t) => t.parent.stopSound(t)));
        const state = getActiveState();
        const live = syr.getSyrinscapeLive();
        const sounders = state.id || state.extra.length || live.mood || live.layers.length;
        if (sounders || !tracks.length) await service.stopSoundscape({ withMusic: false });
      },
      stopEverything: () => service.stopEverything(),
      openFull: () => SounderApp.instance.render({ force: true }),
      fireShot: (_event, target) => triggerSpotEffect(getActiveState().id, target.dataset.shotId),
      fireEffect: (_event, target) => service.fireEffect(target.dataset.uuid),
      applySuggestion: SounderMini.#onApplySuggestion,
      buildScape: () => service.buildSceneSoundscapeFromUI(),
      removeLayer: (_event, target) => service.removeLayer(target.dataset.layerId),
      pauseLayer: (_event, target) => service.togglePauseLayer(target.dataset.layerId),
      syrPause: (_event, target) => syr.togglePauseLive(target.dataset.sid),
      toggleMoodParts: () => syr.toggleMoodParts().then(() => SounderApp.refresh(['deck'])),
      moodPartPause: (_event, target) => syr.toggleMoodPart(target.dataset.mood, target.dataset.sid).then(() => SounderApp.refresh(['deck'])),
      stopTrack: (_event, target) => {
        const track = fromUuidSync(target.dataset.uuid);
        return track?.parent.stopSound(track);
      },
      toggleLayers: SounderMini.#onToggleLayers,
      toggleCreatures: SounderMini.#onToggleCreatures,
      creatureSounds: () => openCreatureSounds(),
      fireCreature: (_event, target) => {
        const uuids = target.closest('[data-uuids]').dataset.uuids.split(',');
        return service.fireEffect(uuids[Math.floor(Math.random() * uuids.length)], { creature: true });
      },
      reviewCreature: SounderMini.#onReviewCreature,
      closeMini: function () {
        return this.close();
      },
    },
  };

  static PARTS = {
    main: { template: `modules/${MODULE_ID}/templates/mini.hbs` },
  };

  #renderSoon = foundry.utils.debounce(() => {
    if (this.rendered) this.render();
  }, 120);

  #suggestionCache = null;

  _initializeApplicationOptions(options) {
    const opts = super._initializeApplicationOptions(options);
    const saved = getSetting(SETTINGS.miniState) ?? {};
    // First time: bottom right, clear of the sidebar. After that, wherever the GM left it.
    opts.position.left = Number.isFinite(saved.left) ? saved.left : Math.max(0, window.innerWidth - MINI_WIDTH - 340);
    opts.position.top = Number.isFinite(saved.top) ? saved.top : Math.max(0, window.innerHeight - 260);
    return opts;
  }

  async _prepareContext(options) {
    const context = await super._prepareContext(options);
    const state = getActiveState();
    const scape = getSoundscape(state.id);
    const resting = getSetting(SETTINGS.directorMode) !== DIRECTOR_MODES.off && suggestionResting();
    return Object.assign(context, {
      music: this.#musicContext(),
      tension: this.#tensionContext(),
      ambience: this.#ambienceContext(state, scape),
      other: this.#otherContext(),
      pads: this.#pads(scape),
      combat: this.#combatContext(state),
      suggestion: resting ? null : this.#suggestion(state),
      build: (({ build }) => (build && !resting && !build.active ? build : null))({ build: service.sceneBuildInfo(state) }),
      creatures: this.#creatures(),
    });
  }

  #creatureCache = null;

  /** Creature sounds to fire by hand: the selected creature's, or the scene's. */
  #creatures() {
    if (!game.user.isGM || !getSetting(SETTINGS.miniCreatureSounds)) return null;
    const scene = canvas?.scene;
    const tokens = (scene?.tokens ?? []).map((t) => `${t.id}${t.hidden ? 'h' : ''}`).join();
    const picked = (canvas?.tokens?.controlled ?? []).map((t) => t.id).join();
    const key = `${libraryVersion()}|${scene?.id}|${tokens}|${picked}|${JSON.stringify(getSetting(SETTINGS.creatureKin))}|${game.combats.active?.started}|${[...service.fightTokenIds(scene)].join()}|${getSetting(SETTINGS.creaturesInFight)}`;
    if (this.#creatureCache?.key !== key) this.#creatureCache = { key, value: service.creatureSoundsNow() };
    const value = this.#creatureCache.value;
    // Every creature on the scene shows, those without a sound too (with a way to link one).
    if (!value.count) return null;
    prepareLevels(value.sounds.flatMap((s) => s.uuids).map((u) => getItem(u)?.path ?? (isAudioPath(u) ? u : null)).filter(Boolean));
    const open = getSetting(SETTINGS.miniState)?.creaturesOpen !== false;
    const reviewing = (uuids) => uuids.some((u) => (isSyrinscapeUuid(u) ? syr.isPreviewingSyrinscape(getItem(u)?.sid) : runner.isPreviewing(u)));
    const sounds = value.sounds.map((s) => ({ ...s, uuidList: s.uuids.join(','), reviewing: reviewing(s.uuids), tip: game.i18n.format('SOUNDER.Mini.PlayCreature', { name: s.name, creature: s.creature, variants: s.uuids.length > 1 ? ` · ${s.uuids.length}` : '' }) + (s.syrinscape ? ' · Syrinscape' : '') }));
    // Under each creature's name, so it's clear which sound is whose.
    const hiddenNames = new Set(value.hidden ?? []);
    const groups = (value.creatures ?? []).map((creature) => ({ creature, sounds: [], hidden: hiddenNames.has(creature) }));
    for (const sound of sounds) {
      const group = groups.find((g) => g.creature === sound.creature) ?? groups[groups.push({ creature: sound.creature, sounds: [] }) - 1];
      group.sounds.push(sound);
    }
    // Creatures with sounds first; the ones still waiting for a link after them.
    groups.sort((a, b) => Number(a.hidden) - Number(b.hidden) || Number(!a.sounds.length) - Number(!b.sounds.length));
    // Creatures without a sound share one line at the bottom instead of a block each.
    const matched = groups.filter((g) => g.sounds.length);
    const unmatched = groups.filter((g) => !g.sounds.length).map((g) => ({ creature: g.creature, hidden: g.hidden }));
    return {
      ...value,
      open,
      groups: matched,
      unmatched,
      labelled: groups.length > 1 || !value.focus || groups.some((g) => g.hidden),
    };
  }

  #musicContext() {
    const track = service.shownMusicTrack();
    if (track) {
      return {
        uuid: track.uuid,
        name: track.name,
        source: track.parent.name,
        why: track.playing || track.pausedTime ? reasonFor({ uuid: track.uuid, playlist: track.parent }) : null,
        paused: !track.playing,
        stopped: !track.playing && !track.pausedTime,
        canSkip: track.playing && track.parent.sounds.size > 1,
        canLoop: getSetting(SETTINGS.loopButton),
        loop: !!track.repeat,
        volume: foundry.audio.AudioHelper.volumeToInput(track.volume),
      };
    }
    const live = syr.getSyrinscapeLive();
    if (live.music) {
      return { syrinscape: true, sid: live.music.sid, name: live.music.name, source: 'Syrinscape', why: reasonFor({ uuid: `syrinscape:${live.music.sid}` }), volume: syr.elementVolume(live.music.sid) ?? 1 };
    }
    return null;
  }

  #tensionContext() {
    if (!tensionAvailable()) return null;
    const level = tensionLevel(getSetting(SETTINGS.tension));
    return { level, max: TENSION_LEVELS.length - 1, label: tensionName(level), hint: `SOUNDER.Tension.${currentContext().combat ? 'FightHint' : 'Hint'}` };
  }

  #ambienceContext(state, scape) {
    const live = syr.getSyrinscapeLive();
    const local = (scape?.layers.filter((l) => l.enabled && l.src && !state.off.includes(l.id)).length ?? 0) + state.extra.length;
    const syrCount = (live.mood ? 1 : 0) + live.layers.length;
    const playlist = playlistAmbience().map((t) => ({
      uuid: t.uuid,
      name: t.name,
      source: t.parent.name,
      volume: foundry.audio.AudioHelper.volumeToInput(t.volume),
    }));
    if (!scape && !local && !syrCount && !playlist.length) return null;
    // Every layer with its level, as in the full window's mixer.
    const mix = [
      ...(scape?.layers ?? []).filter((l) => l.enabled && l.src && !state.off.includes(l.id)),
      ...state.extra,
    ].map((l) => ({ id: l.id, name: l.name, level: state.mix[l.id] ?? l.volume, paused: state.paused.includes(l.id) }));
    const syrMix = [
      ...syr.moodRow(live.mood, () => SounderApp.refresh(['deck'])),
      ...live.layers.map((l) => ({ sid: l.sid, name: l.name, level: syr.elementVolume(l.sid) ?? 1, paused: !!l.paused })),
    ];
    return {
      // Nothing of Sounder's playing: the ambience is the playlist's (a scene's own playlist).
      name: scape?.name ?? (!local && !syrCount ? playlist[0].source : game.i18n.localize('SOUNDER.LiveMix')),
      icon: scape?.icon ?? (!local && !syrCount ? 'fa-solid fa-list' : 'fa-solid fa-wind'),
      layers: local + syrCount + playlist.length,
      master: state.master,
      showMaster: local > 0,
      open: getSetting(SETTINGS.miniState)?.layersOpen !== false,
      mix,
      syrMix,
      playlist,
      pausable: !!getSetting(SETTINGS.layerPause),
    };
  }

  /** Playlist tracks playing outside Sounder's music and ambience (a scene's playlist, a soundboard). */
  #otherContext() {
    const shown = service.shownMusicTrack();
    const ambience = new Set(playlistAmbience().map((t) => t.uuid));
    const tracks = music.getPlayingTracks().filter((t) => t.playing && t.uuid !== shown?.uuid && !ambience.has(t.uuid));
    return tracks.map((t) => ({
      uuid: t.uuid,
      name: t.name,
      source: t.parent.name,
      volume: foundry.audio.AudioHelper.volumeToInput(t.volume),
    }));
  }

  /** One-tap effects: the soundscape's spot effects first, then favorite effects. */
  #pads(scape) {
    const pads = (scape?.oneShots ?? [])
      .filter((o) => o.enabled && o.srcs.some((src) => !isLongSound(src)))
      .slice(0, PADS)
      .map((o) => ({ shotId: o.id, name: o.name, icon: 'fa-solid fa-bolt' }));
    for (const uuid of getSetting(SETTINGS.favorites) ?? []) {
      if (pads.length >= PADS) break;
      const item = getItem(uuid);
      if (item && (item.kind === 'sfx' || item.kind === 'sting')) pads.push({ uuid, name: item.name, icon: 'fa-solid fa-star' });
    }
    return pads;
  }

  #combatContext(state) {
    if (!getSetting(SETTINGS.combatAutomation)) return null;
    const playlist = service.combatPlaylist();
    const label = playlist?.name ?? game.i18n.localize('SOUNDER.CombatMusic.Director');
    return {
      active: !!state.combat,
      tooltip: game.i18n.format(state.combat ? 'SOUNDER.Mini.CombatOn' : 'SOUNDER.Mini.CombatReady', { music: label }),
    };
  }

  /** The director's pick, only when it is a strong match and not already what plays. */
  #suggestion(state) {
    if (getSetting(SETTINGS.directorMode) === DIRECTOR_MODES.off) return null;
    const scene = game.scenes.active ?? canvas?.scene;
    const key = `${libraryVersion()}|${scene?.id}|${state.id}|${service.playingAmbienceKeys().join()}|${service.playingMusicUuids().join()}|${suggestionStep()}|${getSetting(SETTINGS.tension)}|${gameGenre()}|${!!game.combats.active?.started}`;
    if (this.#suggestionCache?.key === key) return this.#suggestionCache.value;
    let value = null;
    if (!scene?.getFlag(MODULE_ID, 'soundscape')) {
      const pick = currentSuggestion({ cycled: true });
      const context = currentContext();
      const picks = [pick.music, ...pick.ambience].filter(Boolean);
      const strong = picks.some((r) => explainMatch(r.item, context).strong);
      if (picks.length && strong) {
        value = {
          names: picks.map((r) => r.item.name).join(' + '),
          music: pick.music?.item.uuid ?? '',
          ambience: pick.ambience.map((r) => r.item.uuid).join(','),
          keepAmbience: pick.keepAmbience,
          canCycle: pick.variants > 1 && getSetting(SETTINGS.suggestionCycle),
        };
      }
    }
    this.#suggestionCache = { key, value };
    return value;
  }

  _onRender(context, options) {
    super._onRender(context, options);
    const html = this.element;
    for (const input of html.querySelectorAll('input[data-track-volume]')) {
      input.oninput = (ev) => {
        const track = fromUuidSync(ev.currentTarget.dataset.trackVolume);
        music.setTrackVolume(track, foundry.audio.AudioHelper.inputToVolume(ev.currentTarget.value));
      };
    }
    for (const input of html.querySelectorAll('input[data-syr-element]')) {
      input.oninput = (ev) => syr.setElementVolume(ev.currentTarget.dataset.syrElement, ev.currentTarget.value);
    }
    syr.paintRings(html);
    for (const input of html.querySelectorAll('input[data-tension]')) {
      // The word follows the slider; the music changes once it is let go.
      input.oninput = (ev) => {
        const label = tensionName(ev.currentTarget.value);
        ev.currentTarget.setAttribute('aria-valuetext', label);
        ev.currentTarget.closest('.tension').querySelector('.sounder-tension-label').textContent = label;
      };
      input.onchange = (ev) => turnTension(ev.currentTarget.value);
    }
    for (const input of html.querySelectorAll('input[data-syr-part]')) {
      input.oninput = (ev) => {
        const { mood, syrPart } = ev.currentTarget.dataset;
        // Lit or dimmed as the slider moves: at 0 it stops, above 0 it plays.
        ev.currentTarget.closest('.part')?.classList.toggle('quiet', Number(ev.currentTarget.value) <= 0);
        syr.setMoodPartVolume(mood, syrPart, ev.currentTarget.value);
      };
    }
    for (const input of html.querySelectorAll('input[data-syr-mood]')) {
      input.oninput = (ev) => syr.setMoodVolume(ev.currentTarget.dataset.syrMood, ev.currentTarget.value);
    }
    for (const input of html.querySelectorAll('input[data-master-level]')) {
      input.oninput = (ev) => service.setMasterLevel(ev.currentTarget.value);
    }
    for (const input of html.querySelectorAll('input[data-layer-level]')) {
      input.oninput = (ev) => service.setLayerLevel(ev.currentTarget.dataset.layerLevel, ev.currentTarget.value);
    }
    paintRanges(html);
    this.#enableDrag();
    this.#remember({ open: true });
  }

  /** No title bar (it sits under a clock widget like one of its own): drag it by any empty spot. */
  #enableDrag() {
    const el = this.element;
    if (el.dataset.sounderDrag) return;
    el.dataset.sounderDrag = '1';
    el.addEventListener('pointerdown', (event) => {
      if (event.button !== 0 || event.target.closest('button, input, a, select, [data-action], .window-resize-handle')) return;
      event.preventDefault();
      const start = { x: event.clientX, y: event.clientY, left: this.position.left, top: this.position.top };
      el.classList.add('dragging');
      const move = (ev) => this.setPosition({ left: start.left + ev.clientX - start.x, top: start.top + ev.clientY - start.y });
      const up = () => {
        el.classList.remove('dragging');
        window.removeEventListener('pointermove', move);
        window.removeEventListener('pointerup', up);
      };
      window.addEventListener('pointermove', move);
      window.addEventListener('pointerup', up);
    });
  }

  setPosition(position) {
    const result = super.setPosition(position);
    this.#savePosition();
    return result;
  }

  #savePosition = foundry.utils.debounce(() => {
    if (!this.rendered) return;
    const { left, top } = this.position;
    this.#remember({ left, top });
  }, 400);

  async close(options = {}) {
    // Closing by hand means "don't bring it back after a reload".
    if (!options.keepOpenState) await this.#remember({ open: false });
    return super.close(options);
  }

  #remember(patch) {
    const current = getSetting(SETTINGS.miniState) ?? {};
    const next = { ...current, ...patch };
    if (JSON.stringify(next) === JSON.stringify(current)) return Promise.resolve();
    return setSetting(SETTINGS.miniState, next);
  }

  static async #onToggleCreatures() {
    const open = getSetting(SETTINGS.miniState)?.creaturesOpen !== false;
    await this.#remember({ creaturesOpen: !open });
    this.render();
  }

  /** Listen first, only on this computer, before the table hears it. */
  static async #onReviewCreature(_event, target) {
    const uuids = target.closest('[data-uuids]').dataset.uuids.split(',');
    const uuid = uuids[Math.floor(Math.random() * uuids.length)];
    const item = getItem(uuid) ?? (isAudioPath(uuid) ? { path: uuid } : null);
    if (!item) return;
    if (isSyrinscapeUuid(uuid)) await syr.toggleSyrinscapePreview(item, { onEnd: () => this.render() });
    else if (item.source === 'mgs') return mgsNoPreview();
    else await runner.togglePreview(uuids[0], item.path, { volume: await creatureVolume(item.path), loop: false });
    this.render();
  }

  static async #onToggleLayers() {
    const open = getSetting(SETTINGS.miniState)?.layersOpen !== false;
    await this.#remember({ layersOpen: !open });
    this.render();
  }

  static #onPause(_event, target) {
    return music.togglePause(fromUuidSync(target.closest('[data-uuid]')?.dataset.uuid));
  }

  static #onNext(_event, target) {
    return music.skip(fromUuidSync(target.closest('[data-uuid]')?.dataset.uuid), 1);
  }

  /** Loop the playing track (Foundry's own repeat flag), or let it move on again. */
  static async #onLoop(_event, target) {
    await music.toggleRepeat(fromUuidSync(target.closest('[data-uuid]')?.dataset.uuid));
    SounderMini.refresh();
    SounderApp.refresh(['deck']);
  }

  static #onApplySuggestion(_event, target) {
    const { music: musicUuid, ambience, keepAmbience } = target.dataset;
    suggestionTaken({ music: !!musicUuid });
    return service.applySuggestion({ musicUuid: musicUuid || null, ambienceUuids: ambience ? ambience.split(',') : [], keepAmbience: keepAmbience === 'true' });
  }
}
