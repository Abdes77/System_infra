// The pictures of the menu: one for every name the server may answer, none for an unknown one.
import { NAV_ICON_NAMES } from '@erp/config';
import { NAV_ICONS } from '@erp/ui';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import crmNavigation from '../../../../templates/crm/objects/navigation.json';
import { navIcon } from '../../src/index.ts';

/** Every value of a key `icon` in a JSON value. */
function iconsIn(value: unknown): string[] {
  if (Array.isArray(value)) return value.flatMap(iconsIn);
  if (typeof value !== 'object' || value === null) return [];
  return Object.entries(value).flatMap(([key, inner]) =>
    key === 'icon' && typeof inner === 'string' ? [inner] : iconsIn(inner),
  );
}

describe('the icons of the menu', () => {
  it('have a picture for every name, each its own', () => {
    expect(Object.keys(NAV_ICONS).sort()).toEqual([...NAV_ICON_NAMES].sort());
    const drawn = NAV_ICON_NAMES.map((name) => {
      const Icon = navIcon(name);
      if (!Icon) throw new Error(`no picture for ${name}`);
      return renderToStaticMarkup(<Icon />).replace(/ class="[^"]*"/, '');
    });
    for (const [i, svg] of drawn.entries()) expect(svg, NAV_ICON_NAMES[i]).toMatch(/^<svg .+<\//);
    expect(new Set(drawn).size).toBe(NAV_ICON_NAMES.length);
  });

  it('are none for an unknown name, for none and for a name every object has', () => {
    for (const name of ['no-such-icon', '', 'constructor', undefined]) {
      expect(navIcon(name), String(name)).toBeUndefined();
    }
  });

  it('know the names the CRM template uses', () => {
    const names = iconsIn(crmNavigation);
    expect(names).toContain('briefcase');
    for (const name of names) expect(navIcon(name), name).toBeDefined();
  });
});
