import { MODULE_ID } from './constants.js';

/**
 * Sounder's settings, sorted into folding groups on Foundry's settings page. Foundry lists them
 * flat in the order they were registered; the rows themselves stay Foundry's own.
 */
export const SETTING_GROUPS = [
  {
    id: 'director',
    icon: 'fa-wand-magic-sparkles',
    keys: [
      'directorMode',
      'genre',
      'directorContinues',
      'directorIntensity',
      'tempoMatch',
      'tensionDial',
      'directorBuilds',
      'creatureEffects',
      'evenCreatures',
      'creatureSoundsMenu',
      'learnHistory',
      'neverSuggestButton',
      'suggestionPreview',
      'suggestionCycle',
      'suggestionRest',
    ],
  },
  {
    id: 'music',
    icon: 'fa-music',
    keys: ['crossfadeEnabled', 'defaultCrossfade', 'djTransitions', 'levelVolume', 'trimSilence', 'loopButton', 'whyPlaying', 'nowPlayingWorld', 'nowPlayingClient'],
  },
  { id: 'combat', icon: 'fa-khanda', keys: ['combatAutomation', 'combatIntensity', 'combatFromPeak'] },
  {
    id: 'scapes',
    icon: 'fa-layer-group',
    keys: ['sceneAutomation', 'sceneStopUnlinked', 'areaSoundscapes', 'spotEffects', 'stereoPan', 'autoSpotEffects', 'journalLinks'],
  },
  {
    id: 'windows',
    icon: 'fa-window-restore',
    keys: ['miniPlayer', 'miniCreatureSounds', 'creaturesInFight', 'miniPlaylistAmbience', 'layerPause', 'libraryColumns', 'sidebarButton', 'deferPlaylistSidebar'],
  },
  {
    id: 'library',
    icon: 'fa-folder-open',
    keys: [
      'audioAnalysis',
      'ambienceMusicCheck',
      'soundCheck',
      'compendiumPlaylists',
      'soundModules',
      'disabledModuleSounds',
      'soundFolders',
      'mgsSounds',
      'trpgMusic',
      'ivanDuchTags',
      'dscrybSounds',
    ],
  },
  {
    id: 'syrinscape',
    icon: 'fa-dragon',
    keys: [
      'syrinscapeEnabled',
      'syrinscapeToken',
      'syrinscapePlayer',
      'syrinscapeGenres',
      'syrinscapeInDirector',
      'syrinscapeMoodMusic',
      'moodParts',
      'sampleRings',
    ],
  },
];

/** Groups the GM opened, so saving and coming back shows them as they were. */
const open = new Set(['director']);

export function groupSettings(app, html) {
  const root = html instanceof HTMLElement ? html : (html?.[0] ?? app.element);
  const section = root?.querySelector(`[data-category="${MODULE_ID}"]`);
  if (!section || section.querySelector('.sounder-settings-group')) return;
  const rowFor = (key) => section.querySelector(`[name="${MODULE_ID}.${key}"], [data-key="${MODULE_ID}.${key}"]`)?.closest('.form-group');
  const groups = [];
  for (const { id, icon, keys } of SETTING_GROUPS) {
    // Players see only the settings of their own browser, so some groups have nothing for them.
    const rows = keys.map(rowFor).filter(Boolean);
    if (!rows.length) continue;
    const group = document.createElement('details');
    group.className = 'sounder-settings-group';
    group.open = open.has(id);
    const summary = document.createElement('summary');
    summary.innerHTML = `<i class="fa-solid ${icon}" inert></i>`;
    const count = document.createElement('small');
    count.textContent = rows.length;
    summary.append(` ${game.i18n.localize(`SOUNDER.SettingsGroup.${id}`)} `, count);
    summary.addEventListener('click', () => (group.open ? open.delete(id) : open.add(id)));
    group.append(summary, ...rows);
    groups.push({ id, group });
  }
  section.prepend(...groups.map((g) => g.group));

  // Foundry's search hides the rows that don't match: unfold what's left, then fold it back.
  const search = root.querySelector('input[type="search"]');
  const follow = () => {
    for (const { id, group } of groups) group.open = !!search.value.trim() || open.has(id);
  };
  search?.addEventListener('input', follow);
  if (search?.value) follow();
}
