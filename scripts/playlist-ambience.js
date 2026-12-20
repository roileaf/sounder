/**
 * Which playing playlist tracks are ambience, so the mini can show them with the ambience
 * instead of as stray "also playing" tracks. Pure: the caller looks the facts up.
 *
 * A track counts when the library calls it ambience, or when it comes from the scene's own
 * playlist (Foundry starts that on its own) and isn't music.
 * @param {{playlistId:string, kind?:string|null, channel?:string|null}} track
 * @param {string|null} scenePlaylistId
 */
export function isPlaylistAmbience(track, scenePlaylistId) {
  if (track.kind === 'music') return false;
  if (track.kind === 'ambience') return true;
  if (!scenePlaylistId || track.playlistId !== scenePlaylistId) return false;
  // Untagged tracks go by the channel they play on.
  return track.kind ? true : track.channel !== 'music';
}
