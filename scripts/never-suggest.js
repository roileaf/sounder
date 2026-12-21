/**
 * Sounds the GM never wants the director to pick, everywhere or on one scene. Kept by file, so a
 * track stays out whichever playlist or pack it comes from. Pure logic: nothing here touches Foundry.
 *
 * Stored as { everywhere: {key: name}, scenes: {sceneId: {key: name}} }.
 */

/** What a sound is known by on the list: its file, or its id when it has none (Syrinscape, MGS). */
export const banKey = (item) => item?.path || item?.uuid || null;

const names = (map) =>
  Object.fromEntries(
    Object.entries(map && typeof map === 'object' ? map : {})
      .filter(([key]) => key)
      .map(([key, name]) => [key, String(name || key)]),
  );

export function normalizeBans(raw = {}) {
  const scenes = {};
  for (const [id, map] of Object.entries(raw?.scenes ?? {})) {
    const kept = names(map);
    if (Object.keys(kept).length) scenes[id] = kept;
  }
  return { everywhere: names(raw?.everywhere), scenes };
}

/** The keys that stay out on this scene. */
export function bannedKeys(raw, sceneId = null) {
  const bans = normalizeBans(raw);
  return new Set([...Object.keys(bans.everywhere), ...Object.keys(bans.scenes[sceneId] ?? {})]);
}

/** Put sounds on the list: for one scene, or everywhere without a scene. */
export function addBans(raw, items, sceneId = null) {
  const bans = normalizeBans(raw);
  const target = sceneId ? (bans.scenes[sceneId] ??= {}) : bans.everywhere;
  for (const item of items) {
    const key = banKey(item);
    if (key) target[key] = item.name || key;
    // Out everywhere covers each scene.
    if (key && !sceneId) for (const map of Object.values(bans.scenes)) delete map[key];
  }
  return normalizeBans(bans);
}

/** Take sounds off it again: rows as {key, scene} (scene null for the ones out everywhere). */
export function removeBans(raw, rows) {
  const bans = normalizeBans(raw);
  for (const { key, scene } of rows) delete (scene ? bans.scenes[scene] : bans.everywhere)?.[key];
  return normalizeBans(bans);
}

/** The whole list as rows, out everywhere first. */
export function banRows(raw) {
  const bans = normalizeBans(raw);
  const rows = (map, scene) =>
    Object.entries(map)
      .map(([key, name]) => ({ key, name, scene }))
      .sort((a, b) => a.name.localeCompare(b.name));
  return [...rows(bans.everywhere, null), ...Object.entries(bans.scenes).flatMap(([id, map]) => rows(map, id))];
}
