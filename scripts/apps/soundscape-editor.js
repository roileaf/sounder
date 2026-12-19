import { MODULE_ID } from '../constants.js';
import { indexedToArray, nameFromSrc, normalizeLayer, normalizeOneShot, normalizeSoundscape, parseSrcList } from '../model.js';
import { runner } from '../runner.js';
import { saveSoundscape, spotEffectsFor } from '../service.js';
import { getItem } from '../library.js';
import * as syr from '../syrinscape.js';
import { isSyrinscapeUuid } from '../syrinscape-catalog.js';
import { getSoundscape } from '../settings.js';
import { paintRanges } from './ui.js';

const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;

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

/** Create or edit one soundscape: music, looping layers and spot effects. */
export class SoundscapeEditor extends HandlebarsApplicationMixin(ApplicationV2) {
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
      icons: ICONS.map((icon) => ({ icon, selected: icon === this.#draft.icon })),
      isNew: this.#isNew,
    });
  }

  _onRender(context, options) {
    super._onRender(context, options);
    paintRanges(this.element);
  }

  _onChangeForm(formConfig, event) {
    super._onChangeForm?.(formConfig, event);
    this.#syncDraft();
  }

  _onClose(options) {
    super._onClose(options);
    runner.stopPreviews();
    syr.stopSyrinscapePreview();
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
      if (shot && src && isSyrinscapeUuid(src)) {
        const item = getItem(src);
        if (item) await syr.toggleSyrinscapePreview(item, { onEnd: () => this.render() });
      } else if (shot && src) {
        await runner.togglePreview(`shot-${shot.id}`, src, { volume: shot.volume });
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
