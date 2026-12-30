// The catalog file of the portal's build (QU23.3) holds the texts of `catalog.ts` and nothing else,
// in English and the test language; the page itself is kept from search engines, has no manifest,
// and runs nothing before the module that takes a link's token out of the address.
import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { cutCatalog, PORTAL_CATALOG } from '../catalog';
import { locales } from '../vite.config';

type Texts = Record<string, Record<string, unknown>>;
const full = (lang: string): Texts =>
  JSON.parse(readFileSync(`packages/i18n/locales/${lang}.json`, 'utf8'));

/** The files the plug-in puts into a build, by name. */
function built(): Map<string, Texts> {
  const files = new Map<string, Texts>();
  const { generateBundle } = locales() as unknown as { generateBundle(): void };
  generateBundle.call({
    emitFile: ({ fileName, source }: { fileName: string; source: string }) =>
      files.set(fileName, JSON.parse(source)),
  } as never);
  return files;
}

describe('the catalog file of the build', () => {
  const files = built();

  it('is there for English and the test language alone', () => {
    expect([...files.keys()].sort()).toEqual(['locales/ar-XB.json', 'locales/en.json']);
  });

  it.each(['en', 'ar-XB'])('%s holds what the list names, and nothing else', (lang) => {
    const texts = files.get(`locales/${lang}.json`) as Texts;
    expect(Object.keys(texts).sort()).toEqual([
      'common',
      'formula',
      'limits',
      'money',
      'portal',
      'records',
      'shell',
      'workflows',
    ]);
    for (const other of ['admin', 'builder', 'assistant', 'sharing', 'billing', 'connectors'])
      expect(texts).not.toHaveProperty(other);
    expect(texts.portal).toEqual(full(lang).portal);
    for (const namespace of [
      'common',
      'limits',
      'shell',
      'records',
      'money',
      'formula',
      'workflows',
    ])
      expect(Object.keys(texts[namespace] ?? {}).sort()).toEqual(
        PORTAL_CATALOG.filter((name) => name.startsWith(`${namespace}.`))
          .map((name) => name.split('.')[1])
          .sort(),
      );
    // One text of a group brings that text alone, and nothing names the settings of a block.
    const { waiting, ...others } = (full(lang).shell?.navigation ?? {}) as Texts[string];
    expect(texts.shell?.navigation).toEqual({ waiting });
    expect(others).not.toEqual({});
    expect(full(lang).records?.list).toHaveProperty('settings');
    expect(JSON.stringify(texts)).not.toContain('"settings":{');
  });

  it('refuses a name that is not in the catalog', () => {
    const all = { a: { b: 'x' } };
    expect(cutCatalog(all, ['a.b'])).toEqual({ a: { b: 'x' } });
    for (const name of ['c', 'a.c', 'toString'])
      expect(() => cutCatalog(all, [name]), name).toThrow(`no texts under "${name}"`);
    expect(() => cutCatalog(all, ['a.b.c'])).toThrow('goes on after a text');
  });

  it('takes one text, two of a group, and no settings of a block', () => {
    const all = {
      a: { b: { c: 'x', d: 'y', e: 'z' }, f: { settings: { g: 'v' }, settingsOf: 'w' } },
    };
    expect(cutCatalog(all, ['a.b.c', 'a.b.e', 'a.f'])).toEqual({
      a: { b: { c: 'x', e: 'z' }, f: { settingsOf: 'w' } },
    });
    // The catalog it was cut from is as it was.
    expect(all.a.f.settings).toEqual({ g: 'v' });
  });
});

describe('the page', () => {
  it('is kept from search engines and has no manifest', () => {
    const html = readFileSync('apps/portal/index.html', 'utf8');
    expect(html).toContain('<meta name="robots" content="noindex, nofollow" />');
    expect(html).toContain('viewport-fit=cover');
    expect(html).not.toContain('manifest');
  });

  it('runs nothing before `link-token`', () => {
    const imports = readFileSync('apps/portal/src/main.tsx', 'utf8').split('\n');
    expect(imports[0]).toBe("import './link-token';");
    expect(readFileSync('apps/portal/src/link-token.ts', 'utf8')).not.toMatch(/^\s*import\b/m);
  });
});
