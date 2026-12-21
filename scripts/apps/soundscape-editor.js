import { MODULE_ID } from '../constants.js';
import { creatureVolume } from '../effect-level.js';
import { indexedToArray, nameFromSrc, normalizeLayer, normalizeOneShot, normalizeSoundscape, parseSrcList } from '../model.js';
import { runner } from '../runner.js';
import { saveSoundscape, spotEffectsFor } from '../service.js';
import { getItem } from '../library.js';
import * as syr from '../syrinscape.js';
import { isSyrinscapeUuid } from '../syrinscape-catalog.js';
import { isMgsUuid, mgsNoPreview } from '../mgs.js';
import { isDscrybSrc, playDscryb } from '../dscryb.js';
import { getSoundscape } from '../settings.js';
import { paintRanges } from './ui.js';

const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;

/** The library shows "+" buttons only while an editor is open: redraw it when that changes. */
const refreshLibrary = () => setTimeout(() => foundry.applications.instances.get('sounder-app')?.render({ parts: ['body'] }), 0);

const ICONS = [
  'fa-solid fa-tree',
  'fa-solid fa-mountain',
  'fa-solid fa-water',
  'fa-solid fa-city',
  'fa-solid fa-beer-mug-empty',
  'fa-solid fa-dungeon',
  'fa-solid fa-fire',
  'fa-solid fa-cloud-rain',
  'fa-solid fa-snowflake',
  'fa-solid fa-ship',
  'fa-solid fa-skull',
  'fa-solid fa-khanda',
  'fa-solid fa-moon',
  'fa-solid fa-church',
  'fa-solid fa-hat-wizard',
];

/** What a dragged library sound carries (Foundry's own playlist sidebar drags work too). */
export const SOUND_DRAG_TYPE = 'SounderSound';

/** Create or edit one soundscape: music, looping layers and spot effects. */
export class SoundscapeEditor extends HandlebarsApplicationMixin(ApplicationV2) {
  /** The editor the GM used last, which the library's "+" buttons add to. */
  static #current = null;

  static get current() {
    // Set on its first render and cleared when it closes, so it already counts while still opening.
    return this.#current;
  }

  /** The name of the soundscape being edited, for the library's "+" tooltips. */
  get draftName() {
    return this.#draft.name;
  }

  constructor({ soundscapeId = null, ...options } = {}) {
    super(options);
    const existing = getSoundscape(soundscapeId);
    this.#draft = normalizeSoundscape(existing ?? { name: game.i18n.localize('SOUNDER.NewSoundscape') });
    this.#isNew = !existing;
  }

  #draft;
  #isNew;

