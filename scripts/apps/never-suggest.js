import { addBans, banKey, banRows, removeBans } from '../never-suggest.js';
import { SETTINGS, getSetting, setSetting } from '../settings.js';

const t = (key, data) => (data ? game.i18n.format(`SOUNDER.Never.${key}`, data) : game.i18n.localize(`SOUNDER.Never.${key}`));

/**
 * Choose which of these sounds the director leaves out, here or everywhere, and let others back in.
 * @param {Array<{item: object, checked?: boolean}>} candidates the suggestion's sounds and the music playing
 */
export async function openNeverSuggest(candidates = []) {
  const esc = foundry.utils.escapeHTML;
  const scene = game.scenes.active ?? canvas?.scene ?? null;
  const rows = banRows(getSetting(SETTINGS.neverSuggest));
  const listed = new Set(rows.filter((r) => !r.scene || r.scene === scene?.id).map((r) => r.key));
  const offers = [...new Map(candidates.filter((c) => c.item && !listed.has(banKey(c.item))).map((c) => [banKey(c.item), c])).values()];
  if (!offers.length && !rows.length) return ui.notifications.info(t('Nothing'));

  const offerRows = offers
    .map(({ item, checked }, i) => {
      const icon = item.kind === 'music' ? 'fa-music' : 'fa-wind';
      return `<label class="sounder-never-row"><input type="checkbox" name="offer" value="${i}" ${checked ? 'checked' : ''}>
        <i class="fa-solid ${icon}"></i> <span>${esc(item.name)}</span> <small>${esc(item.playlistName ?? '')}</small></label>`;
    })
    .join('');
  const where = `<div class="sounder-never-where" role="radiogroup" aria-label="${esc(t('Where'))}">
      ${scene ? `<label><input type="radio" name="where" value="scene" checked> ${esc(t('OnScene', { scene: scene.name }))}</label>` : ''}
      <label><input type="radio" name="where" value="everywhere" ${scene ? '' : 'checked'}> ${esc(t('Everywhere'))}</label></div>`;
  const listRows = rows
    .map((row, i) => {
      const place = row.scene ? (game.scenes.get(row.scene)?.name ?? t('SceneGone')) : t('Everywhere');
      return `<label class="sounder-never-row"><input type="checkbox" name="back" value="${i}"> <span>${esc(row.name)}</span> <small>${esc(place)}</small></label>`;
    })
    .join('');
  const content = `<div class="sounder-never">
      ${offers.length ? `<fieldset><legend>${esc(t('Leave'))}</legend>${offerRows}${where}</fieldset>` : ''}
      ${rows.length ? `<fieldset><legend>${esc(t('LetBack'))}</legend><div class="sounder-never-list">${listRows}</div></fieldset>` : ''}
      <p class="hint">${esc(t('Hint'))}</p></div>`;

  const picked = (form, name) => [...form.querySelectorAll(`input[name="${name}"]:checked`)].map((input) => Number(input.value));
  const choice = await foundry.applications.api.DialogV2.wait({
    window: { title: 'SOUNDER.Never.Title', icon: 'fa-solid fa-ban' },
    classes: ['sounder-dialog'],
    position: { width: 460 },
    content,
    buttons: [
      {
        action: 'save',
        label: 'SOUNDER.Save',
        icon: 'fa-solid fa-check',
        default: true,
        callback: (_event, button) => ({
          leave: picked(button.form, 'offer').map((i) => offers[i].item),
          back: picked(button.form, 'back').map((i) => rows[i]),
          sceneId: button.form.querySelector('input[name="where"]:checked')?.value === 'scene' ? scene.id : null,
        }),
      },
    ],
    rejectClose: false,
  });
  if (!choice?.leave || (!choice.leave.length && !choice.back.length)) return;
  // Read again: another GM may have changed the list while this was open.
  const now = removeBans(getSetting(SETTINGS.neverSuggest), choice.back);
  await setSetting(SETTINGS.neverSuggest, addBans(now, choice.leave, choice.sceneId));
}
