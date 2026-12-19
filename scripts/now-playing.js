import { SETTINGS, getSetting } from './settings.js';

/** A small "now playing" card that fades in when a music track starts. */

let element = null;
let hideTimer = null;

export function onTrackUpdate(track, changed) {
  if (changed.playing !== true) return;
  if ((track.parent?.channel || 'music') !== 'music') return;
  if (!getSetting(SETTINGS.nowPlayingWorld) || !getSetting(SETTINGS.nowPlayingClient)) return;
  show(track.name, track.parent.name);
}

function show(title, subtitle) {
  if (!element) {
    element = document.createElement('div');
    element.id = 'sounder-now-playing';
    element.setAttribute('role', 'status');
    element.innerHTML = '<i class="fa-solid fa-music"></i><div><strong></strong><small></small></div>';
    document.body.append(element);
  }
  element.querySelector('strong').textContent = title;
  element.querySelector('small').textContent = subtitle;
  element.classList.remove('visible');
  void element.offsetWidth; // restart the transition
  element.classList.add('visible');
  clearTimeout(hideTimer);
  hideTimer = setTimeout(() => element?.classList.remove('visible'), 4500);
}
