import { AreaTracker, planArea } from './area-plan.js';
import { MODULE_ID } from './constants.js';
import { isActiveGM } from './music.js';
import * as service from './service.js';
import { SETTINGS, getActiveState, getSetting, getSoundscape, getSoundscapes } from './settings.js';

/**
 * Area soundscapes: a Region behavior that plays a soundscape while the party stands in it.
 * The tavern sounds like a tavern, the street outside like a street; walk between them and
 * Sounder crossfades. Region events reach every client; only the active GM acts on them.
 */
export const AREA_TYPE = `${MODULE_ID}.soundscape`;

const areas = new AreaTracker();
let before;

export function registerAreaSoundscapes() {
  const { RegionBehaviorType } = foundry.data.regionBehaviors;
  const fields = foundry.data.fields;

  class SoundscapeRegionBehaviorType extends RegionBehaviorType {
    static LOCALIZATION_PREFIXES = ['SOUNDER.Region'];

    static defineSchema() {
      return {
        soundscape: new fields.StringField({
          required: true,
          blank: true,
          initial: '',
          choices: () => Object.fromEntries(getSoundscapes().map((s) => [s.id, s.name])),
        }),
        playersOnly: new fields.BooleanField({ initial: true }),
      };
    }

    static events = {
      tokenEnter(event) {
        onArea(this, event, true);
      },
      tokenExit(event) {
        onArea(this, event, false);
      },
    };
  }

  CONFIG.RegionBehavior.dataModels[AREA_TYPE] = SoundscapeRegionBehaviorType;
  CONFIG.RegionBehavior.typeIcons[AREA_TYPE] = 'fa-solid fa-wind';

  // A new scene starts with nobody in any area.
  Hooks.on('canvasReady', () => {
    areas.clear();
    before = undefined;
  });
  // When the fight ends, the area the party stands in takes over again.
  Hooks.on('deleteCombat', () => settleSoon());
}

function onArea(system, event, entering) {
  if (!isActiveGM() || !getSetting(SETTINGS.areaSoundscapes)) return;
  const token = event.data?.token;
  if (!token || !system.soundscape) return;
  if (system.playersOnly && !token.hasPlayerOwner) return;
  // Only the scene everyone is looking at.
  if (system.scene?.id !== canvas?.scene?.id) return;
  const key = system.behavior?.uuid ?? system.region?.uuid;
  if (entering) areas.enter(key, token.id, system.soundscape);
  else areas.exit(key, token.id);
  settleSoon();
}

// Tokens crossing a boundary fire several events in a row; act once they settle.
const settleSoon = foundry.utils.debounce(() => settle().catch((err) => console.error(`${MODULE_ID} | area soundscape`, err)), 600);

async function settle() {
  if (!isActiveGM() || !getSetting(SETTINGS.areaSoundscapes)) return;
  const state = getActiveState();
  const target = getSoundscape(areas.target)?.id ?? null;
  const plan = planArea({ target, active: state.id, before, inCombat: !!state.combat });
  if (!plan) return;
  before = plan.before;
  if (plan.play) await service.activateSoundscape(plan.play, { by: 'area' });
  else if ('restore' in plan) {
    if (plan.restore && getSoundscape(plan.restore)) await service.activateSoundscape(plan.restore);
    else await service.stopSoundscape({ withMusic: true });
  }
}