  static DEFAULT_OPTIONS = {
    classes: ['sounder', 'sounder-editor'],
    tag: 'form',
    window: { title: 'SOUNDER.EditorTitle', icon: 'fa-solid fa-sliders', resizable: true },
    position: { width: 620, height: 760 },
    form: { handler: SoundscapeEditor.#onSubmit, submitOnChange: false, closeOnSubmit: true },
    actions: {
      addLayer: SoundscapeEditor.#onAddLayer,
      addShot: SoundscapeEditor.#onAddShot,
      suggestShots: SoundscapeEditor.#onSuggestShots,
      remove: SoundscapeEditor.#onRemove,
      browse: SoundscapeEditor.#onBrowse,
      preview: SoundscapeEditor.#onPreview,
      importPlaylist: SoundscapeEditor.#onImportPlaylist,
      pickIcon: SoundscapeEditor.#onPickIcon,
    },
  };

  static PARTS = {
    // Foundry renders each part as one element: the scrolling body, then the save bar.
    form: { template: `modules/${MODULE_ID}/templates/soundscape-editor.hbs`, scrollable: [''] },
    footer: { template: `modules/${MODULE_ID}/templates/soundscape-editor-footer.hbs` },
  };

  get title() {
    return `${game.i18n.localize('SOUNDER.EditorTitle')}: ${this.#draft.name}`;
  }

  async _prepareContext(options) {
    const context = await super._prepareContext(options);
    const playlists = game.playlists.contents
      .map((p) => ({ id: p.id, name: p.name, count: p.sounds.size }))
      .sort((a, b) => a.name.localeCompare(b.name));
    return Object.assign(context, {
      scape: this.#draft,
      layers: this.#draft.layers.map((l, index) => ({ ...l, index, previewing: runner.isPreviewing(`layer-${l.id}`) })),
      shots: this.#draft.oneShots.map((o, index) => ({
        ...o,
        index,
        srcText: o.srcs.join('\n'),
        // Syrinscape one-shots are stored by id; show their names too.
        syrNames: (() => {
          const counts = new Map();
          for (const src of o.srcs.filter(isSyrinscapeUuid)) {
            const name = getItem(src)?.name ?? src;
            counts.set(name, (counts.get(name) ?? 0) + 1);
          }
          return [...counts].map(([name, n]) => (n > 1 ? `${name} ×${n}` : name)).join(', ');
        })(),
        previewing: runner.isPreviewing(`shot-${o.id}`),
      })),
      playlists,
      trackName: this.#draft.music.trackUuid ? (fromUuidSync(this.#draft.music.trackUuid)?.name ?? null) : null,
      icons: ICONS.map((icon) => ({ icon, label: game.i18n.format('SOUNDER.Editor.IconName', { icon: icon.split(' fa-')[1].replaceAll('-', ' ') }), selected: icon === this.#draft.icon })),
      isNew: this.#isNew,
    });
  }

  _onRender(context, options) {
    super._onRender(context, options);
    paintRanges(this.element);
    const first = SoundscapeEditor.#current !== this;
    SoundscapeEditor.#current = this;
    if (first) refreshLibrary();
    this.#bindDrops();
  }

  bringToFront() {
    super.bringToFront();
    if (SoundscapeEditor.#current !== this) {
      SoundscapeEditor.#current = this;
      refreshLibrary();
    }
  }

  /** Library sounds dropped on the editor: onto an effect or layer, or onto a section to add one. */
  #bindDrops() {
    const el = this.element;
    if (el.dataset.sounderDrops) return;
    el.dataset.sounderDrops = '1';
    const zone = (event) => event.target.closest?.('[data-drop]');
    el.addEventListener('dragover', (event) => {
      const target = zone(event);
      if (!target) return;
      event.preventDefault();
      event.dataTransfer.dropEffect = 'copy';
      for (const z of el.querySelectorAll('.sounder-drop-over')) if (z !== target) z.classList.remove('sounder-drop-over');
      target.classList.add('sounder-drop-over');
    });
    el.addEventListener('dragleave', (event) => {
      const target = zone(event);
      if (target && !target.contains(event.relatedTarget)) target.classList.remove('sounder-drop-over');
    });
    el.addEventListener('drop', (event) => {
      const target = zone(event);
      for (const z of el.querySelectorAll('.sounder-drop-over')) z.classList.remove('sounder-drop-over');
      if (!target) return;
      let data;
      try {
        data = JSON.parse(event.dataTransfer.getData('text/plain'));
      } catch {
        return;
      }
      if (![SOUND_DRAG_TYPE, 'PlaylistSound'].includes(data?.type) || !data.uuid) return;
      event.preventDefault();
      event.stopPropagation();
      const { drop, index } = target.dataset;
      this.addSound(data.uuid, { into: drop, index: index === undefined ? null : Number(index) });
    });
  }

