// @vitest-environment node
// The rules every page that ships with the app is held to: over the files of src/pages, and over a
// made-up file that shows each fault is found, with the sentence that says where and what to do.
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { type AnyBlockDefinition, type BlockRegistry, createRegistry } from '@erp/blocks';
import { registerStandardBlocks } from '@erp/blocks/standard';
import type { CatalogueEntry } from '@erp/module-registry/catalogue';
import { describe, expect, it } from 'vitest';
import catalogueJson from '../../../packages/module-registry/src/catalogue.json' with {
  type: 'json',
};
import { mainVersionOf } from '../../../tools/checks/main-version.mjs';
import { STANDARD_PAGES } from '../src/pages/index.ts';
import {
  FOLDER,
  type MainVersion,
  pageFaults,
  type ShippedPages,
} from './fixtures/pages/faults.ts';

const root = join(import.meta.dirname, '../../..');
const fixtures = join(import.meta.dirname, 'fixtures/pages');
const readJson = (path: string) => JSON.parse(readFileSync(path, 'utf8'));

const en = readJson(join(root, 'packages/i18n/locales/en.json'));
const locales: ShippedPages['locales'] = Object.fromEntries(
  readdirSync(join(root, 'packages/i18n/locales')).map((f) => [
    f.replace('.json', ''),
    readJson(join(root, 'packages/i18n/locales', f)),
  ]),
);
const catalogue = catalogueJson as unknown as CatalogueEntry[];

const standard = () => {
  const blocks = createRegistry();
  registerStandardBlocks(blocks);
  return blocks;
};
const mainOf =
  (at: string) =>
  (file: string): MainVersion =>
    mainVersionOf(at, `${FOLDER}/${file}`) as MainVersion;

describe('the pages that ship with the app', () => {
  it('have no fault', async () => {
    const folder = join(root, FOLDER);
    const files = Object.fromEntries(
      readdirSync(folder, { withFileTypes: true })
        .filter((entry) => !['index.ts', 'ids.json'].includes(entry.name))
        .map((entry) => [
          entry.name,
          entry.isFile() ? readFileSync(join(folder, entry.name), 'utf8') : '',
        ]),
    );
    const listed = Object.fromEntries(
      await Promise.all(
        Object.entries(STANDARD_PAGES).map(async ([name, load]) => [
          name,
          await load().then(
            (module) => module.default,
            (error: unknown) => error,
          ),
        ]),
      ),
    );
    const { faults, notes } = pageFaults({
      files,
      listed,
      ids: readFileSync(join(folder, 'ids.json'), 'utf8'),
      onMain: mainOf(root),
      texts: en,
      locales,
      blocks: standard(),
      catalogue,
    });
    for (const note of notes) console.warn(note);
    expect(faults).toEqual([]);
  });
});

// ---------- the made-up file ----------

// biome-ignore lint/suspicious/noExplicitAny: a test writes what no type of a page allows
type Loose = any;
const FILE = `${FOLDER}/made_up.json`;
const good = () => readJson(join(fixtures, 'made_up.json')) as Loose;
const goodIds = () => readJson(join(fixtures, 'made_up.ids.json')) as string[];
const words = () => readJson(join(fixtures, 'made_up.en.json'));

/** Blocks the standard set does not have yet, which name views and operations (design 4.8). */
function withNaming(): BlockRegistry {
  const blocks = standard();
  // Takes any settings but `refused`, as they are: the package has no schema library of its own.
  const made = {
    version: 2,
    settings: {
      safeParse: (data: Loose) =>
        data.refused
          ? { success: false, error: { issues: [{ path: ['refused'], message: 'made up' }] } }
          : { success: true, data },
    },
    migrate: (settings: Loose) => {
      if (settings.broken) throw new Error('broken');
      return settings;
    },
    events: ['press'],
    slots: ['side'],
  } as unknown as AnyBlockDefinition;
  return {
    ...blocks,
    get: (type) => (type === 'rows' || type === 'lines' ? { ...made, type } : blocks.get(type)),
  };
}

const retired: CatalogueEntry[] = [
  { name: 'old.list', kind: 'rows', retired: true } as unknown as CatalogueEntry,
  { name: 'made.save', kind: 'operation' } as unknown as CatalogueEntry,
  {
    name: 'old',
    kind: 'settings',
    retired: true,
    settings: [],
  } as unknown as CatalogueEntry,
];

