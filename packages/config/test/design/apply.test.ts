// The CSS variables of a design pack (TDSNS01): only the values that differ from `default` in the
// mode asked, so `default` adds nothing to the stylesheet.
import { describe, expect, it } from 'vitest';
import {
  appliedDesign,
  type DesignPack,
  designPack,
  designVariables,
} from '../../src/design/index.ts';
import { packWith } from './fixtures.ts';

const base = designPack('default') as DesignPack;

describe('designVariables', () => {
  it('is empty for the default pack in both modes', () => {
    expect(designVariables(base)).toEqual({});
    expect(designVariables(base, 'light')).toEqual({});
    expect(designVariables(base, 'dark')).toEqual({});
  });

  it('returns exactly the changed tokens of the mode asked', () => {
    const pack = packWith((p) => {
      p.colors.dark.primary = '#2563eb';
      p.colors.dark['chart-2'] = 'oklch(0.5 0.1 120)';
    }) as unknown as DesignPack;
    expect(designVariables(pack, 'dark')).toEqual({
      '--primary': '#2563eb',
      '--chart-2': 'oklch(0.5 0.1 120)',
    });
    expect(designVariables(pack, 'light')).toEqual({});
    expect(designVariables(pack)).toEqual({});
  });

  it('names radius, spacing, fonts and shadows', () => {
    const pack = packWith((p) => {
      p.radius = '0';
      p.spacing = '0.2rem';
      p.fonts = { sans: 'Inter, sans-serif', mono: 'monospace' };
      p.shadows = { xs: 'none', sm: 'none', md: 'none', lg: 'none' };
    }) as unknown as DesignPack;
    expect(designVariables(pack)).toEqual({
      '--radius': '0',
      '--spacing': '0.2rem',
      '--font-sans': 'Inter, sans-serif',
      '--font-mono': 'monospace',
      '--design-shadow-xs': 'none',
      '--design-shadow-sm': 'none',
      '--design-shadow-md': 'none',
      '--design-shadow-lg': 'none',
    });
  });
});

describe('appliedDesign', () => {
  it('opens compact-dark-topbar dark with the top bar and its density', () => {
    const applied = appliedDesign(designPack('compact-dark-topbar') as DesignPack);
    expect(applied.key).toBe('compact-dark-topbar');
    expect(applied.mode).toBe('dark');
    expect(applied.layout).toBe('topbar');
    expect(applied.sidebarVariant).toBe('sidebar');
    expect(applied.variables['--spacing']).toBe('0.2rem');
    expect(applied.variables['--radius']).toBe('0.375rem');
    expect(Object.keys(applied.variables)).toEqual(
      expect.arrayContaining(['--primary', '--sidebar-primary', '--ring']),
    );
  });

  it('shows a pack in the other mode on request and reads the sidebar variant', () => {
    const pack = packWith((p) => (p.components = { sidebar: 'floating' })) as unknown as DesignPack;
    expect(appliedDesign(pack, 'dark')).toEqual({
      key: 'fixture',
      mode: 'dark',
      variables: {},
      layout: 'sidebar',
      sidebarVariant: 'floating',
    });
    expect(appliedDesign(base)).toEqual({
      key: 'default',
      mode: 'light',
      variables: {},
      layout: 'sidebar',
      sidebarVariant: 'sidebar',
    });
  });
});
