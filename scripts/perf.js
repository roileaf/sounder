import { MODULE_ID } from './constants.js';
import { SETTINGS, getSetting } from './settings.js';

/**
 * Foundry redraws the whole playlist sidebar on every playback change (play, stop, crossfade, volume),
 * even while that sidebar tab is hidden. With hundreds of playlists that redraw takes 100+ ms each time.
 * While the Playlists tab is not on screen, the redraw is held back and done once when it is shown.
 */
export function installPlaylistSidebarDeferral() {
  const directory = ui.playlists;
  if (!directory || directory[`${MODULE_ID}Deferred`]) return;
  directory[`${MODULE_ID}Deferred`] = true;
  const render = directory.render;
  let stale = false;

  const onScreen = () => {
    const sidebar = ui.sidebar;
    if (!sidebar) return true;
    return sidebar.expanded !== false && sidebar.tabGroups?.primary === 'playlists';
  };

  directory.render = function deferredRender(...args) {
    if (getSetting(SETTINGS.deferPlaylistSidebar) && this.rendered && !onScreen()) {
      stale = true;
      return Promise.resolve(this);
    }
    stale = false;
    return render.apply(this, args);
  };

  const catchUp = () => {
    // The sidebar updates its state after the hook fires, so look once it has settled.
    setTimeout(() => {
      if (stale && onScreen()) {
        stale = false;
        render.call(directory);
      }
    }, 0);
  };
  Hooks.on('changeSidebarTab', catchUp);
  Hooks.on('collapseSidebar', catchUp);
}

/** Turning the deferral off redraws the sidebar so nothing stays stale. */
export function onDeferralSettingChange() {
  ui.playlists?.render();
}