interface Made {
  file?: Loose;
  text?: string;
  files?: Record<string, string>;
  listed?: Record<string, unknown>;
  ids?: string[] | string;
  onMain?: ShippedPages['onMain'];
  texts?: Loose;
  locales?: ShippedPages['locales'];
}

/** The faults of the made-up file, changed by `made`. */
function check({ file = good(), ...made }: Made = {}) {
  const found = run(file, made);
  for (const fault of found.faults)
    expect(fault).toMatch(/^apps\/[^\n]+, at [^\n]+: [^\n]+; [^\n]+\.$/);
  return found;
}

function run(file: Loose, made: Omit<Made, 'file'>) {
  const ids = made.ids ?? goodIds();
  return pageFaults({
    files: made.files ?? { 'made_up.json': made.text ?? JSON.stringify(file) },
    listed: made.listed ?? { made_up: file },
    ids: typeof ids === 'string' ? ids : JSON.stringify(ids),
    onMain: made.onMain ?? (() => ({ state: 'absent' })),
    texts: made.texts ?? words(),
    locales: made.locales ?? locales,
    blocks: withNaming(),
    catalogue: [...catalogue, ...retired],
  });
}

/** The page with its parts by name. */
function parts(file: Loose) {
  const [page, side] = file.pages;
  const [words, form, button] = page.root.children;
  return { page, side, words, form, button };
}

/** A change of the good file, and the faults it must give. */
function wrong(change: (p: ReturnType<typeof parts>, file: Loose) => void) {
  const file = good();
  change(parts(file), file);
  return check({ file }).faults;
}
/** One sentence: the file, the place, what is wrong and, after a semicolon, what to do. */
const says = (place: string, what: string, path = FILE) =>
  expect.stringMatching(
    new RegExp(`^${escaped(path)}, at ${escaped(place)}: .*${escaped(what)}.*\\.$`),
  );
