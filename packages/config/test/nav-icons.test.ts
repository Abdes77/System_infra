// The icon names of the menu (`NAV_ICON_NAMES`): each is an icon of the Lucide version the
// screens draw with, and every name the templates, the fixtures and the tests store is among them.
import { existsSync, readdirSync, readFileSync, realpathSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { NAV_ICON_NAMES } from '../src/index.ts';

const root = join(import.meta.dirname, '..', '..', '..');
const names = new Set<string>(NAV_ICON_NAMES);

/** Every value of a member `icon` in the JSON files under `dir`. */
function iconsIn(dir: string): string[] {
  const found: string[] = [];
  const walk = (value: unknown): void => {
    if (typeof value !== 'object' || value === null) return;
    for (const [key, member] of Object.entries(value)) {
      if (key === 'icon' && typeof member === 'string') found.push(member);
      else walk(member);
    }
  };
  for (const file of readdirSync(join(root, dir), { recursive: true, encoding: 'utf8' })) {
    if (file.endsWith('.json')) walk(JSON.parse(readFileSync(join(root, dir, file), 'utf8')));
  }
  return [...new Set(found)].sort();
}

describe('NAV_ICON_NAMES', () => {
  it('holds 60 to 90 different names in kebab case', () => {
    expect(names.size).toBe(NAV_ICON_NAMES.length);
    expect(names.size).toBeGreaterThanOrEqual(60);
    expect(names.size).toBeLessThanOrEqual(90);
    for (const name of names) expect(name).toMatch(/^[a-z]+(-[a-z0-9]+)*$/);
  });

  it('names only icons that Lucide has', () => {
    const lucide = realpathSync(join(root, 'packages/ui/node_modules/lucide-react'));
    const missing = [...names].filter(
      (name) => !existsSync(join(lucide, 'dist/esm/icons', `${name}.mjs`)),
    );
    expect(missing).toEqual([]);
  });

  it('has every icon the templates, the fixtures and the tests name', () => {
    expect(iconsIn('templates')).toEqual(
      expect.arrayContaining(['briefcase', 'check-square', 'layout-dashboard', 'notebook']),
    );
    const used = [
      ...iconsIn('templates'),
      ...iconsIn('packages/config/fixtures'),
      ...iconsIn('packages/config/test'),
      ...iconsIn('packages/server/test/ai-eval/cases'),
    ];
    expect(used.filter((name) => !names.has(name))).toEqual([]);
    // Written in test code, not in JSON.
    expect(NAV_ICON_NAMES).toEqual(expect.arrayContaining(['file', 'star']));
    // Asked for by the tracks that add entries of their own.
    expect(NAV_ICON_NAMES).toEqual(
      expect.arrayContaining(
        'inbox calendar calendar-clock file-text building-2 coins download bell sun'.split(' '),
      ),
    );
  });
});
