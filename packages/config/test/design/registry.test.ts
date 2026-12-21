// The registry of design packs (TDSNS01): every built-in pack parses, each key is its file name and
// each name is in the catalog; the list puts `vanyre` first, then `default`.
import { readdirSync, readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import {
  BUILT_IN_DESIGN_PACKS,
  DEFAULT_DESIGN_PACK_KEY,
  type DesignPack,
  designPack,
  designPackList,
  isDesignPackKey,
} from '../../src/design/index.ts';
import { parseDesignPack } from '../../src/design/schema.ts';

const packsDir = new URL('../../src/design/packs/', import.meta.url);
const en = JSON.parse(
  readFileSync(new URL('../../../i18n/locales/en.json', import.meta.url), 'utf8'),
);

function catalogText(nameKey: string): unknown {
  const [ns, path] = nameKey.split(':') as [string, string];
  let node: unknown = en[ns];
  for (const part of path.split('.')) node = (node as Record<string, unknown> | undefined)?.[part];
  return node;
}

describe('design pack registry', () => {
  const files = readdirSync(packsDir)
    .filter((f) => f.endsWith('.json'))
    .sort();

  it('lists every pack file, and each parses with its key equal to its file name', () => {
    expect(files).toEqual(['compact-dark-topbar.json', 'default.json', 'vanyre.json']);
    expect(BUILT_IN_DESIGN_PACKS.map((p) => `${p.key}.json`).sort()).toEqual(files);
    for (const file of files) {
      const raw = JSON.parse(readFileSync(new URL(file, packsDir), 'utf8'));
      const result = parseDesignPack(raw);
      expect(result.ok, file).toBe(true);
      expect(raw.key).toBe(file.replace(/\.json$/, ''));
    }
    for (const pack of BUILT_IN_DESIGN_PACKS) expect(parseDesignPack(pack).ok).toBe(true);
  });

  it('names each pack with a catalog key that exists in en.json', () => {
    for (const pack of BUILT_IN_DESIGN_PACKS) {
      expect(pack.nameKey).toBe(`common:design.packs.${pack.key}`);
      expect(typeof catalogText(pack.nameKey), pack.nameKey).toBe('string');
    }
  });

  it('finds packs by key', () => {
    expect(DEFAULT_DESIGN_PACK_KEY).toBe('default');
    expect(designPack('default')?.key).toBe('default');
    expect(designPack('compact-dark-topbar')?.layout).toBe('topbar');
    expect(designPack('nope')).toBeUndefined();
    expect(isDesignPackKey('default')).toBe(true);
    expect(isDesignPackKey('compact-dark-topbar')).toBe(true);
    expect(designPack('vanyre')?.layout).toBe('sidebar');
    expect(isDesignPackKey('vanyre')).toBe(true);
    expect(isDesignPackKey('nope')).toBe(false);
    expect(isDesignPackKey(1)).toBe(false);
    expect(isDesignPackKey(undefined)).toBe(false);
  });

  it('keeps the built-in packs immutable', () => {
    const pack = designPack('default') as DesignPack;
    expect(Object.isFrozen(BUILT_IN_DESIGN_PACKS)).toBe(true);
    expect(Object.isFrozen(pack.colors.light)).toBe(true);
    expect(() => {
      pack.colors.light.primary = '#000';
    }).toThrow(TypeError);
    expect(designPack('default')?.colors.light.primary).toBe('oklch(0.205 0 0)');
  });

  // The owner's pack `vanyre` comes first since 19 December 2026; the title stays as the
  // test-count baseline (tools/test/count-baseline.json) names it.
  it('lists default first, then by key', () => {
    expect(designPackList()).toEqual([
      { key: 'vanyre', nameKey: 'common:design.packs.vanyre' },
      { key: 'default', nameKey: 'common:design.packs.default' },
      { key: 'compact-dark-topbar', nameKey: 'common:design.packs.compact-dark-topbar' },
    ]);
  });

  it('keeps the default pack equal to the stylesheet colours of today', () => {
    const css = readFileSync(new URL('../../../ui/src/styles.css', import.meta.url), 'utf8');
    const block = (selector: string) => {
      const start = css.indexOf(`${selector} {`);
      const body = css.slice(start, css.indexOf('}', start));
      return Object.fromEntries(
        [...body.matchAll(/--([a-z0-9-]+): ([^;]+);/g)].map((m) => [m[1], m[2]]),
      );
    };
    const pack = designPack('default');
    for (const [mode, selector] of [
      ['light', ':root'],
      ['dark', '.dark'],
    ] as const) {
      for (const [token, value] of Object.entries(block(selector))) {
        if (token === 'radius') expect(pack?.radius).toBe(value);
        else if (token.startsWith('design-shadow-')) {
          // The run-time shadow variables (TDSNS02) hold the pack's shadows, not colours.
          const size = token.slice('design-shadow-'.length) as 'sm';
          expect(pack?.shadows[size], `${mode} ${token}`).toBe(value);
        } else expect(pack?.colors[mode][token as 'primary'], `${mode} ${token}`).toBe(value);
      }
    }
  });
});
