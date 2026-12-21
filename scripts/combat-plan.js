/** Pure decisions for switching to combat audio and back. */

/**
 * What to do when combat begins.
 * - A chosen combat playlist is the fight's music (it also overrides a combat soundscape's music).
 * - A soundscape marked for combat sets the ambience.
 * - With neither, the director's best combat track is used.
 * @returns {null | {activate:string|null, playlist:string|null, music:string|null, skipScapeMusic:boolean, remember:object}}
 */
export function planCombatStart({
  combatSoundscapeId = null,
  combatPlaylistId = null,
  combatPlaylistPlaying = false,
  autoMusicUuid = null,
  state,
  playingMusicUuids = [],
  directedUuid = null,
}) {
  if (state?.combat) return null; // already in combat audio
  const activate = combatSoundscapeId && state?.id !== combatSoundscapeId ? combatSoundscapeId : null;
  const playlist = combatPlaylistId && !combatPlaylistPlaying ? combatPlaylistId : null;
  let music = combatPlaylistId || combatSoundscapeId ? null : autoMusicUuid;
  if (music && playingMusicUuids.includes(music)) music = null;
  if (!activate && !playlist && !music) return null;
  return {
    activate,
    playlist,
    music,
    skipScapeMusic: !!combatPlaylistId,
    remember: {
      previousId: state?.id ?? null,
      previousTracks: [...playingMusicUuids],
      // The director was choosing what follows this one; it does so again after the fight.
      previousDirected: playingMusicUuids.includes(directedUuid) ? directedUuid : null,
      previousExtra: [...(state?.extra ?? [])],
    },
  };
}

/**
 * Music playlists a GM can pick for combat: fight playlists first, then A to Z.
 * @param {Array<{id:string, name:string, folder?:string, size:number, music:boolean, combat:boolean}>} playlists
 */
export function combatPlaylistChoices(playlists, selectedId = null) {
  return playlists
    .filter((p) => p.music && p.size > 0)
    .map((p) => ({ ...p, selected: p.id === selectedId }))
    .sort((a, b) => Number(b.combat) - Number(a.combat) || a.name.localeCompare(b.name));
}

/**
 * What to do when the last running combat ends.
 * @returns {null | {activate:string|null, resumeTracks:string[], directed:string|null, restoreExtra:object[]}}
 */
export function planCombatEnd({ state, otherCombatRunning }) {
  if (!state?.combat || otherCombatRunning) return null;
  const { previousId, previousTracks, previousDirected, previousExtra } = state.combat;
  return {
    activate: previousId ?? null,
    resumeTracks: [...(previousTracks ?? [])],
    directed: previousDirected ?? null,
    restoreExtra: [...(previousExtra ?? [])],
  };
}
