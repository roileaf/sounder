import { currentSuggestion, cycleSuggestion, directorCombatPicks, recentCombatPicks, suggestionResting, suggestionTaken } from '../automation.js';
import { combatPlaylistChoices } from '../combat-plan.js';
import { MODULE_ID } from '../constants.js';
import { formatTime } from '../crossfade.js';
import { compareRanked, explainMatch, filterItems, hasStrongContext, nextPick, scoreItem, sourceOptions, topTags } from '../director.js';
import { currentContext, getItem, getLibrary, libraryVersion } from '../library.js';
import * as music from '../music.js';
import { runner } from '../runner.js';
import * as service from '../service.js';
import { DIRECTOR_MODES, SETTINGS, getActiveState, getSetting, getSoundscape, getSoundscapes, setSetting } from '../settings.js';
import { triggerSpotEffect } from '../spot-effects.js';
import * as syr from '../syrinscape.js';
import { TAG_GROUPS, tagText } from '../tagger.js';
import { SOUND_DRAG_TYPE, SoundscapeEditor } from './soundscape-editor.js';
import { SounderMini } from './sounder-mini.js';
import { SounderAnalyzer } from './sounder-analyzer.js';
import { SCAPE_DRAG_TYPE, soundscapeLink } from '../journal-links.js';
import * as ppImport from '../playlist-plus-import.js';
import { analysisStatus } from '../audio-analysis.js';
import { paintRanges } from './ui.js';
import { trackFor } from '../compendium-sounds.js';
import { mgsNoPreview } from '../mgs.js';
import { openCreatureSounds } from './creature-sounds.js';
import { openNeverSuggest } from './never-suggest.js';
import { SoundCheck } from './sound-check.js';
import { reasonFor } from '../play-reason.js';

const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;

const KIND_ICONS = {
  music: 'fa-solid fa-music',
  ambience: 'fa-solid fa-wind',
  sfx: 'fa-solid fa-bolt',
  sting: 'fa-solid fa-bell',
  mood: 'fa-solid fa-clapperboard',
};
const PAGE = 60;
const TAG_CHIPS = 8;

/** The play button says what it does: play music, add/remove a layer, fire an effect, start a mood. */
function playIcon(item, playing) {
  switch (item.kind) {
    case 'ambience':
      return playing ? 'fa-check' : 'fa-plus';
    case 'sfx':
    case 'sting':
      return 'fa-bolt';
    case 'mood':
      return playing ? 'fa-stop' : 'fa-clapperboard';
    default:
      return playing ? 'fa-stop' : 'fa-play';
  }
}
const EFFECT_KINDS = ['sfx', 'sting'];

const tagLabel = (tag) => game.i18n.localize(`SOUNDER.Tag.${tag}`);

/** Tags a playlist's name already says ("Combat" playlist -> combat), so rows don't repeat them. */
const namedTags = new Map();
function tagsInName(name) {
  let tags = namedTags.get(name);
  if (!tags) {
    tags = tagText(name ?? '');
    namedTags.set(name, tags);
  }
  return tags;
}

/** The Sounder window: what's playing, what fits now, and everything you own. */
export class SounderApp extends HandlebarsApplicationMixin(ApplicationV2) {
  static #instance = null;

  static get instance() {
    return (this.#instance ??= new SounderApp());
  }

  static toggle() {
    const app = this.instance;
    if (app.rendered) return app.close();
    return app.render({ force: true });
  }

  /** Re-render soon. Pass parts to limit the work, or nothing for the whole window. */
  static refresh(parts = null) {
    if (this.#instance?.rendered) this.#instance.scheduleRender(parts);
    // The mini player shows the same deck and director state.
    if (!parts || parts.includes('deck') || parts.includes('director')) SounderMini.refresh();
  }

  static DEFAULT_OPTIONS = {
    id: 'sounder-app',
    classes: ['sounder'],
    window: {
      title: 'SOUNDER.Title',
      icon: 'fa-solid fa-music',
      resizable: true,
      controls: [
        {
          icon: 'fa-solid fa-wave-square',
          label: 'SOUNDER.Analyzer.Title',
          action: 'openAnalyzer',
          visible: () => game.user.isGM,
        },
        {
          icon: 'fa-solid fa-link-slash',
          label: 'SOUNDER.Check.Title',
          action: 'soundCheck',
          visible: () => SoundCheck.available(),
        },
        {
          icon: 'fa-solid fa-ban',
          label: 'SOUNDER.Never.Title',
          action: 'neverSuggest',
          visible: () => game.user.isGM && getSetting(SETTINGS.neverSuggestButton),
        },
        {
          icon: 'fa-solid fa-file-import',
          label: 'SOUNDER.Import.Title',
          action: 'importPlaylistPlus',
          visible: () => game.user.isGM,
        },
      ],
    },
    position: { width: 600, height: 780 },
    actions: {
      switchTab: SounderApp.#onTab,
      kind: SounderApp.#onKind,
      moreTags: SounderApp.#onMoreTags,
      directorExpand: SounderApp.#onDirectorExpand,
      copyScapeLink: SounderApp.#onCopyScapeLink,
      importPlaylistPlus: SounderApp.#onImportPlaylistPlus,
      openMini: SounderApp.#onOpenMini,
      openAnalyzer: () => SounderAnalyzer.toggle(),
      soundCheck: () => SoundCheck.open(),
      neverSuggest: SounderApp.#onNeverSuggest,
      tag: SounderApp.#onTag,
      clearFilters: SounderApp.#onClearFilters,
      more: SounderApp.#onMore,
      play: SounderApp.#onPlay,
      preview: SounderApp.#onPreview,
      favorite: SounderApp.#onFavorite,
      addToScape: SounderApp.#onAddToScape,
      buildScape: () => service.buildSceneSoundscapeFromUI(),
      creatureSounds: () => openCreatureSounds(),
      editTags: SounderApp.#onEditTags,
      pause: SounderApp.#onPause,
      stopTrack: SounderApp.#onStopTrack,
      next: SounderApp.#onNext,
      loop: SounderApp.#onLoop,
      seek: SounderApp.#onSeek,
      stopMusic: SounderApp.#onStopMusic,
      stopAmbience: SounderApp.#onStopAmbience,
      stopEverything: SounderApp.#onStopEverything,
      stopOther: SounderApp.#onStopOther,
      removeLayer: SounderApp.#onRemoveLayer,
      pauseLayer: (_event, target) => service.togglePauseLayer(target.dataset.layerId),
      syrPause: (_event, target) => syr.togglePauseLive(target.dataset.sid),
      toggleMoodParts: () => syr.toggleMoodParts().then(() => SounderApp.refresh(['deck'])),
      moodPartPause: (_event, target) => syr.toggleMoodPart(target.dataset.mood, target.dataset.sid).then(() => SounderApp.refresh(['deck'])),
      saveLive: SounderApp.#onSaveLive,
      applySuggestion: SounderApp.#onApplySuggestion,
      nextSuggestion: SounderApp.#onNextSuggestion,
      previewSuggestion: SounderApp.#onPreviewSuggestion,
      altMusic: SounderApp.#onAltMusic,
      directorMode: SounderApp.#onDirectorMode,
      newScape: SounderApp.#onNewScape,
      editScape: SounderApp.#onEditScape,
      toggleScape: SounderApp.#onToggleScape,
      duplicateScape: SounderApp.#onDuplicateScape,
      deleteScape: SounderApp.#onDeleteScape,
      linkScene: SounderApp.#onLinkScene,
      combatScape: SounderApp.#onCombatScape,
      fireShot: SounderApp.#onFireShot,
      saveMix: SounderApp.#onSaveMix,
      syrStop: SounderApp.#onSyrStop,
      syrStopAll: SounderApp.#onSyrStopAll,
      syrRefresh: SounderApp.#onSyrRefresh,
      syrMixer: SounderApp.#onSyrMixer,
      combatMusic: SounderApp.#onCombatMusic,
    },
  };

  static PARTS = {
    deck: { template: `modules/${MODULE_ID}/templates/parts/deck.hbs` },
    director: { template: `modules/${MODULE_ID}/templates/parts/director.hbs` },
    nav: { template: `modules/${MODULE_ID}/templates/parts/nav.hbs` },
    body: { template: `modules/${MODULE_ID}/templates/parts/body.hbs`, scrollable: [''] },
  };

  /** Scene-ordered library rows and filter chips, reused until their inputs change. */
  // A few recent results each, so going back to a tab or filter is instant.
  #orderCache = new Map();
  #chipCache = new Map();

  /**
   * Tab bodies already built, kept out of the page while another tab shows. Going back to a tab
   * moves its rows back in: nothing is rebuilt or re-parsed, which on a busy Foundry page is the
   * difference between an instant switch and a visible stall. Any body render that is not a tab
   * switch (playback, favorites, filters, library changes) makes the kept bodies stale.
   */
  #tabBodies = new Map();
  #bodyEpoch = 0;
  #switchingTab = false;

  #bodyKey(tab = this.tab) {
    return [tab, this.#bodyEpoch, this.query, this.kind, [...this.sources].sort().join(), [...this.tags].sort().join(), this.showAllTags, this.#sourcesOpen].join('|');
  }

  #sourceCache = new Map();

  /** Every source the shown kind of sound comes from, for the sources menu (none when there's only one). */
  #sourceOptions(effects) {
    if (this.kind === 'mood') return null;
    const key = `${libraryVersion()}|${effects}|${effects ? '' : this.kind}`;
    let options = this.#sourceCache.get(key);
    if (!options) {
      const pool = filterItems(getLibrary(), { kind: effects ? null : this.kind, kinds: effects ? EFFECT_KINDS : null });
      options = SounderApp.#remember(this.#sourceCache, key, sourceOptions(pool));
    }
    if (options.length < 2 && !this.sources.size) return null;
    const label = (o) => o.label ?? game.i18n.localize(`SOUNDER.Source.${o.id}`);
    const rows = options.map((o) => ({ id: o.id, label: label(o), count: o.count, active: this.sources.has(o.id) }));
    // A picked source with nothing of this kind stays listed, so it can be unpicked.
    for (const id of this.sources) if (!options.some((o) => o.id === id)) rows.push({ id, label: id.replace(/^from:/, ''), count: 0, active: true });
    const picked = rows.filter((r) => r.active);
    const all = game.i18n.localize('SOUNDER.Source.all');
    return {
      rows,
      open: this.#sourcesOpen,
      query: this.#sourcesQuery,
      any: !!picked.length,
      label: !picked.length ? all : picked.length === 1 ? picked[0].label : `${picked[0].label} +${picked.length - 1}`,
      allLabel: all,
    };
  }

  /** Whether the sources menu is open; it stays open while sources are ticked. */
  #sourcesOpen = false;
  #sourcesAbort = null;
  /** What's typed in the sources menu's search, kept while ticking; focus goes there when it opens. */
  #sourcesQuery = '';
  #focusSourcesFind = false;

  #setSources(update) {
    update(this.sources);
    this.tags.clear();
    this.limit = PAGE;
    this.render({ parts: ['nav', 'body'] });
  }

