import { MODULE_ID } from './constants.js';
import { getItem } from './library.js';
import { desiredLayers, planLayerChanges } from './mix.js';
import { isShapedKind, shapeSound } from './playback-shaping.js';
import { getActiveState, getSoundscape } from './settings.js';

/**
 * Plays the active soundscape's looping ambience on this client.
 * Every client runs one; they all reconcile against the same world setting,
 * so late joiners and reconnects pick up whatever is playing.
 */
export class SoundscapeRunner {
  /** @type {Map<string, {src:string, volume:number, sound:object}>} */
  layers = new Map();
  #queue = Promise.resolve();
  #preview = new Map();

  /** Serialize reconciles so rapid slider moves never race each other. */
  reconcile() {
    this.#queue = this.#queue.then(() => this.#reconcile()).catch((err) => {
      console.error(`${MODULE_ID} | reconcile failed`, err);
    });
    return this.#queue;
  }

  async #reconcile() {
    await game.audio.unlock;
    const state = getActiveState();
    const scape = getSoundscape(state.id);
    const fadeMs = (scape?.fade ?? 2) * 1000;
    const current = new Map([...this.layers].map(([id, l]) => [id, { src: l.src, volume: l.volume }]));
    const plan = planLayerChanges(current, desiredLayers(scape, state));

    for (const id of plan.stop) this.#stopLayer(id, fadeMs);
    for (const target of plan.volume) {
      const layer = this.layers.get(target.id);
      layer.volume = target.volume;
      layer.sound.fade(target.volume, { duration: 600 });
    }
    await Promise.all(plan.start.map((target) => this.#startLayer(target, fadeMs)));
  }

  async #startLayer({ id, src, volume }, fadeMs) {
    const sound = game.audio.create({ src, context: game.audio.environment, singleton: false });
    const entry = { src, volume, sound };
    this.layers.set(id, entry);
    try {
      await sound.load();
      // Superseded while loading (stopped or re-pointed): don't start it.
      if (this.layers.get(id) !== entry) return;
      // Foundry only marks a file it can't load: let go of it, so the next change tries again.
      if (sound.failed) throw new Error('the file did not load');
      const span = shapeSound(sound, src, { loop: true });
      // Start somewhere inside the loop so a reload doesn't always open on the same bar.
      const from = span.loopStart ?? 0;
      const to = span.loopEnd ?? sound.duration;
      const offset = Number.isFinite(to) ? from + Math.random() * (to - from) * 0.9 : from;
      await sound.play({ ...span, volume: entry.volume, fade: fadeMs, offset });
    } catch (err) {
      console.warn(`${MODULE_ID} | could not play layer ${src}`, err);
      if (this.layers.get(id) === entry) this.layers.delete(id);
    }
  }

  #stopLayer(id, fadeMs) {
    const layer = this.layers.get(id);
    this.layers.delete(id);
    if (layer?.sound?.playing) layer.sound.stop({ fade: fadeMs, volume: 0 });
  }

  stopAll(fadeMs = 1000) {
    for (const id of [...this.layers.keys()]) this.#stopLayer(id, fadeMs);
  }

  /**
   * Play a spot effect once on this client.
   * @param {{src:string, volume:number, pan?:number}} data
   */
  async playOneShot({ src, volume = 1, pan = 0 }) {
    if (!src || game.audio.locked) return;
    try {
      const sound = game.audio.create({ src, context: game.audio.environment, singleton: false });
      if (pan) sound.effects = [new StereoPannerNode(sound.context, { pan })];
      await sound.load();
      await sound.play({ volume, loop: false });
    } catch (err) {
      console.warn(`${MODULE_ID} | could not play spot effect ${src}`, err);
    }
  }

  /** Local-only audition used by the editor. Calling it again with the same key stops it. */
  async togglePreview(key, src, { volume = 0.8, loop = false } = {}) {
    const playing = this.#preview.get(key);
    if (playing) {
      this.#preview.delete(key);
      playing.stop({ fade: 300, volume: 0 });
      return false;
    }
    if (!src) return false;
    const sound = game.audio.create({ src, context: game.audio.interface, singleton: false });
    this.#preview.set(key, sound);
    sound.addEventListener('end', () => this.#preview.delete(key), { once: true });
    await sound.load();
    if (this.#preview.get(key) !== sound) return false;
    if (sound.failed) {
      this.#preview.delete(key);
      return false;
    }
    // Heard as the table will hear it. Effects play exactly as recorded.
    const span = loop || isShapedKind(getItem(key)?.kind) ? shapeSound(sound, src, { loop }) : { loop };
    await sound.play({ ...span, volume });
    return true;
  }

  stopPreviews() {
    for (const sound of this.#preview.values()) sound.stop({ fade: 200, volume: 0 });
    this.#preview.clear();
  }

  isPreviewing(key) {
    return this.#preview.has(key);
  }
}

export const runner = new SoundscapeRunner();