  /**
   * Put a library sound into this soundscape.
   * @param {string} uuid a playlist sound or a Syrinscape element
   * @param {{into?: string|null, index?: number|null}} [where] into: 'shot' / 'layer' (an existing
   *   one at index), 'shots' / 'layers' / 'music' (a section); left out, the sound's kind decides
   */
  addSound(uuid, { into = null, index = null } = {}) {
    const item = getItem(uuid);
    const doc = item ? null : fromUuidSync(uuid);
    const name = item?.name ?? doc?.name ?? null;
    const path = item?.path ?? doc?.path ?? null;
    const kind = item?.kind ?? null;
    // Syrinscape and MGS effects have no file: they can only be spot effects, kept by their id.
    const syrinscape = isSyrinscapeUuid(uuid) || isMgsUuid(uuid);
    // A spot effect plays a file or a Syrinscape one-shot; a layer and the music need a file.
    const src = syrinscape ? uuid : path;
    if (!src) return false;
    const target = into ?? (kind === 'ambience' ? 'layers' : kind === 'music' ? 'music' : 'shots');
    const fail = (key) => {
      ui.notifications.warn(game.i18n.format(key, { name: name ?? src }));
      return false;
    };
    this.#syncDraft();
    if (target === 'shot' && this.#draft.oneShots[index]) {
      const shot = this.#draft.oneShots[index];
      shot.srcs = parseSrcList([...shot.srcs, src]);
    } else if (target === 'shots' || target === 'shot') {
      this.#draft.oneShots.push(normalizeOneShot({ name, srcs: [src] }));
    } else if (syrinscape) {
      return fail('SOUNDER.Editor.DropSyrinscapeEffectOnly');
    } else if (target === 'layer' && this.#draft.layers[index]) {
      const layer = this.#draft.layers[index];
      const unnamed = !layer.name || layer.name === 'Layer' || layer.name === nameFromSrc(layer.src);
      layer.src = path;
      if (unnamed) layer.name = name ?? nameFromSrc(path);
    } else if (target === 'layers' || target === 'layer') {
      this.#draft.layers.push(normalizeLayer({ name, src: path }));
    } else if (target === 'music') {
      if (!item && doc?.documentName !== 'PlaylistSound') return false;
      this.#draft.music = { playlistId: null, trackUuid: uuid };
    } else return false;
    ui.notifications.info(game.i18n.format('SOUNDER.Editor.Added', { name: name ?? src, scape: this.#draft.name }));
    this.render();
    return true;
  }

  _onChangeForm(formConfig, event) {
    super._onChangeForm?.(formConfig, event);
    this.#syncDraft();
  }

  _onClose(options) {
    super._onClose(options);
    runner.stopPreviews();
    syr.stopSyrinscapePreview();
    if (SoundscapeEditor.#current === this) {
      SoundscapeEditor.#current = null;
      refreshLibrary();
    }
  }

  /** Read the form back into the draft so add/remove re-renders keep typed values. */
  #syncDraft() {
    const data = foundry.utils.expandObject(new foundry.applications.ux.FormDataExtended(this.element).object);
    const layers = indexedToArray(data.layers).map((l) => normalizeLayer(l));
    const oneShots = indexedToArray(data.oneShots).map((o) => normalizeOneShot(o));
    this.#draft = normalizeSoundscape({
      ...this.#draft,
      name: data.name,
      fade: data.fade,
      icon: this.#draft.icon,
      // A single saved track stays until a whole playlist is chosen instead.
      music: {
        playlistId: data.music?.playlistId || null,
        trackUuid: data.music?.playlistId ? null : this.#draft.music.trackUuid,
      },
      layers,
      oneShots,
    });
  }

