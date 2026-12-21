/**
 * The bits of Foundry that Sounder's playback code touches, so tests can run the real modules.
 * Import this before any script that reads Foundry's globals. One world per test file.
 */
const debounce = (fn, ms) => {
  let handle;
  return (...args) => {
    clearTimeout(handle);
    handle = setTimeout(() => fn(...args), ms);
  };
};

class Base {
  static DEFAULT_OPTIONS = {};
}

const hooks = new Map();
const registered = new Map();
const values = new Map();
const list = (items = [], extra = {}) =>
  Object.assign([...items], { get: (id) => items.find((i) => i.id === id) ?? null, getName: (name) => items.find((i) => i.name === name) ?? null, ...extra });

globalThis.foundry = {
  utils: { debounce, deepClone: (x) => structuredClone(x), randomID: () => Math.random().toString(36).slice(2) },
  applications: {
    api: { ApplicationV2: Base, HandlebarsApplicationMixin: (c) => c, DialogV2: Base },
    instances: new Map(),
    apps: { FilePicker: { implementation: { createDirectory: async () => null, upload: async () => null } } },
  },
  audio: {},
};
globalThis.CONST = { PLAYLIST_MODES: { DISABLED: -1, SEQUENTIAL: 0, SHUFFLE: 1, SIMULTANEOUS: 2 } };
globalThis.Hooks = { on: (name, fn) => hooks.set(name, [...(hooks.get(name) ?? []), fn]), once: () => {}, callAll: () => {} };
globalThis.ui = { notifications: { warn() {}, info() {}, error() {} } };
globalThis.canvas = { scene: null };
globalThis.document = { hidden: true, querySelector: () => null };
globalThis.game = {
  user: { isGM: true, id: 'gm' },
  users: { activeGM: { isSelf: true } },
  playlists: list(),
  scenes: list([], { active: null }),
  combats: list([], { active: null }),
  packs: list(),
  folders: list(),
  modules: list(),
  system: { id: 'pf2e' },
  i18n: { localize: (x) => x, format: (x) => x },
  audio: { locked: false },
  settings: {
    register: (_module, key, config) => registered.set(key, config),
    get: (_module, key) => structuredClone(values.has(key) ? values.get(key) : registered.get(key)?.default),
    // Like Foundry: the value lands once the server answers, and every client hears of it.
    set: async (_module, key, value) => {
      const next = structuredClone(value);
      await wait(1);
      values.set(key, next);
      registered.get(key)?.onChange?.(structuredClone(next));
      return next;
    },
  },
};
globalThis.fromUuidSync = (uuid) => game.playlists.flatMap((p) => p.sounds).find((s) => s.uuid === uuid) ?? null;

export const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

/** Call a hook's listeners and wait for them. */
export const fire = (name, ...args) => Promise.all((hooks.get(name) ?? []).map((fn) => fn(...args)));

/** A setting written by another GM's browser. */
export const setFromElsewhere = (key, value) => game.settings.set('sounder', key, value);

/** One music playlist with these tracks: {name, repeat?, playing?}. Returns the tracks. */
export function makePlaylist(name, tracks) {
  const playlist = {
    id: name,
    uuid: `Playlist.${name}`,
    name,
    mode: CONST.PLAYLIST_MODES.SEQUENTIAL,
    channel: 'music',
    folder: null,
    getFlag: () => null,
    playSound: async (track) => void (track.playing = true),
    stopSound: async (track) => void (track.playing = false),
    stopAll: async () => playlist.sounds.forEach((t) => (t.playing = false)),
    get playing() {
      return this.sounds.some((t) => t.playing);
    },
  };
  playlist.sounds = list(
    tracks.map((t) => ({
      id: t.name,
      uuid: `Playlist.${name}.PlaylistSound.${t.name}`,
      path: `music/${t.name}.ogg`,
      channel: 'music',
      volume: 0.5,
      repeat: false,
      playing: false,
      isOwner: true,
      parent: playlist,
      updates: [],
      async update(data, options) {
        this.updates.push({ data, options });
        Object.assign(this, data);
      },
      ...t,
    })),
  );
  game.playlists = list([...game.playlists, playlist]);
  return playlist.sounds;
}

export function makeCombat(data = {}) {
  const flags = {};
  const combat = {
    id: 'fight',
    round: 1,
    combatants: [],
    get started() {
      return this.round > 0;
    },
    getFlag: (_module, key) => flags[key],
    setFlag: async (_module, key, value) => void (flags[key] = value),
    ...data,
  };
  game.combats = list([combat], { active: combat });
  return combat;
}

export const endCombat = () => (game.combats = list([], { active: null }));
