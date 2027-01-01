// @vitest-environment node
// The list of `catalog.ts` against what the built code asks for (QU23.3): a real build of the
// portal, and in the source of every module that is left in it each key of the catalog it names. A
// text the catalog has and the portal's own file has not would stand on the screen as its key.
import { readFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { build } from 'vite';
import { beforeAll, describe, expect, it } from 'vitest';
import { FEATURES } from '../../../packages/api-contract/src';
import { cutCatalog, PORTAL_CATALOG } from '../catalog';

const root = join(import.meta.dirname, '..');
const repo = join(root, '..', '..');

type Texts = { [key: string]: string | Texts };
const full = JSON.parse(readFileSync(join(repo, 'packages/i18n/locales/en.json'), 'utf8')) as Texts;
const cut = cutCatalog(full) as Texts;

const PLURALS = ['', '_one', '_other'];

/** What stands under `path`; a path that ends with a dot, of a key made at run time, is a group. */
function has(texts: Texts, namespace: string, path: string): boolean {
  const names = [namespace, ...path.replace(/\.$/, '').split('.')];
  const last = names.pop() as string;
  let at: string | Texts | undefined = texts;
  for (const name of names) at = typeof at === 'object' ? at[name] : undefined;
  return typeof at === 'object' && PLURALS.some((end) => Object.hasOwn(at, last + end));
}

/** The keys a source names: `t('empty')`, `'files.gone'`, `'money:currency'`, and of a key that is
 * put together (`t(`list.system.${name}`)`) the group. */
function keysOf(source: string): { namespaces: string[]; path: string }[] {
  const own = [...source.matchAll(/useTranslation\(\s*(\[[^\]]*\]|'[^']*')/g)].flatMap((m) =>
    [...(m[1] ?? '').matchAll(/'([^']+)'/g)].map((n) => n[1] as string),
  );
  const named = /(\bt\(\s*)?['"`](?:([a-zA-Z]+):)?([a-zA-Z_]+(?:\.[a-zA-Z_]+)*\.?)(?:['"`]|\$\{)/g;
  return [...source.matchAll(named)]
    .filter(([, call, namespace, path]) => call || namespace || path?.includes('.'))
    .map(([, , namespace, path]) => ({
      namespaces: namespace ? [namespace] : own,
      path: path as string,
    }));
}

/** What the built modules name and no portal ever shows, with the reason. */
const NEVER: Readonly<Record<string, string>> = {
  'offlineQueue:': 'offline use needs a device grant, which only a member has',
  'offline:': 'offline use needs a device grant, which only a member has',
  'shell:modules.': "entries of the modules (`me.shell`) are a member's",
  'shell:settings.': "entries of the settings (`me.shell`) are a member's",
  'records:pdf.':
    'the PDF of a page needs `records.pdf`, a key no portal is told of (`portalFeaturesOf`)',
  'limits:quota.': "the import of a file, which says it, is a member's",
  'formula:fn.': 'the names of the functions are for who writes a formula',
};

/** Every text of `texts`, by its path without the ending of a plural. */
const pathsOf = (texts: Texts, above = ''): string[] =>
  Object.entries(texts).flatMap(([name, entry]) =>
    typeof entry === 'string'
      ? [`${above}${name}`.replace(/_(?:one|other)$/, '')]
      : pathsOf(entry, `${above}${name}.`),
  );

/** The names of a block's settings, which only the builder shows; `cutCatalog` leaves them out. */
const OF_SETTINGS = /^records:\w+\.settings\./;

describe('the texts of the built portal', () => {
  let modules: string[] = [];
  /** The files as anybody can load them, by name. */
  const files: Record<string, string> = {};

  beforeAll(async () => {
    const result = await build({
      root,
      configFile: join(root, 'vite.config.ts'),
      logLevel: 'silent',
      build: { write: false, minify: false },
    });
    const { output } = result as {
      output: {
        fileName: string;
        code?: string;
        source?: string | Uint8Array;
        map?: unknown;
        moduleIds?: string[];
      }[];
    };
    for (const file of output) {
      files[file.fileName] = file.code ?? Buffer.from(file.source ?? '').toString();
      if (file.map) files[`${file.fileName}.map`] = 'a map';
    }
    modules = [...new Set(output.flatMap((file) => file.moduleIds ?? []))]
      .map((id) => id.replace(/^\0/, '').replace(/\?.*$/, ''))
      .filter((id) => id.startsWith(repo) && !id.includes('/node_modules/'))
      .filter((id) => /\.tsx?$/.test(id));
  }, 120_000);

  it('are all in its catalog file', () => {
    expect(modules.length).toBeGreaterThan(100);
    const missing = modules.flatMap((id) =>
      keysOf(readFileSync(id, 'utf8')).flatMap(({ namespaces, path }) =>
        namespaces
          .filter((namespace) => has(full, namespace, path) && !has(cut, namespace, path))
          .map((namespace) => `${namespace}:${path} (${relative(repo, id)})`),
      ),
    );
    const never = Object.keys(NEVER);
    expect(
      missing.filter(
        (line) => !OF_SETTINGS.test(line) && !never.some((start) => line.startsWith(start)),
      ),
    ).toEqual([]);
    // Each exception is still needed.
    expect(never.filter((start) => !missing.some((line) => line.startsWith(start)))).toEqual([]);
  });

  // The files are open to anybody, signed in or not (TUI23S19).
  it('are beside no text of a member, no mark of the staff, no feature described and no source', () => {
    const all = Object.values(files).join('\n');
    expect(all).toContain('erp.portal.link');
    expect(Object.keys(files).filter((name) => /\.(?:map|tsx?|md|env)$/.test(name))).toEqual([]);
    expect(all).not.toMatch(/sourceMappingURL|sourcesContent/);
    expect(all).not.toMatch(/STAFF_(?:ONLY|WORKSPACE)/);
    const texts = (entry: string | Texts): string[] =>
      typeof entry === 'string' ? [entry] : Object.values(entry).flatMap(texts);
    const own = texts(cut).join('\n');
    const isThere = (text: string) => all.includes(JSON.stringify(text).slice(1, -1));
    // The whole sentences: a shorter text may be one of the portal by chance.
    const ofMembers = texts(full).filter((text) => text.length > 60 && !own.includes(text));
    expect(ofMembers.length).toBeGreaterThan(1000);
    expect(ofMembers.filter(isThere)).toEqual([]);
    expect(isThere((cut as { portal: { refused: Texts } }).portal.refused.readOnly as string)).toBe(
      true,
    );
    const described = Object.values(FEATURES).map(({ description }) => description);
    expect(described.length).toBeGreaterThan(20);
    expect(described.filter(isThere)).toEqual([]);
  }, 30_000);

  it('are all that is in it: a built module names something of each entry of the list', () => {
    // Loosely, for a key may stand in a condition or a table: the last names of its path, in quotes.
    const sources = modules.map((id) => readFileSync(id, 'utf8')).join('\n');
    const quoted = new Set(
      [...sources.matchAll(/['"`]((?:[a-zA-Z]+:)?[a-zA-Z_.]+)(?:['"`]|\$\{)/g)].map((m) => m[1]),
    );
    const isNamed = (path: string): boolean => {
      const [namespace, ...names] = path.split('.');
      const key = names.join('.');
      // Whole, or up to a dot when its end is made at run time.
      const forms = names.map((_, i) => (i === 0 ? key : `${names.slice(0, i).join('.')}.`));
      return forms.some((form) => quoted.has(form) || quoted.has(`${namespace}:${form}`));
    };
    const unasked = PORTAL_CATALOG.filter((name) => {
      const texts = pathsOf(cutCatalog(full, [name]) as Texts);
      return !texts.some(isNamed);
    });
    expect(unasked).toEqual([]);
    const own = pathsOf(cut).filter((path) => /^(?:portal|common)\./.test(path));
    expect(own.filter((path) => !isNamed(path))).toEqual([]);
  });
});