  static async #onSubmit() {
    this.#syncDraft();
    runner.stopPreviews();
    await saveSoundscape(this.#draft);
    ui.notifications.info(game.i18n.format('SOUNDER.Saved', { name: this.#draft.name }));
  }

  static #onAddLayer() {
    this.#syncDraft();
    this.#draft.layers.push(normalizeLayer({}));
    this.render();
  }

  static #onAddShot() {
    this.#syncDraft();
    this.#draft.oneShots.push(normalizeOneShot({}));
    this.render();
  }

  /** Add spot effects that fit what this soundscape is (its name, layers and Syrinscape sounds). */
  static #onSuggestShots() {
    this.#syncDraft();
    const added = spotEffectsFor(this.#draft);
    if (!added.length) {
      ui.notifications.info(game.i18n.localize('SOUNDER.Editor.NoSuggestions'));
      return;
    }
    this.#draft.oneShots.push(...added);
    ui.notifications.info(game.i18n.format('SOUNDER.Editor.Suggested', { count: added.length }));
    this.render();
  }

  static #onRemove(_event, target) {
    this.#syncDraft();
    const { kind, index } = target.dataset;
    const list = kind === 'layer' ? this.#draft.layers : this.#draft.oneShots;
    const [removed] = list.splice(Number(index), 1);
    if (removed) runner.togglePreview(`${kind === 'layer' ? 'layer' : 'shot'}-${removed.id}`, null);
    this.render();
  }

  static #onBrowse(_event, target) {
    this.#syncDraft();
    const { kind, index } = target.dataset;
    const item = (kind === 'layer' ? this.#draft.layers : this.#draft.oneShots)[Number(index)];
    if (!item) return;
    const current = kind === 'layer' ? item.src : item.srcs.at(-1);
    const FP = foundry.applications.apps.FilePicker.implementation;
    new FP({
      type: 'audio',
      current: current || '',
      callback: (path) => {
        if (kind === 'layer') {
          const unnamed = !item.name || item.name === 'Layer' || item.name === nameFromSrc(item.src);
          item.src = path;
          if (unnamed) item.name = nameFromSrc(path);
        } else {
          const fresh = !item.srcs.length;
          item.srcs = parseSrcList([...item.srcs, path]);
          if (fresh) item.name = nameFromSrc(path);
        }
        this.render();
      },
    }).render(true);
  }

  static async #onPreview(_event, target) {
    this.#syncDraft();
    const { kind, index } = target.dataset;
    if (kind === 'layer') {
      const layer = this.#draft.layers[Number(index)];
      if (layer) await runner.togglePreview(`layer-${layer.id}`, layer.src, { volume: layer.volume, loop: true });
    } else {
      const shot = this.#draft.oneShots[Number(index)];
      const { expandSources } = await import('../spot-effects.js');
      const srcs = shot ? await expandSources(shot.srcs) : [];
      const src = srcs[Math.floor(Math.random() * srcs.length)];
      if (shot && src && isMgsUuid(src)) {
        mgsNoPreview();
      } else if (shot && src && isDscrybSrc(src)) {
        await playDscryb(src, { volume: shot.volume, broadcast: false });
      } else if (shot && src && isSyrinscapeUuid(src)) {
        const item = getItem(src);
        if (item) await syr.toggleSyrinscapePreview(item, { onEnd: () => this.render() });
      } else if (shot && src) {
        await runner.togglePreview(`shot-${shot.id}`, src, { volume: shot.creature ? await creatureVolume(src, { at: shot.volume }) : shot.volume });
      }
    }
    this.render();
  }

  /**
   * Add every sound of a playlist as a layer (ambience packs ship as playlists).
   * They come in switched off, because a pack's tracks are usually alternatives, not stems.
   */
  static #onImportPlaylist() {
    this.#syncDraft();
    const id = this.element.querySelector('[name="importPlaylistId"]')?.value;
    const playlist = game.playlists.get(id);
    if (!playlist) return;
    const known = new Set(this.#draft.layers.map((l) => l.src));
    for (const sound of playlist.sounds) {
      if (!sound.path || known.has(sound.path)) continue;
      this.#draft.layers.push(normalizeLayer({ name: sound.name, src: sound.path, volume: sound.volume, enabled: false }));
    }
    this.render();
  }

  static #onPickIcon(_event, target) {
    this.#syncDraft();
    this.#draft.icon = target.dataset.icon;
    this.render();
  }
}
