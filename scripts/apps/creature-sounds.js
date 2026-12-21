import { MODULE_ID } from '../constants.js';
import { creatureVolume } from '../effect-level.js';
import { mgsNoPreview } from '../mgs.js';
import { directorPool, getItem } from '../library.js';
import { runner } from '../runner.js';
import * as service from '../service.js';
import { SETTINGS, getSetting, setSetting } from '../settings.js';
import { CREATURE_KIN, creatureStem, creatureWords, isEmptyLink, suggestCreatureEffects } from '../spot-suggest.js';
import * as syr from '../syrinscape.js';
import { isSyrinscapeUuid } from '../syrinscape-catalog.js';

const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;

const parseList = (text) => [
  ...new Set(
    String(text ?? '')
      .split(',')
      .map((w) => w.trim().toLowerCase())
      .filter(Boolean),
  ),
];
const sameList = (a = [], b = []) => a.length === b.length && a.every((w, i) => w === b[i]);

/**
 * Which sounds the creatures on a scene get, and the words that link them. Sounder reads each
 * creature's name and its type or traits in whatever system the world runs; each word here maps to
 * the names its sounds go by in the GM's files and in Syrinscape (which names things the D&D way).
 */
export class CreatureSounds extends HandlebarsApplicationMixin(ApplicationV2) {
  static DEFAULT_OPTIONS = {
    id: 'sounder-creature-sounds',
    classes: ['sounder', 'sounder-creatures'],
    window: { title: 'SOUNDER.Creatures.Title', icon: 'fa-solid fa-paw', resizable: true },
    position: { width: 620, height: 680 },
    actions: {
      addRow: CreatureSounds.#onAddRow,
      addWord: CreatureSounds.#onAddWord,
      removeRow: CreatureSounds.#onRemoveRow,
      resetRow: CreatureSounds.#onResetRow,
      save: CreatureSounds.#onSave,
      preview: CreatureSounds.#onPreview,
    },
  };

  static PARTS = {
    scene: { template: `modules/${MODULE_ID}/templates/creatures-scene.hbs`, scrollable: [''] },
    words: { template: `modules/${MODULE_ID}/templates/creatures-words.hbs`, scrollable: ['.sounder-kin-rows'] },
  };

  /** word → {list: string[], builtin: string[]|null, hidden: boolean}; edits stay here until Save. */
  #rows = null;
  #query = '';
  #dirty = false;
  /** A row just added, to focus. */
  #focus = null;

