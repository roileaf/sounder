export const MODULE_ID = 'sounder';
export const SOCKET = `module.${MODULE_ID}`;

/** Mirrors CONST.PLAYLIST_MODES so pure modules don't need Foundry globals. */
export const PLAYLIST_MODES = Object.freeze({
  DISABLED: -1,
  SEQUENTIAL: 0,
  SHUFFLE: 1,
  SIMULTANEOUS: 2,
});

export const LIMITS = Object.freeze({
  minOneShotDelay: 1,
  maxOneShotDelay: 3600,
  maxFadeSeconds: 30,
});
