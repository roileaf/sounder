import {
  analysisFailed,
  analysisFor,
  analysisStatus,
  analyzeLibrary,
  hasMusic,
  keyOf,
  levelFor,
  overrideFor,
  peakOf,
  scaleOf,
  setOverride,
  similarTo,
  stopAnalysis,
  worthListening,
} from '../audio-analysis.js';
import { CLEARLY, SCALES, features, keyAffinity, keyName } from '../audio-features.js';
import { MODULE_ID } from '../constants.js';
import { formatTime } from '../crossfade.js';
import { currentContext, getLibrary, libraryVersion } from '../library.js';
import { runner } from '../runner.js';
import { TAG_GROUPS } from '../tagger.js';
import { SETTINGS, getSetting, setSetting } from '../settings.js';

/** Scales that sound bright (a major third); the rest sound dark. */
const BRIGHT = new Set(['ionian', 'lydian', 'mixolydian']);
/** What the analysis changes about playback, switchable right here. */
const OPTIONS = ['combatFromPeak', 'levelVolume', 'trimSilence', 'ambienceMusicCheck'];

const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;

const PAGE = 100;
/** Moods Sounder can hear in the audio (the analyzer's filter chips). */
const MOODS = ['combat', 'boss', 'heroic', 'tension', 'dark', 'sad', 'calm', 'festive'];
/** Every mood a track can have, for correcting by hand; some only come from names. */
const ALL_MOODS = TAG_GROUPS.mood;
const KINDS = ['music', 'ambience', 'sfx'];