  #load() {
    const own = getSetting(SETTINGS.creatureKin) ?? {};
    const rows = new Map();
    for (const [word, list] of Object.entries(CREATURE_KIN)) rows.set(word, { list: [...list], builtin: [...list], hidden: false });
    for (const [word, list] of Object.entries(own)) {
      const key = word.trim().toLowerCase();
      const words = parseList(Array.isArray(list) ? list.join(',') : list);
      if (isEmptyLink(key, words)) continue;
      const row = rows.get(key) ?? { list: [], builtin: null, hidden: false };
      if (words.length) Object.assign(row, { list: words, hidden: false });
      else row.hidden = true;
      rows.set(key, row);
    }
    this.#rows = rows;
    this.#dirty = false;
  }

  /** The table as it stands, unsaved edits included. */
  #kin() {
    const out = {};
    for (const [word, row] of this.#rows) if (!row.hidden && row.list.length) out[word] = row.list;
    return out;
  }

  async _prepareContext(_options) {
    if (!this.#rows) this.#load();
    return { dirty: this.#dirty };
  }

  async _preparePartContext(partId, context) {
    context = await super._preparePartContext(partId, context);
    if (partId === 'scene') Object.assign(context, this.#sceneContext());
    if (partId === 'words') Object.assign(context, this.#wordsContext());
    return context;
  }

  #sceneContext() {
    const scene = game.scenes.active ?? canvas?.scene ?? null;
    const kin = this.#kin();
    const pool = directorPool();
    const hidden = (scene?.tokens ?? []).filter((t) => t.hidden && t.actor && !t.actor.hasPlayerOwner).length;
    const creatures = service.sceneCreatures(scene).map((creature) => {
      const words = creatureWords([creature], kin);
      const sounds = suggestCreatureEffects(pool, words, { limit: 6 }).map((s) => {
        const first = s.srcs[0];
        const syrinscape = isSyrinscapeUuid(first);
        const byId = syrinscape || s.source === 'mgs';
        return {
          name: s.name,
          count: s.srcs.length,
          syrinscape,
          uuid: byId ? first : null,
          path: byId ? null : first,
        };
      });
      // Its own words that no row links yet: one click starts a row for each.
      const linked = new Set(Object.keys(kin));
      const own = [...new Set([...creature.traits, ...String(creature.name).toLowerCase().split(/[^a-z]+/)])]
        .map((w) => w.trim().toLowerCase())
        .filter((w) => w.length >= 3);
      return {
        name: creature.name,
        traits: creature.traits,
        words: [...words.keys()].slice(0, 14),
        unlinked: own.filter((w) => !linked.has(w) && !linked.has(creatureStem(w))).slice(0, 8),
        sounds,
      };
    });
    return {
      sceneName: scene?.name ?? game.i18n.localize('SOUNDER.Director.NoScene'),
      creatures,
      hidden,
      enabled: getSetting(SETTINGS.creatureEffects),
      system: game.system.title,
    };
  }

  #wordsContext() {
    const q = this.#query.trim().toLowerCase();
    const rows = [];
    for (const [word, row] of this.#rows) {
      if (q && !word.includes(q) && !row.list.some((w) => w.includes(q))) continue;
      const changed = row.builtin && !row.hidden && !sameList(row.list, row.builtin);
      rows.push({
        word,
        list: row.list.join(', '),
        builtin: !!row.builtin,
        changed,
        hidden: row.hidden,
        mine: !row.builtin,
        focus: word === this.#focus,
      });
    }
    rows.sort((a, b) => Number(a.hidden) - Number(b.hidden) || Number(b.mine) - Number(a.mine) || a.word.localeCompare(b.word));
    return { rows, query: this.#query, dirty: this.#dirty, count: rows.length };
  }

  _onRender(context, options) {
    super._onRender(context, options);
    const el = this.element;
    if (!el.dataset.bound) {
      el.dataset.bound = '1';
      el.addEventListener('change', (event) => {
        const input = event.target.closest('[data-kin-word]');
        if (!input) return;
        const row = this.#rows.get(input.dataset.kinWord);
        if (!row) return;
        row.list = parseList(input.value);
        row.hidden = false;
        this.#dirty = true;
        this.render({ parts: ['scene'] });
        this.#markDirty();
      });
      el.addEventListener('input', (event) => {
        if (!event.target.matches('[name=kinSearch]')) return;
        this.#query = event.target.value;
        clearTimeout(this._searchTimer);
        this._searchTimer = setTimeout(() => this.render({ parts: ['words'] }), 200);
      });
      el.addEventListener('keydown', (event) => {
        if (event.key === 'Enter' && event.target.matches('[name=newWord], [name=newList]')) {
          event.preventDefault();
          CreatureSounds.#onAddRow.call(this);
        }
      });
    }
    if (this.#focus) {
      const input = el.querySelector(`[data-kin-word="${CSS.escape(this.#focus)}"]`);
      input?.focus();
      input?.scrollIntoView({ block: 'nearest' });
      this.#focus = null;
    }
    const search = el.querySelector('[name=kinSearch]');
    if (search && options.parts?.includes?.('words') && document.activeElement !== search && this.#query) {
      search.focus();
      search.setSelectionRange(search.value.length, search.value.length);
    }
  }

  #markDirty() {
    this.element.querySelector('.sounder-kin-save')?.classList.toggle('dirty', this.#dirty);
  }

  #addRow(word, list = []) {
    const key = String(word ?? '')
      .trim()
      .toLowerCase();
    if (!key) return;
    const row = this.#rows.get(key);
    if (row) {
      row.hidden = false;
      if (list.length) row.list = [...new Set([...row.list, ...list])];
    } else this.#rows.set(key, { list, builtin: null, hidden: false });
    this.#query = '';
    this.#focus = key;
    this.#dirty = true;
    this.render({ parts: ['scene', 'words'] });
  }

  static #onAddRow() {
    const word = this.element.querySelector('[name=newWord]')?.value;
    const list = parseList(this.element.querySelector('[name=newList]')?.value);
    this.#addRow(word, list);
  }

  /** A creature's own word that nothing links yet: start a row for it. */
  static #onAddWord(_event, target) {
    this.#addRow(target.dataset.word, [creatureStem(target.dataset.word)]);
  }

  static #onRemoveRow(_event, target) {
    const word = target.closest('[data-word]').dataset.word;
    const row = this.#rows.get(word);
    if (!row) return;
    // A built-in row is hidden (and can come back); the GM's own is gone.
    if (row.builtin) row.hidden = !row.hidden;
    else this.#rows.delete(word);
    this.#dirty = true;
    this.render({ parts: ['scene', 'words'] });
  }

  static #onResetRow(_event, target) {
    const row = this.#rows.get(target.closest('[data-word]').dataset.word);
    if (!row?.builtin) return;
    Object.assign(row, { list: [...row.builtin], hidden: false });
    this.#dirty = true;
    this.render({ parts: ['scene', 'words'] });
  }

  static async #onSave() {
    const own = {};
    for (const [word, row] of this.#rows) {
      if (row.hidden) {
        if (row.builtin) own[word] = [];
      } else if (!row.builtin || !sameList(row.list, row.builtin)) {
        if (row.list.length) own[word] = row.list;
        else if (row.builtin) own[word] = [];
      }
    }
    await setSetting(SETTINGS.creatureKin, own);
    this.#dirty = false;
    ui.notifications.info(game.i18n.localize('SOUNDER.Creatures.Saved'));
    // The director's soundscape playing now picks up the new links.
    await service.refreshSceneCreatures().catch((err) => console.error(`${MODULE_ID} | creature sounds`, err));
    this.render({ parts: ['scene', 'words'] });
  }

  static async #onPreview(_event, target) {
    const { uuid, path } = target.dataset;
    if (uuid?.startsWith('mgs:')) mgsNoPreview();
    else if (uuid) await syr.toggleSyrinscapePreview(getItem(uuid));
    else if (path) await runner.togglePreview(path, path, { volume: await creatureVolume(path), loop: false });
  }

  _onClose(options) {
    super._onClose(options);
    runner.stopPreviews();
    syr.stopSyrinscapePreview();
  }
}

let instance = null;
let watching = false;
export function openCreatureSounds() {
  instance ??= new CreatureSounds();
  if (!watching) {
    watching = true;
    // Creatures placed, removed or revealed mid-session show up here right away.
    const redraw = foundry.utils.debounce(() => instance?.rendered && instance.render({ parts: ['scene'] }), 300);
    for (const hook of ['createToken', 'deleteToken', 'updateToken', 'canvasReady']) Hooks.on(hook, redraw);
  }
  if (instance.rendered) instance.bringToFront();
  return instance.render({ force: true });
}
