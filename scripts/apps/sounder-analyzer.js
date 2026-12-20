import { analysisFailed, analysisFor, analysisStatus, analyzeLibrary, stopAnalysis } from '../audio-analysis.js';
import { CLEARLY, features, keyAffinity, keyName } from '../audio-features.js';

/** Scales that sound bright (a major third); the rest sound dark. */
const BRIGHT = new Set(['ionian', 'lydian', 'mixolydian']);
import { MODULE_ID } from '../constants.js';
import { formatTime } from '../crossfade.js';
import { currentContext, getLibrary, libraryVersion } from '../library.js';
import { runner } from '../runner.js';

const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;

const PAGE = 100;
const MOODS = ['combat', 'boss', 'heroic', 'tension', 'dark', 'sad', 'calm'];
const KINDS = ['music', 'ambience', 'sfx'];

/** Energy in dB as a 0-100 bar: -40 dB and quieter is empty, -10 dB and louder is full. */
const energyBar = (db) => Math.round(Math.max(0, Math.min(1, (db + 40) / 30)) * 100);

/**
 * What Sounder heard in each track: length, tempo, energy, major or minor, and the mood tags it
 * earned from how it sounds. Also where the listening is up to, with a way to pause or redo it.
 */
export class SounderAnalyzer extends HandlebarsApplicationMixin(ApplicationV2) {
  static #instance = null;