/** Where a file comes from: the module or system that ships it, or the world's own files. */
function sourceOf(path) {
  const [root, id] = path.split('/');
  if (root === 'modules') return game.modules.get(id)?.title ?? id;
  if (root === 'systems') return game.system?.id === id ? game.system.title : id;
  if (/^https?:$/.test(root)) return new URL(path).hostname;
  return game.i18n.localize('SOUNDER.Analyzer.OwnFiles');
}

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
      start: () => analyzeLibrary({ manual: true }).catch((err) => console.error(`${MODULE_ID} | audio analysis`, err)),
      pause: () => stopAnalysis(),
      redoAll: SounderAnalyzer.#onRedoAll,
      kind: SounderAnalyzer.#onKind,
      mood: SounderAnalyzer.#onMood,
      sort: SounderAnalyzer.#onSort,
      more: SounderAnalyzer.#onMore,
      preview: SounderAnalyzer.#onPreview,
      option: SounderAnalyzer.#onOption,
      edit: SounderAnalyzer.#onEdit,
      like: SounderAnalyzer.#onLike,
      clearLike: SounderAnalyzer.#onClearLike,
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
  /** Showing the tracks that sound like this one. */
  likePath = null;
  #rowsKey = null;
  #rows = [];
  #timer = null;

  #renderSoon() {
    clearTimeout(this.#timer);
    this.#timer = setTimeout(() => this.render({ parts: ['main'] }), 400);
  }

  /** One row per file of the chosen kind, with what was heard in it. */
  #allRows() {
    const key = `${libraryVersion()}|${this.kind}|${this.#overrideStamp}`;
    if (key === this.#rowsKey) return this.#rows;
    const byPath = new Map();
    for (const item of getLibrary()) {
      if (!worthListening(item) || item.kind !== this.kind || byPath.has(item.path)) continue;
      const row = analysisFor(item.path);
      const f = features(row);
      const scale = scaleOf(item.path);
      const key = keyOf(item.path);
      const corrected = !!overrideFor(item.path);
      byPath.set(item.path, {
        uuid: item.uuid,
        path: item.path,
        name: item.name,
        playlist: item.playlistName,
        source: sourceOf(item.path),
        heard: !!f,
        failed: analysisFailed(item.path),
        duration: f?.duration ?? null,
        tempo: f?.tempo ?? null,
        energy: f?.energy ?? null,
        majorness: f?.majorness ?? null,
        scale,
        scaleName: scale ? game.i18n.localize(`SOUNDER.Scale.${scale}`) : null,
        build: f?.build ?? null,
        key: key >= 0 ? key : null,
        corrected,
        hasMusic: this.kind === 'ambience' && !!f && hasMusic(item.path),
        lead: f?.lead ?? 0,
        tail: f?.tail ?? 0,
        peak: f ? peakOf(item.path) : 0,
        level: f ? levelFor(item.path) : 1,
        heardTags: item.heardTags ?? [],
        nameTags: (item.tags ?? []).filter((t) => ALL_MOODS.includes(t) && !(item.heardTags ?? []).includes(t)),
        search: `${item.name} ${item.playlistName ?? ''} ${sourceOf(item.path)} ${(item.tags ?? []).join(' ')}`.toLowerCase(),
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
    const files = [...new Set(getLibrary().filter(worthListening).map((i) => i.path))];
    const filesHeard = files.filter((p) => analysisFor(p) || analysisFailed(p)).length;
    const moodCounts = Object.fromEntries(MOODS.map((m) => [m, 0]));
    for (const r of all) for (const t of r.heardTags) if (t in moodCounts) moodCounts[t] += 1;

    const query = this.query.trim().toLowerCase();
    let rows = all.filter((r) => (!query || r.search.includes(query)) && (!this.mood || r.heardTags.includes(this.mood)));
    const dir = this.sortDesc ? -1 : 1;
    const key = this.sortBy;
    // "More like this": the closest-sounding tracks, best first, instead of the sorted list.
    const like = this.likePath ? all.find((r) => r.path === this.likePath) : null;
    if (like) {
      const scores = new Map(similarTo(like.path, rows.map((r) => r.path), 25).map((s) => [s.path, s.score]));
      rows = rows
        .filter((r) => scores.has(r.path))
        .map((r) => ({ ...r, likeScore: Math.round(scores.get(r.path) * 100) }))
        .sort((a, b) => b.likeScore - a.likeScore);
    } else rows = rows.toSorted((a, b) => {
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
      like: like ? { name: like.name } : null,
      options: OPTIONS.map((id) => ({
        id,
        on: getSetting(SETTINGS[id]),
        label: i18n.localize(`SOUNDER.Analyzer.Option.${id}`),
        hint: `SOUNDER.Settings.${id}.Hint`,
      })),
      columns: [
        ['name', 'Name'],
        ['duration', 'Length'],
        ['tempo', 'Tempo'],
        ['energy', 'Energy'],
        ['scaleName', 'Scale'],
        ['key', 'Key'],
        ['source', 'Source'],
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
        lengthHint: this.#lengthHint(r),
        levelText: r.level === 1 ? '' : `${r.level > 1 ? '+' : ''}${Math.round(20 * Math.log10(r.level))} dB`,
      })),
      shown: Math.min(rows.length, this.limit),
      total: rows.length,
      hasMore: rows.length > this.limit,
    };
  }

  /** Bumped when the GM corrects a track, so the rows are rebuilt. */
  #overrideStamp = 0;

  /** Dead air and the peak, for the length cell's tooltip. */
  #lengthHint(r) {
    const i18n = game.i18n;
    const parts = [];
    if (r.lead >= 0.3 || r.tail >= 0.3) parts.push(i18n.format('SOUNDER.Analyzer.SilenceHint', { lead: r.lead.toFixed(1), tail: r.tail.toFixed(1) }));
    if (r.peak > 0) parts.push(i18n.format('SOUNDER.Analyzer.PeakHint', { time: formatTime(r.peak) }));
    return parts.join(' · ');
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

  static async #onOption(_event, target) {
    const key = SETTINGS[target.dataset.option];
    await setSetting(key, !getSetting(key));
    this.render({ parts: ['main'] });
  }

  static #onLike(_event, target) {
    this.likePath = this.likePath === target.dataset.path ? null : target.dataset.path;
    this.render({ parts: ['main'] });
  }

  static #onClearLike() {
    this.likePath = null;
    this.render({ parts: ['main'] });
  }

  /** Correct what was heard: mood tags, key and scale. The correction always wins. */
  static async #onEdit(_event, target) {
    const { path } = target.dataset;
    const row = this.#allRows().find((r) => r.path === path);
    if (!row) return;
    const i18n = game.i18n;
    const o = overrideFor(path) ?? {};
    const tags = o.tags ?? row.heardTags;
    const esc = foundry.utils.escapeHTML;
    const moodBoxes = ALL_MOODS.map(
      (m) => `<label class="sounder-check"><input type="checkbox" name="mood" value="${m}" ${tags.includes(m) ? 'checked' : ''}> ${m}</label>`,
    ).join('');
    const keyOptions = [`<option value="">${i18n.localize('SOUNDER.Analyzer.AsHeard')}</option>`]
      .concat(Array.from({ length: 24 }, (_, k) => `<option value="${k}" ${o.key === k ? 'selected' : ''}>${keyName(k)}</option>`))
      .join('');
    const scaleOptions = [`<option value="">${i18n.localize('SOUNDER.Analyzer.AsHeard')}</option>`]
      .concat(Object.keys(SCALES).map((s) => `<option value="${s}" ${o.scale === s ? 'selected' : ''}>${i18n.localize(`SOUNDER.Scale.${s}`)}</option>`))
      .join('');
    const content = `
      <p>${i18n.format('SOUNDER.Analyzer.EditIntro', { name: esc(row.name) })}</p>
      <fieldset><legend>${i18n.localize('SOUNDER.Analyzer.Heard Tags')}</legend><div class="sounder-check-grid">${moodBoxes}</div></fieldset>
      <div class="form-group"><label>${i18n.localize('SOUNDER.Analyzer.Key')}</label><select name="key">${keyOptions}</select></div>
      <div class="form-group"><label>${i18n.localize('SOUNDER.Analyzer.Scale')}</label><select name="scale">${scaleOptions}</select></div>`;
    const choice = await foundry.applications.api.DialogV2.wait({
      window: { title: 'SOUNDER.Analyzer.Edit', icon: 'fa-solid fa-pen' },
      classes: ['sounder'],
      content,
      rejectClose: false,
      buttons: [
        {
          action: 'save',
          label: 'SOUNDER.Analyzer.SaveCorrection',
          icon: 'fa-solid fa-check',
          default: true,
          callback: (_e, button) => {
            const form = button.form;
            return {
              tags: [...form.querySelectorAll('input[name="mood"]:checked')].map((i) => i.value),
              key: form.elements.key.value === '' ? null : Number(form.elements.key.value),
              scale: form.elements.scale.value || null,
            };
          },
        },
        { action: 'reset', label: 'SOUNDER.Analyzer.ResetCorrection', icon: 'fa-solid fa-rotate-left', callback: () => 'reset' },
      ],
    });
    if (!choice) return;
    const patch = choice === 'reset' ? { tags: null, key: null, scale: null } : choice;
    await setOverride(path, patch);
    this.#overrideStamp += 1;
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
