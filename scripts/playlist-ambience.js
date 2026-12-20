/**
 * Which playing playlist tracks are ambience, so the mini can show them with the ambience
 * instead of as stray "also playing" tracks. Pure: the caller looks the facts up.
 *
 * A track counts when the library calls it ambience, when it loops (a wind, a crowd), or when
 * it comes from the scene's own playlist (Foundry starts that on its own); never when it's music.
 * @param {{playlistId:string, kind?:string|null, channel?:string|null, repeat?:boolean}} track
 * @param {string|null} scenePlaylistId
 */
export function isPlaylistAmbience(track, scenePlaylistId) {
  if (track.kind === 'music') return false;
  if (track.kind === 'ambience') return true;
  const scene = !!scenePlaylistId && track.playlistId === scenePlaylistId;
  if (!scene && !track.repeat) return false;
  // Untagged tracks go by the channel they play on.
  return track.kind ? true : track.channel !== 'music';
}