function escaped(text: string) {
  return text.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

const FORM = 'pages[0].root.children[1]';
const BUTTON = 'pages[0].root.children[2]';
const WORDS = 'pages[0].root.children[0]';
const STRANGE = '0190f200-0000-7000-8000-000000000999';

/** A block of the made-up types in place of the text block. */
const naming = (settings: unknown, more: Loose = {}, type = 'rows') =>
  wrong(({ words }) => {
    Object.assign(words, { type, v: 2, settings, ...more });
  });

describe('the made-up file', () => {
  it('has no fault as it is', () => {
    expect(check()).toEqual({ faults: [], notes: [] });
  });

  it('that is no JSON', () => {
    expect(check({ text: '{ nope' }).faults).toContainEqual(says('the top', 'no JSON'));
  });

  it('with a name that is no page name, or not its own', () => {
    const file = good();
    const bad = check({
      files: { 'Made-Up.json': JSON.stringify(file) },
      listed: { 'Made-Up': file },
    }).faults;
    const path = `${FOLDER}/Made-Up.json`;
    expect(bad).toContainEqual(says('the file name', 'a page name is', path));
    expect(bad).toContainEqual(says('name', "the file's name", path));
    expect(wrong((_, f) => Object.assign(f, { name: 'other' }))).toEqual([
      says('name', 'write "made_up"'),
    ]);
  });

  it('that index.ts does not list, or lists wrongly, and a line without a file', () => {
    expect(check({ listed: {} }).faults).toEqual([says('the file name', 'no line for')]);
    expect(check({ listed: { made_up: {} } }).faults).toEqual([
      says('the file name', 'does not load this file'),
    ]);
    expect(check({ listed: { made_up: good(), gone: {} } }).faults).toEqual([
      says('the line "gone"', 'there is no gone.json', `${FOLDER}/index.ts`),
    ]);
    expect(check({ files: { 'notes.md': '' }, listed: {}, ids: [] }).faults).toEqual([
      says('the file name', 'move it', `${FOLDER}/notes.md`),
    ]);
  });

  it('with members a shipped page does not have', () => {
    expect(wrong((_, f) => Object.assign(f, { extra: 1 }))).toEqual([
      says('extra', 'take this member out'),
    ]);
    expect(wrong(({ page }) => Object.assign(page, { roles: ['x'] }))).toContainEqual(
      says('pages[0].roles', 'take this member out'),
    );
    expect(wrong(({ words }) => Object.assign(words, { roles: ['x'] }))).toContainEqual(
      says(`${WORDS}.roles`, 'take "roles" out'),
    );
    expect(wrong((_, f) => Object.assign(f, { pages: [] }))).toContainEqual(
      says('pages', 'there is no page'),
    );
  });

  it('with an id twice, also over two files', () => {
    expect(wrong(({ words, page }) => Object.assign(words, { id: page.root.id }))).toContainEqual(
      says(`${WORDS}.id`, 'is used at'),
    );
    const other = good();
    other.name = 'other';
    const { faults } = check({
      files: { 'made_up.json': JSON.stringify(good()), 'other.json': JSON.stringify(other) },
      listed: { made_up: good(), other },
      ids: [...goodIds(), 'other'],
    });
    expect(faults).toContainEqual(says('pages[0].id', 'is used at', `${FOLDER}/other.json`));
  });

  it('with an id that newId() did not make', () => {
    expect(wrong(({ words }) => Object.assign(words, { id: 'words-1' }))).toContainEqual(
      says(`${WORDS}.id`, 'no id that newId() made'),
    );
    const v4 = '3f1c1a52-9b1e-4c55-8a6e-2d0a9f7b1c33';
    expect(wrong(({ words }) => Object.assign(words, { id: v4 }))).toContainEqual(
      says(`${WORDS}.id`, 'newId()'),
    );
  });

  it('with an id or a name that ids.json lacks', () => {
    const [name, first, ...rest] = goodIds() as [string, string, ...string[]];
    expect(check({ ids: [name, ...rest] }).faults).toEqual([
      says('pages[0].id', `ids.json lacks ${first}`),
    ]);
    expect(check({ ids: [first, ...rest] }).faults).toEqual([
      says('the file name', 'ids.json lacks "made_up"'),
    ]);
    expect(check({ ids: '{}' }).faults).toContainEqual(
      says('the list', 'no list of texts', `${FOLDER}/ids.json`),
    );
  });

  it('whose file is gone though its name is listed', () => {
    expect(check({ files: {}, listed: {} }).faults).toEqual([
      says('the list', 'there is no made_up.json', `${FOLDER}/ids.json`),
    ]);
  });

  it('with a list of ids of main that holds one more: the test names it', () => {
    const main = mainOf(join(fixtures, 'with_main'));
    const gone = (readJson(join(fixtures, 'with_main/main', FOLDER, 'ids.json')) as string[]).at(
      -1,
    ) as string;
    expect(check({ onMain: main })).toEqual({
      faults: [says('the list', `"${gone}" is on main and gone here`, `${FOLDER}/ids.json`)],
      notes: [],
    });
  });

  it('with another id than main for a page', () => {
    const main = mainOf(join(fixtures, 'with_main'));
    const file = good();
    const before = file.pages[0].id;
    file.pages[0].id = '0190f200-0000-7000-8000-000000000001';
    const ids = [
      ...readJson(join(fixtures, 'with_main/main', FOLDER, 'ids.json')),
      file.pages[0].id,
    ];
    expect(check({ file, ids, onMain: main }).faults).toEqual([
      says('pages', `the page ${before} that main has is gone`),
    ]);
  });

  it('where main cannot be read: says so and passes', () => {
    const found = check({ onMain: mainOf(fixtures) });
    expect(found.faults).toEqual([]);
    expect(found.notes[0]).toBe(
      `${FOLDER}/ids.json was not compared with main: the root is not a repository's top folder.`,
    );
  });

  it('with a text key that has no English text, or too long a one, or a hole', () => {
    expect(wrong(({ words }) => (words.settings.text = { key: 'made_up:nothing' }))).toEqual([
      says(`${WORDS}.settings.text`, 'has no English text'),
    ]);
    expect(wrong(({ page }) => (page.title = { key: 'made_up:side' }))).toEqual([
      says('pages[0].title', 'has no English text'),
    ]);
    expect(wrong(({ words }) => (words.settings.text = { key: 'made_up:a b' }))).toContainEqual(
      says(`${WORDS}.settings.text`, 'is no text key'),
    );
    for (const [text, what] of [
      ['x'.repeat(201), 'over 200 characters'],
      ['Hello {{name}}', '{{…}}'],
    ] as const) {
      const texts = words();
      texts.made_up.open = text;
      expect(check({ texts }).faults).toEqual([says(`${BUTTON}.settings.label`, what)]);
    }
    const texts = words();
    texts.made_up.open = 'é'.repeat(200);
    expect(check({ texts }).faults).toEqual([]);
  });

  it('with a text that another language has too long or empty: the page would not open there', () => {
    for (const text of ['x'.repeat(201), '']) {
      const more = { en: words(), de: { made_up: { open: text } } };
      expect(check({ locales: more }).faults).toEqual([
        says(`${BUTTON}.settings.label`, '"made_up:open" in de.json is empty or over 200'),
      ]);
    }
    const fits = { en: words(), de: { made_up: { open: 'x'.repeat(200) } } };
    expect(check({ locales: fits }).faults).toEqual([]);
  });

  it('with a map of languages written out', () => {
    for (const map of [{ en: 'Open' }, { de: 'Auf' }, { en: 'Open', 'ar-XB': 'x' }])
      expect(wrong(({ button }) => (button.settings.label = map))).toContainEqual(
        says(`${BUTTON}.settings.label`, 'written out'),
      );
  });

  it('that the page format refuses: the place of the block', () => {
    expect(wrong(({ words }) => Object.assign(words, { extra: 1 }))).toEqual([
      says(WORDS, 'invalid_shape'),
    ]);
    expect(wrong(({ words }) => Object.assign(words, { visibleWhen: {} }))).toEqual([
      says(WORDS, 'invalid_condition'),
    ]);
    for (const lists of [{ children: {} }, { children: [], slots: {} }])
      expect(wrong(({ words }) => Object.assign(words, lists))).toEqual([
        says(WORDS, 'invalid_shape'),
      ]);
    expect(wrong(({ page }) => delete page.vars)).toEqual([says('pages[0]', 'invalid_shape')]);
    expect(wrong(({ page }) => page.root.children.push(null))).toContainEqual(
      says('pages[0].root.children[3]', 'no block'),
    );
  });

  it('with a block that is no standard one, or of a later version', () => {
    expect(wrong(({ words }) => (words.type = 'fancy'))).toEqual([
      says(`${WORDS}.type`, '"fancy" is no standard block'),
    ]);
    expect(wrong(({ words }) => (words.v = 2))).toEqual([says(`${WORDS}.v`, 'version 1 only')]);
    expect(naming({ broken: true }, { v: 1 })).toEqual([
      says(`${WORDS}.settings`, 'cannot read settings of version 1'),
    ]);
    // Brought up to date without an error, and still nothing the block accepts.
    expect(naming({ refused: true }, { v: 1 })).toEqual([
      says(`${WORDS}.settings.refused`, 'refuses this (made up)'),
    ]);
  });

  it('with settings the block refuses or drops', () => {
    expect(wrong(({ button }) => (button.settings.style = 'loud'))).toEqual([
      says(`${BUTTON}.settings.style`, 'refuses this'),
    ]);
    expect(wrong(({ button }) => (button.settings.styel = 'outline'))).toEqual([
      says(`${BUTTON}.settings.styel`, 'no such setting'),
    ]);
  });

  it('with an event, children or a slot the block does not have', () => {
    expect(
      wrong(({ button }) => {
        button.on = { press: button.on.click };
      }),
    ).toEqual([says(`${BUTTON}.on.press`, 'never fires "press"')]);
    expect(
      wrong(({ button, words }) => {
        button.children = [words.children?.[0] ?? { ...words, id: STRANGE }];
      }),
    ).toContainEqual(says(`${BUTTON}.children`, 'draws no children'));
    expect(
      wrong(({ words }) => {
        words.slots = { side: [] };
      }),
    ).toEqual([says(`${WORDS}.slots.side`, 'no such slot')]);
    expect(naming({}, { slots: { side: [] } })).toEqual([]);
  });

  it('with a view or an operation that is not in the catalogue, or retired', () => {
    expect(naming({ source: { view: 'audit.entries' } })).toEqual([]);
    expect(naming({ operation: 'made.save', source: { save: 'made.save' } })).toEqual([]);
    expect(naming({ source: { view: 'audit.nothing' } })).toEqual([
      says(`${WORDS}.settings.source.view`, 'there is no view "audit.nothing"'),
    ]);
    expect(naming({ source: { view: 'old.list' } })).toEqual([
      says(`${WORDS}.settings.source.view`, 'is retired'),
    ]);
    expect(naming({ add: { from: { view: 'shell' } } })).toEqual([
      says(`${WORDS}.settings.add.from.view`, 'there is no view'),
    ]);
    expect(naming({ operation: 'audit.entries' })).toEqual([
      says(`${WORDS}.settings.operation`, 'there is no operation'),
    ]);
    expect(naming({ source: { save: 'made.gone' } })).toEqual([
      says(`${WORDS}.settings.source.save`, 'there is no operation'),
    ]);
    expect(naming({ check: 'made.gone', totals: 'old.list' }, {}, 'lines')).toEqual([
      says(`${WORDS}.settings.check`, 'there is no view'),
      says(`${WORDS}.settings.totals`, 'is retired'),
    ]);
  });

  it('with a module or a setting that is not in the catalogue, or retired', () => {
    const settings = (more: Loose) => wrong(({ form }) => Object.assign(form.settings, more));
    expect(settings({ module: { value: 'shell' }, keys: ['modules.locked'] })).toEqual([]);
    expect(settings({ module: { value: 'nothing' } })).toEqual([
      says(`${FORM}.settings.module`, 'there is no module "nothing"'),
    ]);
    expect(settings({ module: { value: 'old' } })).toEqual([
      says(`${FORM}.settings.module`, 'are retired'),
    ]);
    expect(settings({ module: { value: 'shell' }, keys: ['nope'] })).toEqual([
      says(`${FORM}.settings.keys[0]`, 'has no setting "nope"'),
    ]);
    expect(settings({ module: { value: 'shell' }, params: { entity: { value: 'a' } } })).toEqual([
      says(`${FORM}.settings.params`, 'take no "entity"'),
    ]);
  });

  it('with an action that opens what is not in the file', () => {
    const open = (action: Loose) => wrong(({ button }) => (button.on.click = action));
    expect(open({ do: 'openModal', pageId: STRANGE })).toEqual([
      says(`${BUTTON}.on.click.pageId`, 'is no page of this file'),
    ]);
    expect(
      wrong(({ button, side }) => (button.on.click = { do: 'openPage', pageId: side.id })),
    ).toEqual([says(`${BUTTON}.on.click`, '"openPage" does not reach')]);
    expect(open({ do: 'runWorkflow', workflowId: STRANGE })).toContainEqual(
      says(`${BUTTON}.on.click`, 'of one tenant'),
    );
  });

  it('with such an action after an operation (design 4.4, `then`)', () => {
    const after = (then: Loose) =>
      wrong(({ button }) => {
        button.on.click = { do: 'runOperation', operation: 'made.save', then };
      });
    // The page format does not know this action yet and says so; that is not asked here.
    const strange = after({ do: 'openDrawer', pageId: STRANGE });
    expect(strange).toContainEqual(
      says(`${BUTTON}.on.click.then.pageId`, 'is no page of this file'),
    );
    expect(strange).not.toContainEqual(expect.stringContaining('an id of a tenant'));
    expect(after({ do: 'openPage', pageId: good().pages[1].id })).toContainEqual(
      says(`${BUTTON}.on.click.then`, '"openPage" does not reach'),
    );
  });

  it('with an action that gives a drawer what the drawer does not declare', () => {
    const give = (name: string) =>
      wrong(({ button, side }) => {
        side.params = [{ name: 'module', type: 'text' }];
        button.on.click.params = { [name]: { value: 'shell' } };
      });
    expect(give('module')).toEqual([]);
    expect(give('modul')).toEqual([says(`${BUTTON}.on.click.params.modul`, 'declares no "modul"')]);
  });

  it("with an id of a tenant or a template, also as a member's name or inside a text", () => {
    expect(naming({ typeId: STRANGE })).toEqual([
      says(`${WORDS}.settings.typeId`, `${STRANGE} is no page or block of this file`),
    ]);
    expect(naming({ values: { [STRANGE]: 1 } })).toEqual([
      says(`${WORDS}.settings.values`, STRANGE),
    ]);
    expect(naming({ href: `/records/${STRANGE}` })).toEqual([
      says(`${WORDS}.settings.href`, STRANGE),
    ]);
  });

  it('that reads a variable the page does not declare', () => {
    expect(wrong(({ form }) => (form.settings.module = { var: 'page.modul' }))).toEqual([
      says(`${FORM}.settings.module.var`, 'declares no "modul"'),
    ]);
    expect(wrong(({ form }) => (form.settings.module = { var: 'vars.module' }))).toEqual([
      says(`${FORM}.settings.module.var`, 'add it to "vars"'),
    ]);
  });
});
