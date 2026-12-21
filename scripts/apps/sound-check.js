import { MODULE_ID } from '../constants.js';
import { SETTINGS, getSetting, getSoundscapes } from '../settings.js';
import { ServerGone, checkSounds, readablePath } from '../sound-check.js';
import { SoundscapeEditor } from './soundscape-editor.js';

const { ApplicationV2, HandlebarsApplicationMixin } = foundry.applications.api;

/** Rows drawn at first and per "show more": a moved folder can break thousands of tracks. */
const PAGE = 100;

/** The sounds playlists and soundscapes use whose files are gone, and where each is used. */
export class SoundCheck extends HandlebarsApplicationMixin(ApplicationV2) {
  static #instance = null;

  static open() {
    this.#instance ??= new SoundCheck();
    return this.#instance.render({ force: true });
  }

  static available() {
    return game.user.isGM && getSetting(SETTINGS.soundCheck);
  }

  static DEFAULT_OPTIONS = {
    id: 'sounder-sound-check',
    classes: ['sounder', 'sounder-broken'],
    window: { title: 'SOUNDER.Check.Title', icon: 'fa-solid fa-link-slash', resizable: true },
    position: { width: 560, height: 560 },
    actions: {
      again: function () {
        return this.#run();
      },
      more: function () {
        this.#limit += PAGE;
        return this.render();
      },
      openUse: SoundCheck.#onOpenUse,
    },
  };

  static PARTS = {
    main: { template: `modules/${MODULE_ID}/templates/sound-check.hbs`, scrollable: ['.sounder-broken-list'] },
  };

  /** The check going on; a newer one, or closing the window, ends it. */
  #job = null;
  #result = null;
  #gone = false;
  #limit = PAGE;

  async _prepareContext(options) {
    const context = await super._prepareContext(options);
    const result = this.#result;
    const broken = result?.broken ?? [];
    return Object.assign(context, {
      running: !!this.#job,
      gone: this.#gone,
      done: !!result,
      line: result
        ? game.i18n.format(broken.length ? 'SOUNDER.Check.Found' : 'SOUNDER.Check.AllFine', { count: broken.length, total: result.checked })
        : null,
      unknown: result?.unknown ? game.i18n.format('SOUNDER.Check.Unknown', { count: result.unknown }) : null,
      rows: broken.slice(0, this.#limit).map(({ path, uses }) => ({
        path: path ? readablePath(path) : game.i18n.localize('SOUNDER.Check.MusicGone'),
        uses: uses.map((use) => ({ ...use, icon: use.kind === 'scape' ? 'fa-layer-group' : 'fa-list' })),
      })),
      hasMore: broken.length > this.#limit,
    });
  }

  _onFirstRender(context, options) {
    super._onFirstRender?.(context, options);
    this.#run();
  }

  _onClose(options) {
    super._onClose(options);
    this.#job = null;
  }

  async #run() {
    const job = (this.#job = {});
    this.#result = null;
    this.#gone = false;
    this.#limit = PAGE;
    await this.render();
    const keepGoing = () => this.#job === job;
    try {
      const result = await checkSounds({
        playlists: game.playlists,
        soundscapes: getSoundscapes(),
        keepGoing,
        onProgress: ({ done, total }) => {
          const line = keepGoing() && this.element?.querySelector('[data-check-progress]');
          if (line) line.textContent = game.i18n.format('SOUNDER.Check.Running', { done, total });
        },
      });
      if (!keepGoing()) return;
      this.#result = result;
    } catch (err) {
      if (!keepGoing()) return;
      this.#gone = true;
      if (!(err instanceof ServerGone)) console.error(`${MODULE_ID} | sound check`, err);
    }
    this.#job = null;
    if (this.rendered) await this.render();
  }

  /** Go to the playlist or soundscape that uses the file, to put it right there. */
  static #onOpenUse(_event, target) {
    const { kind, id } = target.dataset;
    if (kind === 'scape') return new SoundscapeEditor({ soundscapeId: id }).render({ force: true });
    return game.playlists.get(id)?.sheet.render({ force: true });
  }
}