  static get instance() {
    return (this.#instance ??= new SounderAnalyzer());
  }

  static toggle() {
    const app = this.instance;
    if (app.rendered) return app.close();
    return app.render({ force: true });
  }

  static refresh() {
    if (this.#instance?.rendered) this.#instance.#renderSoon();
  }

  static DEFAULT_OPTIONS = {
    id: 'sounder-analyzer',
    classes: ['sounder', 'sounder-analyzer'],
    window: { title: 'SOUNDER.Analyzer.Title', icon: 'fa-solid fa-wave-square', resizable: true },
    position: { width: 760, height: 640 },
    actions: {
      start: () => analyzeLibrary().catch((err) => console.error(`${MODULE_ID} | audio analysis`, err)),
      pause: () => stopAnalysis(),
      redoAll: SounderAnalyzer.#onRedoAll,
      kind: SounderAnalyzer.#onKind,
      mood: SounderAnalyzer.#onMood,
      sort: SounderAnalyzer.#onSort,
      more: SounderAnalyzer.#onMore,
      preview: SounderAnalyzer.#onPreview,
    },
  };

  static PARTS = {
    main: { template: `modules/${MODULE_ID}/templates/analyzer.hbs`, scrollable: ['.sounder-analyzer-rows'] },
  };

  kind = 'music';
  mood = null;
  query = '';
  sortBy = 'name';
  sortDesc = false;
  limit = PAGE;
  #rowsKey = null;
  #rows = [];
  #timer = null;

  #renderSoon() {
    clearTimeout(this.#timer);
    this.#timer = setTimeout(() => this.render({ parts: ['main'] }), 400);
  }

  /** One row per file of the chosen kind, with what was heard in it. */
  #allRows() {
    const key = `${libraryVersion()}|${this.kind}`;
    if (key === this.#rowsKey) return this.#rows;
    const byPath = new Map();
    for (const item of getLibrary()) {
      if (!item.path || item.source === 'syrinscape' || item.kind !== this.kind || byPath.has(item.path)) continue;
      const row = analysisFor(item.path);
      const f = features(row);
      byPath.set(item.path, {
        uuid: item.uuid,
        path: item.path,
        name: item.name,
        playlist: item.playlistName,
        heard: !!f,
        failed: analysisFailed(item.path),
        duration: f?.duration ?? null,
        tempo: f?.tempo ?? null,
        energy: f?.energy ?? null,
        majorness: f?.majorness ?? null,
        scale: f?.scale ?? null,
        scaleName: f?.scale ? game.i18n.localize(`SOUNDER.Scale.${f.scale}`) : null,
        build: f?.build ?? null,
        key: f && f.key >= 0 ? f.key : null,
        heardTags: item.heardTags ?? [],
        nameTags: (item.tags ?? []).filter((t) => MOODS.includes(t) && !(item.heardTags ?? []).includes(t)),
        search: `${item.name} ${item.playlistName ?? ''} ${(item.tags ?? []).join(' ')}`.toLowerCase(),
      });
    }
    this.#rowsKey = key;
    this.#rows = [...byPath.values()];
    return this.#rows;
  }

  async _prepareContext() {
    const status = analysisStatus();
    const all = this.#allRows();
    const heard = all.filter((r) => r.heard || r.failed).length;
    // The whole library, like the count while listening; the tab's own count comes after it.
    const files = [...new Set(getLibrary().filter((i) => i.path && i.source !== 'syrinscape').map((i) => i.path))];
    const filesHeard = files.filter((p) => analysisFor(p) || analysisFailed(p)).length;
    const moodCounts = Object.fromEntries(MOODS.map((m) => [m, 0]));
    for (const r of all) for (const t of r.heardTags) if (t in moodCounts) moodCounts[t] += 1;

    const query = this.query.trim().toLowerCase();
    let rows = all.filter((r) => (!query || r.search.includes(query)) && (!this.mood || r.heardTags.includes(this.mood)));
    const dir = this.sortDesc ? -1 : 1;
    const key = this.sortBy;
    rows = rows.toSorted((a, b) => {
      if (key === 'name') return dir * a.name.localeCompare(b.name);
      const av = a[key];
      const bv = b[key];
      if (av === null && bv === null) return a.name.localeCompare(b.name);
      if (av === null) return 1;
      if (bv === null) return -1;
      if (typeof av === 'string') return dir * av.localeCompare(bv) || a.name.localeCompare(b.name);
      return dir * (av - bv) || a.name.localeCompare(b.name);
    });
    const i18n = game.i18n;
    const playingKey = currentContext().key;
    return {
      status: {
        running: status.running,
        line: status.running
          ? i18n.format('SOUNDER.Listening', status)
          : i18n.format('SOUNDER.Analyzer.Heard', {
              heard: filesHeard,
              total: files.length,
              kind: i18n.localize(`SOUNDER.Kind.${this.kind}`),
              kindHeard: heard,
              kindTotal: all.length,
            }),
        percent: status.running ? Math.round((status.done / Math.max(1, status.total)) * 100) : Math.round((filesHeard / Math.max(1, files.length)) * 100),
        missing: files.length - filesHeard,
      },
      kinds: KINDS.map((k) => ({ id: k, label: i18n.localize(`SOUNDER.Kind.${k}`), active: this.kind === k })),
      moods:
        this.kind === 'music'
          ? MOODS.map((m) => ({ id: m, count: moodCounts[m], active: this.mood === m }))
          : null,
      query: this.query,
      columns: [
        ['name', 'Name'],
        ['duration', 'Length'],
        ['tempo', 'Tempo'],
        ['energy', 'Energy'],
        ['scaleName', 'Scale'],
        ['key', 'Key'],
      ].map(([id, label]) => ({
        id,
        label: i18n.localize(`SOUNDER.Analyzer.${label}`),
        sorted: this.sortBy === id ? (this.sortDesc ? 'desc' : 'asc') : null,
      })),
      rows: rows.slice(0, this.limit).map((r) => ({
        ...r,
        length: r.duration ? formatTime(r.duration) : r.failed ? game.i18n.localize('SOUNDER.Analyzer.Failed') : '—',
        bpm: r.tempo ? Math.round(r.tempo) : '—',
        energyPct: r.energy === null ? 0 : energyBar(r.energy),
        energyText: r.energy === null ? '' : `${r.energy} dB`,
        // The mode of the scale (Dorian, Lydian…); the key column already says major or minor.
        mode: r.scaleName ?? '—',
        modeClass: r.scale ? (BRIGHT.has(r.scale) ? 'major' : 'minor') : r.majorness === null ? '' : r.majorness >= CLEARLY ? 'major' : r.majorness <= -CLEARLY ? 'minor' : 'mixed',
        modeHint: r.scale ? `SOUNDER.ScaleHint.${r.scale}` : null,
        playing: runner.isPreviewing(r.uuid),
        keyText: r.key === null ? '—' : keyName(r.key),
        keyMatch: playingKey >= 0 && keyAffinity(playingKey, r.key) > 0,
      })),
      shown: Math.min(rows.length, this.limit),
      total: rows.length,
      hasMore: rows.length > this.limit,
    };
  }

  _onRender(context, options) {
    super._onRender(context, options);
    const search = this.element.querySelector('[data-analyzer-search]');
    search?.addEventListener('input', () => {
      this.query = search.value;
      this.limit = PAGE;
      clearTimeout(this.#timer);
      this.#timer = setTimeout(async () => {
        await this.render({ parts: ['main'] });
        const box = this.element.querySelector('[data-analyzer-search]');
        box?.focus();
        box?.setSelectionRange(box.value.length, box.value.length);
      }, 250);
    });
  }

  _onClose(options) {
    super._onClose(options);
    runner.stopPreviews();
  }

  static async #onRedoAll() {
    const ok = await foundry.applications.api.DialogV2.confirm({
      window: { title: 'SOUNDER.Analyzer.RedoAll' },
      content: `<p>${game.i18n.localize('SOUNDER.Analyzer.RedoAllConfirm')}</p>`,
      rejectClose: false,
    });
    if (ok) analyzeLibrary({ force: true }).catch((err) => console.error(`${MODULE_ID} | audio analysis`, err));
  }

  static #onKind(_event, target) {
    this.kind = target.dataset.kind;
    this.mood = null;
    this.limit = PAGE;
    this.render({ parts: ['main'] });
  }

  static #onMood(_event, target) {
    this.mood = this.mood === target.dataset.mood ? null : target.dataset.mood;
    this.limit = PAGE;
    this.render({ parts: ['main'] });
  }

  static #onSort(_event, target) {
    const by = target.dataset.sort;
    if (this.sortBy === by) this.sortDesc = !this.sortDesc;
    else {
      this.sortBy = by;
      this.sortDesc = by !== 'name';
    }
    this.render({ parts: ['main'] });
  }

  static #onMore() {
    this.limit += PAGE;
    this.render({ parts: ['main'] });
  }

  static async #onPreview(_event, target) {
    const { uuid, path } = target.dataset;
    await runner.togglePreview(uuid, path, { volume: 0.8, loop: this.kind === 'ambience' });
    this.render({ parts: ['main'] });
  }
}