  /** Keep a drop-down menu inside the window: narrower when the window is, and shifted left near its edge. */
  static #fitMenu(menu, win) {
    if (!menu || !win) return;
    const bounds = win.getBoundingClientRect();
    const gap = 8;
    menu.style.left = '';
    menu.style.maxWidth = `${Math.max(160, bounds.width - gap * 2)}px`;
    menu.style.minWidth = `${Math.min(240, bounds.width - gap * 2)}px`;
    const room = bounds.bottom - menu.getBoundingClientRect().top - gap;
    if (room > 120) menu.style.maxHeight = `${Math.min(320, room)}px`;
    const rect = menu.getBoundingClientRect();
    const over = rect.right - (bounds.right - gap);
    if (over > 0) menu.style.left = `${-Math.min(over, rect.left - (bounds.left + gap))}px`;
  }

  static #remember(cache, key, value, size = 8) {
    cache.delete(key);
    cache.set(key, value);
    if (cache.size > size) cache.delete(cache.keys().next().value);
    return value;
  }
  tab = 'library';
  /** The GM's choice from the expand/collapse button; null until they press it. */
  directorOpen = null;
  showAllTags = false;
  /** null (everything), 'playlist' or 'syrinscape'. */
  /** Sources picked in the sources menu (none = all). */
  sources = new Set();
  syrMixer = false;
  syrOther = 0;
  #syncing = false;
  kind = null;
  tags = new Set();
  query = '';
  limit = PAGE;
  #ticker = null;
  #pendingParts = new Set();
  #renderSoon = foundry.utils.debounce(() => {
    const parts = [...this.#pendingParts];
    this.#pendingParts.clear();
    this.render(parts.includes('*') ? {} : { parts });
  }, 120);
  #searchSoon = foundry.utils.debounce(() => {
    this.limit = PAGE;
    this.render({ parts: ['body'] });
  }, 180);

  scheduleRender(parts = null) {
    for (const part of parts ?? ['*']) this.#pendingParts.add(part);
    this.#renderSoon();
  }

  /* -------------------------------------------- */
  /*  Context                                     */
  /* -------------------------------------------- */

  async _prepareContext(options) {
    const context = await super._prepareContext(options);
    // Only build what is being redrawn: switching tabs must not recompute the deck or the director.
    const parts = new Set(options.parts ?? Object.keys(this.constructor.PARTS));
    if (parts.has('body') && !this.#switchingTab) {
      this.#bodyEpoch++;
      this.#tabBodies.clear();
    }
    const state = getActiveState();
    const scape = getSoundscape(state.id);
    const needsDirector = parts.has('director') || parts.has('body');
    const director = needsDirector ? currentContext() : null;
    const history = director?.scene ? service.sceneHistory(director.scene.id) : {};
    const favorites = new Set(getSetting(SETTINGS.favorites));
    const live = new Set([...state.extra.map((l) => l.ref), ...(scape?.layers ?? []).map((l) => l.ref)].filter(Boolean));
    const syrLive = syr.getSyrinscapeLive();
    const syrSids = new Set([syrLive.mood?.sid, syrLive.music?.sid, ...syrLive.layers.map((l) => l.sid)].filter(Boolean));
    const playing = (item) =>
      item.source === 'syrinscape' ? syrSids.has(item.sid) : !!trackFor(item.uuid)?.playing || live.has(item.uuid);
    const decorate = (item, score = null) => {
      const fromSyrinscape = item.source === 'syrinscape';
      return {
        ...item,
        icon: KIND_ICONS[item.kind] ?? KIND_ICONS.music,
        tagLabels: item.tags
          .filter((t) => !tagsInName(item.playlistName).has(t))
          .slice(0, 3)
          .map(tagLabel)
          .join(' · '),
        playIcon: playIcon(item, playing(item)),
        favorite: favorites.has(item.uuid),
        syrinscape: fromSyrinscape,
        playing: playing(item),
        canPreview: true,
        previewing: fromSyrinscape ? syr.isPreviewingSyrinscape(item.sid) : runner.isPreviewing(item.uuid),
        score,
      };
    };
    return Object.assign(context, {
      isGM: game.user.isGM,
      // While a soundscape is being edited, library sounds get a "+" that adds them to it.
      editingScape: game.user.isGM ? (SoundscapeEditor.current?.draftName ?? null) : null,
      tab: this.tab,
      deck: parts.has('deck') ? this.#deckContext(state, scape, syrLive) : null,
      director: parts.has('director') ? this.#directorContext(director, history, state) : null,
      nav: parts.has('nav') ? this.#navContext() : null,
      body: parts.has('body') ? this.#bodyContext(director, history, favorites, decorate, state) : null,
    });
  }

  /**
   * What the table hears, in two slots. Syrinscape sounds sit in the same slots as playlist
   * tracks (music in Music, loops and moods in Ambience), marked with a badge.
   */
  #deckContext(state, scape, syrLive) {
    const musicTracks = service.playingMusicTracks();
    // Nothing playing: the last track stays, paused or stopped, so it can be started again.
    const main = service.shownMusicTrack();
    let musicCtx = null;
    if (main) {
      const sound = main.sound;
      const duration = sound?.duration;
      const known = Number.isFinite(duration) && duration > 0;
      const time = main.playing ? (sound?.currentTime ?? 0) : (main.pausedTime ?? 0);
      musicCtx = {
        uuid: main.uuid,
        name: main.name,
        paused: !main.playing,
        stopped: !main.playing && !main.pausedTime,
        source: main.parent.name,
        why: main.playing || main.pausedTime ? reasonFor({ uuid: main.uuid, playlist: main.parent }) : null,
        volume: foundry.audio.AudioHelper.volumeToInput(main.volume),
        time: formatTime(time),
        duration: known ? formatTime(duration) : null,
        pct: known ? Math.min(100, (time / duration) * 100) : 0,
        canSkip: main.playing && main.parent.sounds.size > 1,
        canLoop: getSetting(SETTINGS.loopButton),
        loop: !!main.repeat,
      };
    } else if (syrLive.music) {
      musicCtx = {
        syrinscape: true,
        sid: syrLive.music.sid,
        name: syrLive.music.name,
        source: getItem(`syrinscape:${syrLive.music.sid}`)?.playlistName ?? 'Syrinscape',
        why: reasonFor({ uuid: `syrinscape:${syrLive.music.sid}` }),
        volume: syr.elementVolume(syrLive.music.sid) ?? 1,
      };
    }
    const musicSet = new Set(musicTracks.map((t) => t.uuid));
    const other = music.getPlayingTracks().filter((t) => t.playing && !musicSet.has(t.uuid));
    const localLayers = [
      ...(scape?.layers ?? []).filter((l) => l.enabled && l.src && !state.off.includes(l.id)),
      ...state.extra,
    ].map((l) => ({ id: l.id, name: l.name, level: state.mix[l.id] ?? l.volume, removable: true, paused: state.paused.includes(l.id) }));
    const syrLayers = [
      ...syr.moodRow(syrLive.mood, () => SounderApp.refresh(['deck'])),
      ...syrLive.layers.map((l) => ({ sid: l.sid, name: l.name, level: syr.elementVolume(l.sid) ?? 1, paused: !!l.paused })),
    ];
    // Element levels are fetched once, then the deck redraws with them.
    const unknown = [syrLive.music, ...syrLive.layers].filter((e) => e && syr.elementVolume(e.sid) === null).map((e) => e.sid);
    if (unknown.length) syr.loadElementVolumes(unknown).then((loaded) => loaded && SounderApp.refresh(['deck']));
    const hasAmbience = !!(scape || localLayers.length || syrLayers.length);
    return {
      music: musicCtx,
      moreMusic: Math.max(0, musicTracks.length - 1),
      empty: !musicCtx && !hasAmbience,
      ambienceName: hasAmbience ? (scape?.name ?? game.i18n.localize('SOUNDER.LiveMix')) : null,
      ambienceIcon: scape?.icon ?? 'fa-solid fa-wind',
      layers: localLayers,
      syrLayers,
      pausable: !!getSetting(SETTINGS.layerPause),
      showMaster: localLayers.length > 0,
      master: state.master,
      inCombat: !!state.combat,
      canSave: !!(state.extra.length || syrLayers.length),
      mixDirty: !!scape && Object.keys(state.mix).some((id) => scape.layers.some((l) => l.id === id)),
      other: other.length ? { count: other.length, names: other.map((t) => `${t.name} (${t.parent.name})`).join(' · ') } : null,
      syrinscape: this.#syrinscapeToolbar(),
      combatMusic: this.#combatMusicContext(),
    };
  }

  /** What plays when a fight starts, shown on the deck bar. */
  #combatMusicContext() {
    if (!game.user.isGM) return null;
    const plan = this.#combatMusicPlan();
    const playlist = service.combatPlaylist();
    return {
      label: plan.label,
      icon: plan.icon,
      chosen: !!playlist,
      playing: !!playlist?.playing,
      off: plan.off,
      tooltip: plan.tooltip,
    };
  }

  #combatPicksCache = null;

  /** The director's combat picks, recomputed only when the library, scene, mode or history change. */
  #combatPicks() {
    const sceneId = game.scenes.viewed?.id ?? '';
    const key = [libraryVersion(), sceneId, game.scenes.active?.id, getSetting(SETTINGS.directorMode), JSON.stringify(service.sceneHistory(sceneId))].join('|');
    if (this.#combatPicksCache?.key !== key) this.#combatPicksCache = { key, picks: directorCombatPicks() };
    return this.#combatPicksCache.picks;
  }

  /** The pick that plays at the next fight: the best one not heard in the last few fights. */
  #nextCombatPick() {
    return nextPick(this.#combatPicks(), recentCombatPicks());
  }

  /** In plain words: what plays when the next fight starts. */
  #combatMusicPlan() {
    const t = (k, data) => (data ? game.i18n.format(`SOUNDER.CombatMusic.${k}`, data) : game.i18n.localize(`SOUNDER.CombatMusic.${k}`));
    if (!getSetting(SETTINGS.combatAutomation)) {
      return { off: true, icon: 'fa-khanda', label: t('Off'), tooltip: t('OffHint') };
    }
    const playlist = service.combatPlaylist();
    const scape = getSoundscape(getSetting(SETTINGS.combatSoundscape));
    const withScape = scape ? ` ${t('PlusScape', { scape: scape.name })}` : '';
    if (playlist) {
      return { icon: 'fa-khanda', label: playlist.name, tooltip: `${t('WillPlay', { music: playlist.name })}${withScape} ${t('Restore')}` };
    }
    if (scape) {
      const own = scape.music.trackUuid ? (getItem(scape.music.trackUuid)?.name ?? fromUuidSync(scape.music.trackUuid)?.name) : null;
      const music = own ?? game.playlists.get(scape.music.playlistId)?.name ?? null;
      return {
        icon: 'fa-khanda',
        label: scape.name,
        tooltip: `${t('ScapeDecides', { scape: scape.name, music: music ?? t('KeepsMusic') })} ${t('Restore')}`,
      };
    }
    const top = this.#nextCombatPick()?.item;
    if (!top) return { icon: 'fa-wand-magic-sparkles', label: t('Nothing'), tooltip: t('NothingHint') };
    return {
      icon: 'fa-wand-magic-sparkles',
      label: top.name,
      tooltip: `${t('DirectorWillPlay', { music: top.name, source: top.playlistName ?? '' })} ${t('Restore')}`,
    };
  }

  /** The small Syrinscape button under the deck and its session-volume panel. */
  #syrinscapeToolbar() {
    if (!syr.syrinscapeEnabled() || !game.user.isGM) return null;
    const v = syr.syrinscapeVolumes;
    const info = syr.catalogInfo();
    return {
      connected: syr.canControlSyrinscape(),
      open: this.syrMixer,
      other: this.syrOther,
      loading: info.loading,
      catalogCount: info.count,
      channels: [
        { id: 'global', label: game.i18n.localize('SOUNDER.Syrinscape.Master'), value: v.global ?? 1 },
        { id: 'music', label: game.i18n.localize('SOUNDER.Kind.music'), value: v.music ?? 1 },
        { id: 'oneshot', label: game.i18n.localize('SOUNDER.Syrinscape.OneShots'), value: v.oneshot ?? 1 },
      ],
    };
  }

  /**
   * Filtered library, best fit for the scene first. Sorting ~30k sounds is the costly part of a
   * render, so the result is kept until the library, the filters, the scene or its history change.
   */
  #orderedLibrary(library, director, history, favorites = new Set()) {
    // The Effects tab is the library limited to one-shot sounds.
    const kinds = this.tab === 'effects' ? EFFECT_KINDS : null;
    const kind = this.tab === 'effects' ? null : this.kind;
    const key = [
      libraryVersion(),
      this.tab === 'effects' ? 'fx' : 'lib',
      this.query,
      kind,
      [...this.sources].sort().join(),
      [...this.tags].sort().join(),
      director.scene?.id,
      [...director.tags].map(([t, w]) => `${t}${w}`).join(),
      director.playlistId,
      JSON.stringify(history),
      [...favorites].sort().join(),
    ].join('|');
    const cached = this.#orderCache.get(key);
    if (cached) return SounderApp.#remember(this.#orderCache, key, cached);
    // One row per audio file, even when several playlists contain it.
    const seen = new Set();
    const filter = { query: this.query, kind, kinds, tags: [...this.tags], source: [...this.sources] };
    const matches = filterItems(library, filter).filter((item) => {
      const k = item.path || item.uuid;
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    });
    // With no search text the list is ordered by how well each sound fits the scene. When the scene
    // gives nothing to go on, only what was played here before moves up; the rest is A to Z.
    const strong = hasStrongContext(director);
    const score = (item) => {
      const plays = history[item.uuid] ?? 0;
      if (strong) return scoreItem(item, director, plays);
      // Nothing to go on from the scene: your favorites, then what you played here, then A to Z.
      return (favorites.has(item.uuid) ? 3 : 0) + (plays ? 2 * Math.log2(1 + plays) : 0);
    };
    const ordered = this.query
      ? matches.map((item) => ({ item, score: null }))
      : matches.map((item) => ({ item, score: score(item) })).sort(compareRanked);
    return SounderApp.#remember(this.#orderCache, key, ordered);
  }

  #directorContext(director, history, state) {
    const mode = getSetting(SETTINGS.directorMode);
    const scene = director.scene;
    const tags = [...director.tags.entries()]
      .sort((a, b) => b[1] - a[1])
      .slice(0, 8)
      .map(([tag]) => ({ tag, label: tagLabel(tag) }));
    const linkedId = scene?.getFlag(MODULE_ID, 'soundscape');
    const linked = getSoundscape(linkedId);
    const ctx = {
      mode,
      modes: Object.values(DIRECTOR_MODES).map((m) => ({
        id: m,
        label: game.i18n.localize(`SOUNDER.Director.Mode.${m}`),
        icon: { off: 'fa-power-off', suggest: 'fa-lightbulb', auto: 'fa-robot' }[m] ?? 'fa-circle',
        tip: `${game.i18n.localize(`SOUNDER.Director.Mode.${m}`)}: ${game.i18n.localize(`SOUNDER.Director.ModeHint.${m}`)}`,
        active: m === mode,
      })),
      sceneName: scene?.name ?? game.i18n.localize('SOUNDER.Director.NoScene'),
      tags,
      scenePlaylist: scene?.playlist?.name ?? null,
      linked: linked ? { id: linked.id, name: linked.name, icon: linked.icon, active: state.id === linked.id } : null,
      suggestion: null,
      build: linked ? null : service.sceneBuildInfo(state),
    };
    if (ctx.build?.active) ctx.build = null;
    // The paw opens Creature sounds even on scenes with nothing to build.
    ctx.creatureLink = game.user.isGM && getSetting(SETTINGS.creatureEffects);
    // One line unless there is a strong pick to explain, or the GM opened the details.
    const finish = () => {
      const auto = !ctx.suggestion || ctx.suggestion.weak;
      ctx.compact = this.directorOpen === null ? auto : !this.directorOpen;
      ctx.canExpand = !!ctx.suggestion || !!ctx.build;
      return ctx;
    };
    if (mode === DIRECTOR_MODES.off || linked) return finish();
    if (suggestionResting()) {
      ctx.resting = { canAsk: getSetting(SETTINGS.suggestionCycle) };
      return finish();
    }
    const pick = currentSuggestion({ cycled: true });
    if (pick.music || pick.ambience.length) {
      const explain = (r) => explainMatch(r.item, director, history[r.item.uuid] ?? 0);
      const picks = [pick.music, ...pick.ambience].filter(Boolean);
      const reasons = picks.map(explain);
      const tagsMatched = [...new Set(reasons.flatMap((r) => r.tags))].slice(0, 3).map(tagLabel);
      const why = [];
      if (tagsMatched.length) why.push(game.i18n.format('SOUNDER.Director.Fits', { tags: tagsMatched.join(', ') }));
      if (reasons.some((r) => r.scenePlaylist)) why.push(game.i18n.localize('SOUNDER.Director.FromScenePlaylist'));
      if (reasons.some((r) => r.learned)) why.push(game.i18n.localize('SOUNDER.Director.PlayedBefore'));
      if (reasons.some((r) => r.sameKey)) why.push(game.i18n.localize('SOUNDER.Director.SameKey'));
      if (reasons.some((r) => r.sameTempo)) why.push(game.i18n.localize('SOUNDER.Director.SameTempo'));
      const verb = pick.music && pick.ambience.length ? 'PlayBoth' : pick.music ? 'PlayMusic' : 'PlayAmbience';
      ctx.suggestion = {
        why: why.join(' · '),
        weak: !reasons.some((r) => r.strong),
        verb: game.i18n.localize(`SOUNDER.Director.${verb}`),
        autopilot: mode === DIRECTOR_MODES.auto,
        autopilotBlocked: mode === DIRECTOR_MODES.auto && !!scene?.playlist,
        music: pick.music ? { uuid: pick.music.item.uuid, name: pick.music.item.name, source: pick.music.item.playlistName } : null,
        alternatives: pick.musicAlternatives.slice(0, 3).map((r) => ({ uuid: r.item.uuid, name: r.item.name })),
        ambience: pick.ambience.map((r) => ({ uuid: r.item.uuid, name: r.item.name })),
        ambienceUuids: pick.ambience.map((r) => r.item.uuid).join(','),
        keepAmbience: pick.keepAmbience,
        names: [pick.music?.item.name, ...pick.ambience.map((r) => r.item.name)].filter(Boolean).join(' + '),
        canCycle: pick.variants > 1 && getSetting(SETTINGS.suggestionCycle),
        canBan: getSetting(SETTINGS.neverSuggestButton),
        canPreview: getSetting(SETTINGS.suggestionPreview) && picks.some((r) => r.item.source !== 'mgs'),
        previewing: SounderApp.#previewingMix(picks.map((r) => r.item)),
      };
    }
    return finish();
  }

  #navContext() {
    const listening = analysisStatus();
    const hasMoods = getLibrary().some((i) => i.kind === 'mood');
    const kinds = [null, 'music', 'ambience', 'sfx', ...(hasMoods ? ['mood'] : [])].map((k) => ({
      id: k ?? '',
      label: game.i18n.localize(`SOUNDER.Kind.${k ?? 'all'}`),
      icon: k ? KIND_ICONS[k] : 'fa-solid fa-border-all',
      active: this.kind === k,
    }));
    const effects = this.tab === 'effects';
    const chipKey = `${libraryVersion()}|${this.tab}|${this.kind}|${[...this.sources].sort().join()}`;
    let available = this.#chipCache.get(chipKey);
    if (!available) {
      const pool = filterItems(getLibrary(), {
        kind: effects ? null : this.kind,
        kinds: effects ? EFFECT_KINDS : null,
        source: [...this.sources],
      });
      available = SounderApp.#remember(this.#chipCache, chipKey, topTags(pool, 64).map(({ tag }) => tag));
    }
    // Tags that describe this scene come first, then the most common ones.
    const scene = currentContext();
    const sceneTags = [...scene.tags.entries()].sort((a, b) => b[1] - a[1]).map(([t]) => t).filter((t) => available.includes(t));
    const ordered = [...new Set([...this.tags, ...sceneTags, ...available])];
    const shown = this.showAllTags ? ordered : ordered.slice(0, Math.max(TAG_CHIPS, this.tags.size));
    const chips = shown.map((tag) => ({ tag, label: tagLabel(tag), active: this.tags.has(tag), scene: sceneTags.includes(tag) }));
    return {
      tabs: ['library', 'scapes', 'effects'].map((t) => ({ id: t, label: game.i18n.localize(`SOUNDER.Tabs.${t}`), active: this.tab === t })),
      showFilters: this.tab === 'library' || effects,
      kinds: effects ? null : kinds,
      sources: this.#sourceOptions(effects),
      chips,
      moreTags: !this.showAllTags && ordered.length > shown.length ? ordered.length - shown.length : 0,
      lessTags: this.showAllTags && ordered.length > TAG_CHIPS,
      query: this.query,
      filtered: !!(this.query || this.tags.size || (!effects && this.kind) || this.sources.size),
      listening: listening.running && this.tab === 'library' ? game.i18n.format('SOUNDER.Listening', listening) : null,
    };
  }

  #bodyContext(director, history, favorites, decorate, state) {
    const library = getLibrary();
    if (this.tab === 'library') {
      const ordered = this.#orderedLibrary(library, director, history, favorites);
      return {
        items: ordered.slice(0, this.limit).map(({ item, score }) => decorate(item, score)),
        total: ordered.length,
        hasMore: ordered.length > this.limit,
        order: this.query ? null : game.i18n.localize(hasStrongContext(director) ? 'SOUNDER.RankedForScene' : 'SOUNDER.RankedAZ'),
        columns: getSetting(SETTINGS.libraryColumns),
      };
    }
    if (this.tab === 'effects') {
      const fav = library.filter((i) => EFFECT_KINDS.includes(i.kind) && favorites.has(i.uuid));
      const rest = this.#orderedLibrary(library, director, history, favorites).filter(({ item }) => !favorites.has(item.uuid));
      return {
        favorites: fav.map((i) => decorate(i)),
        pads: rest.slice(0, this.limit).map(({ item }) => decorate(item)),
        total: rest.length,
        hasMore: rest.length > this.limit,
        heading: game.i18n.localize(hasStrongContext(director) && !this.query ? 'SOUNDER.EffectsForScene' : 'SOUNDER.AllEffects'),
      };
    }
    // Soundscapes
    const combatId = getSetting(SETTINGS.combatSoundscape);
    const viewed = canvas?.scene ?? game.scenes.viewed;
    // Linked scenes, looked up once rather than once per soundscape (worlds can hold hundreds).
    const scenesByScape = new Map();
    for (const s of game.scenes) {
      const id = s.getFlag(MODULE_ID, 'soundscape');
      if (!id) continue;
      if (!scenesByScape.has(id)) scenesByScape.set(id, []);
      scenesByScape.get(id).push(s);
    }
    const all = getSoundscapes()
      .filter((s) => !this.query || s.name.toLowerCase().includes(this.query.toLowerCase()))
      .map((scape) => {
        const active = state.id === scape.id;
        const scenes = scenesByScape.get(scape.id) ?? [];
        const music = scape.music.trackUuid ? fromUuidSync(scape.music.trackUuid) : game.playlists.get(scape.music.playlistId);
        const tags = this.#scapeTags(scape);
        const fit = scoreItem({ tags, kind: 'scape' }, director);
        return {
          id: scape.id,
          name: scape.name,
          icon: scape.icon,
          active,
          fit,
          fits: fit >= 2,
          musicName: music?.name ?? null,
          layerCount: scape.layers.length,
          shotCount: scape.oneShots.length,
          isCombat: combatId === scape.id,
          scenes: scenes.map((s) => s.name).join(', '),
          linkedToViewed: !!viewed && scenes.some((s) => s.id === viewed.id),
          shots: active ? scape.oneShots.filter((o) => o.enabled).map((o) => ({ id: o.id, name: o.name })) : [],
        };
      })
      .sort((a, b) => b.active - a.active || b.fit - a.fit || a.name.localeCompare(b.name));
    return {
      scapes: all.slice(0, this.limit),
      total: all.length,
      hasMore: all.length > this.limit,
      spotEffectsOn: getSetting(SETTINGS.spotEffects),
    };
  }

  #scapeTagCache = new Map();

  /** A soundscape's tags, from its own tags, name and layer names; kept until those change. */
  #scapeTags(scape) {
    const key = `${scape.id}|${scape.name}|${scape.tags.join()}|${scape.layers.map((l) => l.name).join()}`;
    let tags = this.#scapeTagCache.get(key);
    if (!tags) {
      tags = [...new Set([...scape.tags, ...tagText(scape.name, ...scape.layers.map((l) => l.name))])];
      if (this.#scapeTagCache.size > 2000) this.#scapeTagCache.clear();
      this.#scapeTagCache.set(key, tags);
    }
    return tags;
  }

  /* -------------------------------------------- */
  /*  Rendering                                   */
  /* -------------------------------------------- */

  _onRender(context, options) {
    super._onRender(context, options);
    const html = this.element;

    // Soundscape cards drag into journal pages as play links.
    if (!html.dataset.sounderDrag) {
      html.dataset.sounderDrag = '1';
      html.addEventListener('dragstart', (event) => {
        // Library sounds drag into the soundscape editor (effects, layers, music).
        const sound = event.target.closest?.('.sounder-row[data-uuid], .sounder-pad[data-uuid]');
        if (sound) {
          const item = getItem(sound.dataset.uuid);
          event.dataTransfer.setData('text/plain', JSON.stringify({ type: SOUND_DRAG_TYPE, uuid: sound.dataset.uuid, name: item?.name }));
          event.dataTransfer.effectAllowed = 'copy';
          return;
        }
        const card = event.target.closest?.('.sounder-scape[data-scape-id]');
        if (!card) return;
        const scape = getSoundscape(card.dataset.scapeId);
        if (!scape) return;
        event.dataTransfer.setData('text/plain', JSON.stringify({ type: SCAPE_DRAG_TYPE, id: scape.id, name: scape.name }));
        event.dataTransfer.effectAllowed = 'copy';
      });
    }

    const search = html.querySelector('[data-sounder-search]');
    if (search && !search.dataset.bound) {
      search.dataset.bound = '1';
      search.addEventListener('input', (ev) => {
        this.query = ev.currentTarget.value;
        this.#searchSoon();
      });
    }
    for (const input of html.querySelectorAll('input[data-track-volume]')) {
      input.oninput = (ev) => {
        const track = fromUuidSync(ev.currentTarget.dataset.trackVolume);
        music.setTrackVolume(track, foundry.audio.AudioHelper.inputToVolume(ev.currentTarget.value));
      };
    }
    for (const input of html.querySelectorAll('input[data-layer-level]')) {
      input.oninput = (ev) => service.setLayerLevel(ev.currentTarget.dataset.layerLevel, ev.currentTarget.value);
    }
    const menu = html.querySelector('[data-sounder-sources]');
    if (menu) {
      menu.querySelector('[data-sources-toggle]').onclick = () => {
        this.#sourcesOpen = !this.#sourcesOpen;
        this.#sourcesQuery = '';
        this.#focusSourcesFind = this.#sourcesOpen;
        this.render({ parts: ['nav'] });
      };
      const find = menu.querySelector('input[data-sources-find]');
      if (find) {
        const rows = [...menu.querySelectorAll('label[data-name]')];
        const apply = () => {
          this.#sourcesQuery = find.value;
          const words = find.value.toLowerCase().split(/\s+/).filter(Boolean);
          for (const row of rows) {
            const name = row.dataset.name.toLowerCase();
            row.hidden = !words.every((w) => name.includes(w));
          }
        };
        find.oninput = apply;
        // Enter ticks the first source still shown.
        find.onkeydown = (ev) => {
          if (ev.key !== 'Enter') return;
          ev.preventDefault();
          const box = rows.find((r) => !r.hidden)?.querySelector('input[data-source]');
          if (!box) return;
          box.checked = !box.checked;
          box.dispatchEvent(new Event('change'));
        };
        apply();
        SounderApp.#fitMenu(menu.querySelector('.sounder-sources-menu'), this.element);
        if (this.#focusSourcesFind) {
          this.#focusSourcesFind = false;
          find.focus();
        }
      }
      const all = menu.querySelector('[data-sources-all]');
      if (all) all.onclick = () => this.#setSources((set) => set.clear());
      // Ticking keeps the search box focused, so several can be picked by typing.
      const refocus = () => (this.#focusSourcesFind = !!this.#sourcesQuery);
      for (const box of menu.querySelectorAll('input[data-source]')) {
        box.onchange = (ev) => {
          refocus();
          const id = ev.currentTarget.dataset.source;
          const on = ev.currentTarget.checked;
          this.#setSources((set) => (on ? set.add(id) : set.delete(id)));
        };
      }
    }
    // A click anywhere outside the open sources menu closes it.
    this.#sourcesAbort?.abort();
    this.#sourcesAbort = null;
    if (this.#sourcesOpen) {
      this.#sourcesAbort = new AbortController();
      const close = (ev) => {
        if (ev.type === 'keydown' && ev.key !== 'Escape') return;
        if (ev.type === 'pointerdown' && ev.target.closest?.('[data-sounder-sources]')) return;
        this.#sourcesOpen = false;
        this.#sourcesAbort?.abort();
        this.#sourcesAbort = null;
        if (this.rendered) this.render({ parts: ['nav'] });
      };
      document.addEventListener('pointerdown', close, { signal: this.#sourcesAbort.signal, capture: true });
      document.addEventListener('keydown', close, { signal: this.#sourcesAbort.signal });
    }
    for (const input of html.querySelectorAll('input[data-syr-channel]')) {
      input.oninput = (ev) => syr.setChannelVolume(ev.currentTarget.dataset.syrChannel, ev.currentTarget.value);
    }
    for (const input of html.querySelectorAll('input[data-syr-element]')) {
      input.oninput = (ev) => syr.setElementVolume(ev.currentTarget.dataset.syrElement, ev.currentTarget.value);
    }
    syr.paintRings(html);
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
    paintRanges(html);
    this.#startTicker();
  }

  _onClose(options) {
    super._onClose(options);
    if (this.#ticker) clearInterval(this.#ticker);
    this.#ticker = null;
    runner.stopPreviews();
    syr.stopSyrinscapePreview();
    this.#sourcesAbort?.abort();
    this.#sourcesAbort = null;
    this.#sourcesOpen = false;
  }

  /**
   * Ask Syrinscape what is really playing (it can be changed from the Syrinscape app too).
   * Runs when the window opens and every 15 seconds while it is open.
   */
  async #syncSyrinscape() {
    if (this.#syncing || !syr.canControlSyrinscape()) return;
    this.#syncing = true;
    try {
      const result = await syr.syncSyrinscape();
      if (result && result.other !== this.syrOther) {
        this.syrOther = result.other;
        SounderApp.refresh(['deck']);
      }
    } finally {
      this.#syncing = false;
    }
  }

  _onFirstRender(context, options) {
    super._onFirstRender?.(context, options);
    this.#syncSyrinscape().then(() => SounderApp.refresh(['deck']));
  }

  /** Move progress bars without re-rendering the window. */
  #startTicker() {
    if (this.#ticker) return;
    let ticks = 0;
    this.#ticker = setInterval(() => {
      if (!this.rendered) return;
      if (++ticks % 30 === 0) this.#syncSyrinscape();
      for (const row of this.element.querySelectorAll('[data-progress]')) {
        const sound = fromUuidSync(row.dataset.progress)?.sound;
        if (!sound?.playing) continue;
        const duration = sound.duration;
        const pct = Number.isFinite(duration) && duration > 0 ? (sound.currentTime / duration) * 100 : 0;
        row.querySelector('.sounder-progress-fill')?.style.setProperty('width', `${Math.min(100, pct)}%`);
        const now = row.querySelector('.sounder-time-now');
        if (now) now.textContent = formatTime(sound.currentTime);
        const total = row.querySelector('.sounder-time-total');
        if (total) total.textContent = formatTime(duration);
      }
    }, 500);
  }

  /* -------------------------------------------- */
  /*  Actions                                     */
  /* -------------------------------------------- */

  static #uuid(target) {
    return target.closest('[data-uuid]')?.dataset.uuid;
  }

  static #scapeId(target) {
    return target.closest('[data-scape-id]')?.dataset.scapeId;
  }

  static async #onTab(_event, target) {
    const next = target.dataset.tab;
    if (next === this.tab) return;
    const body = this.element.querySelector('[data-application-part="body"]');
    // Keep the tab we are leaving, rows and scroll position, for coming back to it.
    if (body) {
      const kept = document.createDocumentFragment();
      kept.append(...body.childNodes);
      this.#tabBodies.set(this.tab, { key: this.#bodyKey(), nodes: kept, scroll: body.scrollTop, limit: this.limit });
    }
    this.tab = next;
    this.limit = PAGE;
    const cached = this.#tabBodies.get(next);
    this.#tabBodies.delete(next);
    if (body && cached?.key === this.#bodyKey()) {
      this.limit = cached.limit;
      body.replaceChildren(cached.nodes);
      body.scrollTop = cached.scroll;
      return this.render({ parts: ['nav'] });
    }
    this.#switchingTab = true;
    try {
      await this.render({ parts: ['nav', 'body'] });
    } finally {
      this.#switchingTab = false;
    }
  }

  static #onKind(_event, target) {
    this.kind = target.dataset.kind || null;
    // Only Syrinscape has moods: a source filter would only hide them all.
    if (this.kind === 'mood') this.sources.clear();
    this.tags.clear();
    this.limit = PAGE;
    this.render({ parts: ['nav', 'body'] });
  }

  /** Bring Playlist Plus soundscapes over, and add Sounder buttons next to journal playlist links. */
  static async #onImportPlaylistPlus() {
    const esc = foundry.utils.escapeHTML;
    const t = (k, data) => (data ? game.i18n.format(`SOUNDER.Import.${k}`, data) : game.i18n.localize(`SOUNDER.Import.${k}`));
    const plan = ppImport.planImport({ existingIds: new Set(getSoundscapes().map((s) => s.id)), tagText });
    const backups = game.journal.reduce((n, e) => n + e.pages.filter((p) => p.getFlag(MODULE_ID, ppImport.BACKUP_FLAG) !== undefined).length, 0);
    if (!plan.total && !backups) return ui.notifications.info(t('NothingFound'));
    const content = `<div class="sounder-import">
      <p class="hint">${esc(t('Hint'))}</p>
      <label class="checkbox"><input type="checkbox" name="scapes" ${plan.scapes.length ? 'checked' : 'disabled'}>
        ${esc(t('Scapes', { count: plan.scapes.length, total: plan.total }))}</label>
      ${plan.skipped ? `<p class="hint">${esc(t('Skipped', { count: plan.skipped }))}</p>` : ''}
      <label class="checkbox"><input type="checkbox" name="links" ${plan.pages.length ? 'checked' : 'disabled'}>
        ${esc(t('Links', { links: plan.links, pages: plan.pages.length }))}</label>
      <p class="hint">${esc(t('LinksHint'))}</p>
      ${backups ? `<p class="hint">${esc(t('CanUndo', { count: backups }))}</p>` : ''}
    </div>`;
    const buttons = [
      {
        action: 'import',
        label: t('Run'),
        icon: 'fa-solid fa-file-import',
        default: true,
        callback: (_e, button) => ({ scapes: button.form.elements.scapes.checked, links: button.form.elements.links.checked }),
      },
    ];
    if (backups) buttons.push({ action: 'undo', label: t('Undo'), icon: 'fa-solid fa-rotate-left' });
    const choice = await foundry.applications.api.DialogV2.wait({
      window: { title: 'SOUNDER.Import.Title', icon: 'fa-solid fa-file-import' },
      classes: ['sounder-dialog'],
      position: { width: 480 },
      content,
      buttons,
      rejectClose: false,
    });
    if (choice === 'undo') {
      const restored = await ppImport.undoJournalLinks(MODULE_ID);
      return ui.notifications.info(t('Undone', { count: restored }));
    }
    if (!choice || typeof choice !== 'object') return;
    const added = choice.scapes ? await service.addSoundscapes(plan.scapes) : 0;
    const pages = choice.links ? await ppImport.applyJournalLinks(plan.pages, MODULE_ID) : 0;
    ui.notifications.info(t('Done', { scapes: added, pages }));
  }

  static async #onCopyScapeLink(_event, target) {
    const scape = getSoundscape(target.closest('[data-scape-id]')?.dataset.scapeId);
    if (!scape) return;
    const text = soundscapeLink(scape);
    await game.clipboard.copyPlainText(text);
    ui.notifications.info(game.i18n.format('SOUNDER.Link.Copied', { link: text }));
  }

  static #onDirectorExpand() {
    // Flip what is shown now: a strong pick opens the card on its own, so "Show less" has to collapse it.
    this.directorOpen = !!this.element?.querySelector('.sounder-director')?.classList.contains('compact');
    this.render({ parts: ['director'] });
  }

  static #onOpenMini() {
    return SounderMini.toggle();
  }

  static #onMoreTags() {
    this.showAllTags = !this.showAllTags;
    this.render({ parts: ['nav'] });
  }

  static #onTag(_event, target) {
    const tag = target.dataset.tag;
    if (this.tags.has(tag)) this.tags.delete(tag);
    else this.tags.add(tag);
    this.limit = PAGE;
    this.render({ parts: ['nav', 'body'] });
  }

  static #onClearFilters() {
    this.kind = null;
    this.sources.clear();
    this.tags.clear();
    this.query = '';
    this.limit = PAGE;
    this.render({ parts: ['nav', 'body'] });
  }

  static #onMore() {
    this.limit += PAGE;
    this.render({ parts: ['body'] });
  }

  /** One button that does the right thing for the kind of sound. */
  static async #onPlay(_event, target) {
    const uuid = SounderApp.#uuid(target);
    const item = getItem(uuid);
    if (!item) return;
    if (item.kind === 'sfx' || item.kind === 'sting') return service.fireEffect(uuid);
    if (item.kind === 'ambience') return service.toggleLayer(uuid);
    if (item.kind === 'mood') return service.toggleMood(uuid);
    if (item.source === 'syrinscape') {
      return syr.getSyrinscapeLive().music?.sid === item.sid ? syr.stopMusicElement() : service.playMusic(uuid);
    }
    const track = trackFor(uuid);
    if (track?.playing) return track.parent.stopSound(track);
    return service.playMusic(uuid);
  }

  /** Preview one sound for the GM only (Syrinscape or a playlist file). */
  static async #previewItem(item, onEnd = null) {
    if (item.source === 'syrinscape') return syr.toggleSyrinscapePreview(item, { onEnd });
    if (item.source === 'mgs') return mgsNoPreview();
    return runner.togglePreview(item.uuid, item.path, { volume: item.volume || 0.8, loop: item.kind === 'ambience' });
  }

  static async #stopAllPreviews() {
    runner.stopPreviews();
    syr.stopSyrinscapePreview();
  }

  static async #onPreview(_event, target) {
    const item = getItem(SounderApp.#uuid(target));
    if (!item) return;
    if (item.source === 'syrinscape') {
      runner.stopPreviews();
      await syr.toggleSyrinscapePreview(item, { onEnd: () => this.render({ parts: ['body'] }) });
      return this.render({ parts: ['body'] });
    }
    if (item.source === 'mgs') return mgsNoPreview();
    syr.stopSyrinscapePreview();
    await runner.togglePreview(item.uuid, item.path, { volume: item.volume || 0.8, loop: item.kind === 'ambience' });
    this.render({ parts: ['body'] });
  }

  /** Let the GM fix a sound's tags by hand. The choice replaces the automatic tags everywhere. */
  static async #onEditTags(_event, target) {
    const item = getItem(SounderApp.#uuid(target));
    if (!item) return;
    const esc = foundry.utils.escapeHTML;
    const auto = new Set(item.autoTags ?? item.tags);
    const current = new Set(item.tags);
    const groups = Object.entries(TAG_GROUPS)
      .map(
        ([group, tags]) => `<fieldset class="sounder-tag-group"><legend>${esc(game.i18n.localize(`SOUNDER.TagGroup.${group}`))}</legend>
        ${tags
          .map(
            (tag) => `<label class="sounder-tag-check ${auto.has(tag) ? 'auto' : ''}" ${auto.has(tag) ? `data-tooltip="SOUNDER.Tags.AutoHint"` : ''}>
            <input type="checkbox" name="tag" value="${tag}" ${current.has(tag) ? 'checked' : ''}> ${esc(tagLabel(tag))}</label>`,
          )
          .join('')}</fieldset>`,
      )
      .join('');
    const content = `<div class="sounder-tag-editor">
      <p class="hint"><strong>${esc(item.name)}</strong> · ${esc(item.playlistName ?? '')}</p>
      <p class="hint">${esc(game.i18n.localize('SOUNDER.Tags.Hint'))}</p>${groups}</div>`;
    const result = await foundry.applications.api.DialogV2.wait({
      window: { title: 'SOUNDER.Tags.Title', icon: 'fa-solid fa-tags' },
      classes: ['sounder-dialog'],
      position: { width: 520 },
      content,
      buttons: [
        {
          action: 'save',
          label: 'SOUNDER.Tags.Save',
          icon: 'fa-solid fa-check',
          default: true,
          callback: (_event, button) => [...button.form.querySelectorAll('input[name="tag"]:checked')].map((i) => i.value),
        },
        ...(item.customTags
          ? [{ action: 'reset', label: 'SOUNDER.Tags.Reset', icon: 'fa-solid fa-rotate-left', callback: () => 'reset' }]
          : []),
      ],
      rejectClose: false,
    });
    if (!result) return;
    const overrides = foundry.utils.deepClone(getSetting(SETTINGS.tagOverrides) ?? {});
    if (result === 'reset') delete overrides[item.uuid];
    else if (result.length === auto.size && result.every((t) => auto.has(t))) delete overrides[item.uuid];
    else overrides[item.uuid] = result;
    await setSetting(SETTINGS.tagOverrides, overrides);
  }

  static #onAddToScape(_event, target) {
    const editor = SoundscapeEditor.current;
    if (!editor) return;
    editor.addSound(SounderApp.#uuid(target));
    editor.bringToFront();
  }

  static #onFavorite(_event, target) {
    return service.toggleFavorite(SounderApp.#uuid(target));
  }

  static #onPause(_event, target) {
    return music.togglePause(fromUuidSync(SounderApp.#uuid(target)));
  }

  static #onStopTrack(_event, target) {
    return music.stopTrack(fromUuidSync(SounderApp.#uuid(target)));
  }

  static #onNext(_event, target) {
    return music.skip(fromUuidSync(SounderApp.#uuid(target)), 1);
  }

  /** Loop the playing track (Foundry's own repeat flag), or let it move on again. */
  static async #onLoop(_event, target) {
    await music.toggleRepeat(fromUuidSync(SounderApp.#uuid(target)));
    SounderApp.refresh(['deck']);
    SounderMini.refresh();
  }

  static #onSeek(event, target) {
    const track = fromUuidSync(SounderApp.#uuid(target));
    const duration = track?.sound?.duration;
    if (!Number.isFinite(duration)) return;
    const rect = target.getBoundingClientRect();
    const ratio = Math.min(1, Math.max(0, (event.clientX - rect.left) / rect.width));
    return music.seek(track, ratio * duration);
  }

  static #onStopMusic() {
    return service.stopMusic();
  }

  static #onStopAmbience() {
    return service.stopSoundscape({ withMusic: false });
  }

  static #onStopEverything() {
    return service.stopEverything();
  }

  /** Stop tracks playing through Foundry playlists that Sounder does not treat as music. */
  static #onStopOther() {
    const musicSet = new Set(service.playingMusicTracks().map((t) => t.uuid));
    const others = music.getPlayingTracks().filter((t) => t.playing && !musicSet.has(t.uuid));
    return Promise.all(others.map((t) => t.parent.stopSound(t)));
  }

  static #onRemoveLayer(_event, target) {
    return service.removeLayer(target.dataset.layerId);
  }

  static async #onSaveLive() {
    const scene = game.scenes.active ?? canvas?.scene;
    const name = await foundry.applications.api.DialogV2.prompt({
      window: { title: game.i18n.localize('SOUNDER.SaveLive') },
      content: `<label>${game.i18n.localize('SOUNDER.Editor.Name')}<input type="text" name="name" value="${foundry.utils.escapeHTML(scene?.name ?? '')}" autofocus></label>
        ${scene ? `<label class="checkbox"><input type="checkbox" name="link" checked> ${game.i18n.format('SOUNDER.LinkTo', { scene: foundry.utils.escapeHTML(scene.name) })}</label>` : ''}`,
      ok: { callback: (_ev, button) => ({ name: button.form.elements.name.value, link: button.form.elements.link?.checked }) },
      rejectClose: false,
    });
    if (!name) return;
    const scape = await service.saveLiveMix(name.name);
    if (name.link && scene) await service.linkScene(scene, scape.id);
    const effects = scape.oneShots.length;
    ui.notifications.info(
      effects
        ? game.i18n.format('SOUNDER.SavedWithEffects', { name: scape.name, count: effects })
        : game.i18n.format('SOUNDER.Saved', { name: scape.name }),
    );
  }

  /** The suggestion's sounds (music first) as library items. */
  static #suggestionItems({ music: musicUuid, ambience } = {}) {
    return [musicUuid, ...(ambience ? ambience.split(',') : [])].filter(Boolean).map(getItem).filter(Boolean);
  }

  /** Is any sound of this suggestion being previewed? */
  static #previewingMix(items) {
    return items.some((i) => (i.source === 'syrinscape' ? syr.isPreviewingSyrinscape(i.sid) : runner.isPreviewing(i.uuid)));
  }

  /** Hear the suggestion's music and ambience together, only here, before playing it for the table. */
  static async #previewMix(items) {
    await SounderApp.#stopAllPreviews();
    const playable = items.filter((i) => i.source !== 'mgs');
    if (!playable.length) return items.length ? mgsNoPreview() : null;
    // Syrinscape previews one element at a time: the first one joins the local files.
    const syrItem = playable.find((i) => i.source === 'syrinscape');
    const redraw = () => SounderApp.refresh(['director']);
    await Promise.all([
      ...playable
        .filter((i) => i.source !== 'syrinscape')
        .map((i) => runner.togglePreview(i.uuid, i.path, { volume: i.volume || 0.8, loop: i.kind === 'ambience' })),
      syrItem ? syr.toggleSyrinscapePreview(syrItem, { onEnd: redraw }) : null,
    ]);
  }

  static async #onPreviewSuggestion(_event, target) {
    const items = SounderApp.#suggestionItems(target.dataset);
    if (SounderApp.#previewingMix(items)) await SounderApp.#stopAllPreviews();
    else await SounderApp.#previewMix(items);
    SounderApp.refresh(['director']);
  }

  /** Step to the next suggestion; a preview going on moves to the new one. */
  static async #onNextSuggestion(_event, target) {
    const current = target.closest('.sounder-suggest')?.querySelector('[data-action="previewSuggestion"]');
    const wasPreviewing = !!current && SounderApp.#previewingMix(SounderApp.#suggestionItems(current.dataset));
    cycleSuggestion();
    if (wasPreviewing) {
      const pick = currentSuggestion({ cycled: true });
      await SounderApp.#previewMix([pick.music, ...pick.ambience].filter(Boolean).map((r) => r.item));
    }
    SounderApp.refresh(['director']);
    SounderMini.refresh();
  }

  static async #onApplySuggestion(_event, target) {
    const { music: musicUuid, ambience, keepAmbience } = target.dataset;
    // The table hears it now: the private preview stops.
    if (SounderApp.#previewingMix(SounderApp.#suggestionItems(target.dataset))) await SounderApp.#stopAllPreviews();
    suggestionTaken({ music: !!musicUuid });
    return service.applySuggestion({ musicUuid: musicUuid || null, ambienceUuids: ambience ? ambience.split(',') : [], keepAmbience: keepAmbience === 'true' });
  }

  /** Rule out sounds the director suggests or plays; its suggestion's music comes ticked. */
  static #onNeverSuggest(_event, target) {
    let suggested = SounderApp.#suggestionItems(target?.dataset);
    // From the window's menu: the suggestion showing now.
    if (!suggested.length && getSetting(SETTINGS.directorMode) !== DIRECTOR_MODES.off) {
      const pick = currentSuggestion({ cycled: true });
      suggested = [pick.music, ...pick.ambience].filter(Boolean).map((r) => r.item);
    }
    const playing = service.playingMusicUuids().map(getItem).filter(Boolean);
    return openNeverSuggest([...suggested.map((item, i) => ({ item, checked: i === 0 })), ...playing.map((item) => ({ item }))]);
  }

  static #onAltMusic(_event, target) {
    const uuid = SounderApp.#uuid(target);
    suggestionTaken();
    return service.playMusic(uuid, { why: service.directorWhy('suggestion', uuid) });
  }

  static async #onDirectorMode(_event, target) {
    await setSetting(SETTINGS.directorMode, target.dataset.mode);
    this.render({ parts: ['director'] });
  }

  static #onNewScape() {
    new SoundscapeEditor().render({ force: true });
  }

  static #onEditScape(_event, target) {
    new SoundscapeEditor({ soundscapeId: SounderApp.#scapeId(target) }).render({ force: true });
  }

  static #onToggleScape(_event, target) {
    return service.toggleSoundscape(SounderApp.#scapeId(target));
  }

  static #onDuplicateScape(_event, target) {
    return service.duplicateSoundscape(SounderApp.#scapeId(target));
  }

  static async #onDeleteScape(_event, target) {
    const id = SounderApp.#scapeId(target);
    const scape = getSoundscape(id);
    if (!scape) return;
    const ok = await foundry.applications.api.DialogV2.confirm({
      window: { title: game.i18n.localize('SOUNDER.Delete') },
      content: `<p>${game.i18n.format('SOUNDER.DeleteConfirm', { name: foundry.utils.escapeHTML(scape.name) })}</p>`,
    });
    if (ok) await service.deleteSoundscape(id);
  }

  static async #onLinkScene(_event, target) {
    const scene = canvas?.scene ?? game.scenes.viewed;
    if (!scene) return ui.notifications.warn('SOUNDER.NoScene', { localize: true });
    await service.linkScene(scene, SounderApp.#scapeId(target));
  }

  static async #onCombatMusic() {
    const current = getSetting(SETTINGS.combatPlaylist);
    // Sounder's own classification: a playlist counts as music when most of its sounds are music.
    const kinds = new Map();
    for (const item of getLibrary()) {
      if (!item.playlistId) continue;
      const k = kinds.get(item.playlistId) ?? { music: 0, all: 0 };
      k.all += 1;
      if (item.kind === 'music') k.music += 1;
      kinds.set(item.playlistId, k);
    }
    const playlists = game.playlists.contents.map((p) => {
      const k = kinds.get(p.id) ?? { music: 0, all: 0 };
      // Track tags inherit folder names ("The Battle for ..."), so only the playlist's own name decides.
      const nameTags = tagText(p.name);
      return {
        id: p.id,
        name: p.name,
        folder: p.folder?.name ?? '',
        size: p.sounds.size,
        music: k.music > k.all / 2,
        combat: nameTags.has('combat') || nameTags.has('boss'),
      };
    });
    const choices = combatPlaylistChoices(playlists, current);
    const esc = foundry.utils.escapeHTML;
    const picks = this.#combatPicks();
    const next = this.#nextCombatPick();
    const scape = getSoundscape(getSetting(SETTINGS.combatSoundscape));
    const pickRows = picks.length
      ? picks
          .map(
            (pick, i) => `<li class="${pick === next ? 'next' : ''}"><span class="sounder-pick-rank" ${pick === next ? `data-tooltip="${esc(game.i18n.localize('SOUNDER.CombatMusic.NextUp'))}"` : ''}>${pick === next ? '<i class="fa-solid fa-play"></i>' : i + 1}</span>
            <span class="sounder-pick-name">${esc(pick.item.name)} <small>${esc(pick.item.playlistName ?? '')}</small></span>
            <button type="button" class="sounder-pick-preview" data-preview="${esc(pick.item.uuid)}" data-tooltip="SOUNDER.Editor.Preview"><i class="fa-solid fa-headphones"></i></button></li>`,
          )
          .join('')
      : `<li class="empty">${esc(game.i18n.localize('SOUNDER.CombatMusic.NothingHint'))}</li>`;
    const directorNote = scape
      ? `<p class="sounder-pick-note">${esc(game.i18n.format('SOUNDER.CombatMusic.ScapeOverridesDirector', { scape: scape.name }))}</p>`
      : '';
    const rows = [
      `<label class="sounder-pick-row director"><input type="radio" name="playlist" value="" ${current ? '' : 'checked'}>
        <span><i class="fa-solid fa-wand-magic-sparkles"></i> ${esc(game.i18n.localize('SOUNDER.CombatMusic.Director'))}
        <small>${esc(game.i18n.localize('SOUNDER.CombatMusic.DirectorHint'))}</small></span></label>
        <div class="sounder-pick-director">${directorNote}<ol>${pickRows}</ol></div>`,
      ...choices.map(
        (c) => `<label class="sounder-pick-row" data-name="${esc(`${c.name} ${c.folder}`.toLowerCase())}"><input type="radio" name="playlist" value="${c.id}" ${c.selected ? 'checked' : ''}>
        <span><i class="fa-solid ${c.combat ? 'fa-khanda' : 'fa-music'}"></i> ${esc(c.name)} <small>${c.folder ? `${esc(c.folder)} · ` : ''}${c.size} ${esc(game.i18n.localize('SOUNDER.Tracks'))}</small></span></label>`,
      ),
    ];
    const content = `<div class="sounder-picker">
      <p class="hint">${esc(game.i18n.localize('SOUNDER.CombatMusic.Hint'))}</p>
      <input type="search" placeholder="${esc(game.i18n.localize('SOUNDER.Search'))}" data-pick-search>
      <div class="sounder-pick-list">${rows.join('')}</div></div>`;
    const picked = await foundry.applications.api.DialogV2.prompt({
      window: { title: 'SOUNDER.CombatMusic.Title', icon: 'fa-solid fa-khanda' },
      classes: ['sounder-dialog'],
      position: { width: 460 },
      content,
      render: (_event, dialog) => {
        const root = dialog.element;
        root.addEventListener('click', async (ev) => {
          const btn = ev.target.closest('[data-preview]');
          if (!btn) return;
          ev.preventDefault();
          const item = getItem(btn.dataset.preview);
          if (!item) return;
          const on = !btn.classList.contains('on');
          root.querySelectorAll('[data-preview].on').forEach((b) => b.classList.remove('on'));
          await SounderApp.#stopAllPreviews();
          if (on) {
            btn.classList.add('on');
            await SounderApp.#previewItem(item, () => btn.classList.remove('on'));
          }
        });
        root.querySelector('[data-pick-search]')?.addEventListener('input', (ev) => {
          const q = ev.currentTarget.value.trim().toLowerCase();
          for (const row of root.querySelectorAll('.sounder-pick-row[data-name]')) row.hidden = !!q && !row.dataset.name.includes(q);
        });
      },
      ok: {
        label: 'SOUNDER.CombatMusic.Use',
        icon: 'fa-solid fa-check',
        callback: (_event, button) => button.form.elements.playlist.value ?? '',
      },
      rejectClose: false,
    });
    await SounderApp.#stopAllPreviews();
    if (picked === null || picked === undefined || picked === current) return;
    await service.setCombatPlaylist(picked);
  }

  static #onCombatScape(_event, target) {
    return service.setCombatSoundscape(SounderApp.#scapeId(target));
  }

  static #onFireShot(_event, target) {
    return triggerSpotEffect(SounderApp.#scapeId(target) ?? getActiveState().id, target.dataset.shotId);
  }

  static #onSaveMix() {
    return service.saveMixAsDefault();
  }

  static #onSyrStop(_event, target) {
    return syr.stopLive(target.dataset.sid);
  }

  static #onSyrStopAll() {
    return syr.stopAllSyrinscape();
  }

  static #onSyrMixer() {
    this.syrMixer = !this.syrMixer;
    this.render({ parts: ['deck'] });
  }

  static async #onSyrRefresh() {
    await syr.loadCatalog({ force: true });
    this.render();
  }
}
