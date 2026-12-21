import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import './foundry-stand-in.js';
import { registerSettings } from '../scripts/settings.js';
import { SETTING_GROUPS } from '../scripts/settings-groups.js';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const templates = readdirSync(new URL('../templates', import.meta.url), { recursive: true })
  .map((f) => String(f).replaceAll('\\', '/'))
  .filter((f) => f.endsWith('.hbs'));
const lang = JSON.parse(read('lang/en.json')).SOUNDER;

test('every setting on the settings page is in one group, with a name and a hint', () => {
  const shown = [];
  const register = game.settings.register;
  game.settings.register = (module, key, config) => {
    if (config.config) shown.push(key);
    register(module, key, config);
  };
  registerSettings();
  const grouped = SETTING_GROUPS.flatMap((g) => g.keys).filter((k) => !k.endsWith('Menu'));
  assert.deepEqual([...grouped].sort(), [...shown].sort());
  for (const key of shown) assert.ok(lang.Settings[key]?.Name && lang.Settings[key]?.Hint, key);
  for (const { id } of SETTING_GROUPS) assert.ok(lang.SettingsGroup[id], id);
});

test('every icon-only button has a tooltip, and it and every slider a name for screen readers', () => {
  const tag = String.raw`(?:\{\{[^}]*\}\}|"(?:\{\{[^}]*\}\}|[^"])*"|[^>"{])*`;
  const nameless = [];
  for (const file of templates) {
    const html = read(`templates/${file}`);
    for (const [, attributes, inner] of html.matchAll(new RegExp(`<button(${tag})>(.*?)</button>`, 'gs'))) {
      const text = inner.replace(/<i\b(?:"[^"]*"|[^>"])*><\/i>/g, '').replace(/\{\{[#/]?(?:if|else|unless)[^}]*\}\}/g, '').trim();
      if (!text && !(attributes.includes('aria-label') && attributes.includes('data-tooltip'))) nameless.push(`${file}: ${attributes}`);
    }
    for (const [slider] of html.matchAll(new RegExp(`<input(${tag})>`, 'gs'))) {
      if (slider.includes('type="range"') && !slider.includes('aria-label')) nameless.push(`${file}: ${slider}`);
    }
  }
  assert.deepEqual(nameless, []);
});

test('every text a template asks for exists', () => {
  const missing = [];
  for (const file of templates) {
    for (const [, key] of read(`templates/${file}`).matchAll(/(?:localize ["']|data-tooltip=")SOUNDER\.([\w. ]+)["']/g)) {
      if (key.endsWith('.')) continue;
      if (typeof key.split('.').reduce((at, part) => at?.[part], lang) !== 'string') missing.push(`${file}: ${key}`);
    }
  }
  assert.deepEqual(missing, []);
});
