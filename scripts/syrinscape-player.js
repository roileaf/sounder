import { MODULE_ID } from './constants.js';
import { SETTINGS, getSetting, onSettingChange, setSetting } from './settings.js';
import { noteElementStop, noteSample, syrinscapeToken } from './syrinscape.js';

/**
 * Optional: hear Syrinscape inside Foundry. Loads Syrinscape's official web player
 * from syrinscape.com (not bundled with Sounder) and joins the GM's Syrinscape session.
 * The GM joins with their token; players join that session with an anonymous one.
 */

const SCRIPTS = ['https://syrinscape.com/integration.js', 'https://syrinscape.com/player.js'];

let started = false;

function loadScript(src) {
  return new Promise((resolve, reject) => {
    const el = document.createElement('script');
    el.src = src;
    el.async = false;
    el.dataset.sounder = 'syrinscape';
    el.onload = resolve;
    el.onerror = () => reject(new Error(`${MODULE_ID} | could not load ${src}`));
    document.head.append(el);
  });
}

/** Another module already runs a Syrinscape player in this page; let it. */
const otherPlayer = () => !!game.modules.get('syrinscape-control')?.active || !!globalThis.syrinscape?.player;

/**
 * The player's sample events, for the rings on a mood's sounds. Syrinscape's events are
 * signals with addListener; if this player version has none, they arrive as document events.
 */
let listening = false;
function listenSamples(syrinscape) {
  if (listening || !syrinscape?.events) return;
  listening = true;
  const handlers = {
    startSample: (d) => d?.elementId != null && noteSample(d.elementId, d.timeToStop, d.timeToStopOrNextSample),
    stopElement: (d) => d?.elementId != null && noteElementStop(d.elementId),
  };
  for (const [name, handle] of Object.entries(handlers)) {
    const signal = syrinscape.events?.[name];
    const fn = (e) => handle(e?.detail ?? e);
    if (typeof signal?.addListener === 'function') signal.addListener(fn);
    else document.addEventListener(`syrinscape.${name}`, fn);
  }
}

/** Wait (up to a minute) for a Syrinscape player in this page, then listen to its samples. */
function listenWhenReady() {
  let tries = 0;
  const check = () => {
    if (listening) return;
    if (globalThis.syrinscape?.events) return listenSamples(globalThis.syrinscape);
    if (++tries < 60) setTimeout(check, 1000);
  };
  check();
}

export async function startSyrinscapePlayer() {
  if (!getSetting(SETTINGS.syrinscapeEnabled)) return;
  // Another module's player (Syrinscape Control) sends the same sample events: listen to it.
  if (game.user.isGM) listenWhenReady();
  if (started || !getSetting(SETTINGS.syrinscapePlayer)) return;
  if (otherPlayer()) return;
  // Players only make sense once the GM has published a session to join.
  const session = getSetting(SETTINGS.syrinscapeSession);
  if (game.user.isGM ? !syrinscapeToken() : !session) return;
  started = true;
  try {
    for (const src of SCRIPTS) await loadScript(src);
    await game.audio.unlock;
    const syrinscape = globalThis.syrinscape;
    syrinscape.player.init({
      async configure() {
        syrinscape.config.audioContext = game.audio.environment;
        if (game.user.isGM) syrinscape.config.token = syrinscapeToken();
        await syrinscape.config.sync();
        if (game.user.isGM) {
          if (game.user.isActiveGM && syrinscape.config.sessionId !== session) {
            await setSetting(SETTINGS.syrinscapeSession, syrinscape.config.sessionId);
          }
        } else {
          syrinscape.config.sessionId = getSetting(SETTINGS.syrinscapeSession);
        }
      },
      onActive() {
        syrinscape.player.audioSystem.setLocalVolume(game.settings.get('core', 'globalAmbientVolume'));
      },
      onInactive() {},
    });
    listenSamples(syrinscape);
    Hooks.on('globalAmbientVolumeChanged', (volume) => syrinscape.player?.audioSystem?.setLocalVolume(volume));
    onSettingChange(SETTINGS.syrinscapeSession, (value) => {
      if (!game.user.isGM && value) syrinscape.config.sessionId = value;
    });
  } catch (err) {
    started = false;
    console.error(`${MODULE_ID} | Syrinscape player failed to start`, err);
  }
}
