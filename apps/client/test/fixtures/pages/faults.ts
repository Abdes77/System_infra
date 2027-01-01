// The rules every page file of the app is held to (design part 60, 4.7). A fault is one sentence
// that names the file, the place in it and what to do. No rule names a page: a new page needs its
// file, its texts, its line in index.ts and its name and ids in ids.json, and no change here.
import { isDeepStrictEqual } from 'node:util';
import type { BlockRegistry } from '@erp/blocks';
import {
  CONFIG_SCHEMA_VERSION,
  ConfigFormatError,
  LANGUAGE_PATTERN,
  parseConfigDoc,
} from '@erp/config';
import type { CatalogueEntry, CatalogueSettings } from '@erp/module-registry/catalogue';
import { pagesOf } from '../../../../../packages/runtime/src/standard/file.ts';

export const FOLDER = 'apps/client/src/pages';
export const IDS_FILE = `${FOLDER}/ids.json`;

/** As `mainVersionOf` of tools/checks/main-version.mjs answers. */
export type MainVersion =
  | { state: 'present'; text: string }
  | { state: 'absent' }
  | { state: 'unknown'; why: string };

export interface ShippedPages {
  /** Every file of the folder but index.ts and ids.json: its name and its text. */
  files: Readonly<Record<string, string>>;
  /** By page name, what the line of index.ts loads; an `Error` when the import fails. */
  listed: Readonly<Record<string, unknown>>;
  /** The text of ids.json. */
  ids: string;
  /** A file of the folder as main has it. */
  onMain: (file: string) => MainVersion;
  /** The catalog in English: namespace, then the texts. */
  texts: Readonly<Record<string, unknown>>;
  /** The catalog in every language it has, by language. */
  locales: Readonly<Record<string, ShippedPages['texts']>>;
  blocks: BlockRegistry;
  catalogue: readonly CatalogueEntry[];
}

export interface Found {
  faults: string[];
  /** What could not be checked, and why; no fault. */
  notes: string[];
}

const NAME = /^[a-z][a-z0-9_]{0,33}$/;
const TEXT_KEY = /^(\w+):([\w-]+(?:\.[\w-]+)*)$/;
/** What `newId()` makes: a UUID of version 7. */
const NEW_ID = /^[0-9a-f]{8}-[0-9a-f]{4}-7[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/;
const ANY_ID = /[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi;
const TEXT_MAX = 200;
const FILE_MEMBERS = ['name', 'pages'];
const PAGE_MEMBERS = ['id', 'key', 'title', 'params', 'vars', 'root'];
/** Members that hold words, where a map without English is still a written-out map. */
const WORDS = ['title', 'label', 'text', 'description', 'placeholder'];
/** A member name of an operand or of a text key, which looks like a language. */
const NOT_A_LANGUAGE = ['key', 'var'];

type Obj = Record<string, unknown>;
const isObject = (value: unknown): value is Obj =>
  typeof value === 'object' && value !== null && !Array.isArray(value);
const listOf = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
const textIn = (value: unknown): string | undefined =>
  typeof value === 'string' ? value : undefined;

/** Says one fault of a file: at a place, what is wrong and what to do. */
type Say = (place: string, wrong: string) => void;

interface Node {
  node: Obj;
  place: string;
}

/** Every block of a tree as far as it is one, with its place. */
function blocksOf(root: unknown, place: string, say: Say): Node[] {
  if (!isObject(root)) {
    say(place, 'this is no block; put a block with "id", "type", "v" and "settings" here');
    return [];
  }
  const below = [
    ...listOf(root.children).map((child, i) => [child, `${place}.children[${i}]`] as const),
    ...Object.entries(isObject(root.slots) ? root.slots : {}).flatMap(([slot, list]) =>
      listOf(list).map((child, i) => [child, `${place}.slots.${slot}[${i}]`] as const),
    ),
  ];
  return [{ node: root, place }, ...below.flatMap(([child, at]) => blocksOf(child, at, say))];
}

/** Calls `visit` for the value and everything in it, each with its place and its member name. */
function each(
  value: unknown,
  place: string,
  member: string,
  visit: (value: unknown, place: string, member: string) => void,
): void {
  visit(value, place, member);
  if (Array.isArray(value))
    value.forEach((item, i) => {
      each(item, `${place}[${i}]`, member, visit);
    });
  else if (isObject(value))
    for (const [name, inner] of Object.entries(value))
      each(inner, place ? `${place}.${name}` : name, name, visit);
}

/** The text of a key in the catalog of one language. */
function textAt(texts: ShippedPages['texts'], namespace: string, path: string) {
  let at: unknown = texts[namespace];
  for (const part of path.split('.'))
    at = isObject(at) && Object.hasOwn(at, part) ? at[part] : null;
  return textIn(at);
}

/** A copy with every text key as a map of languages, as the page is drawn. */
function withTexts(value: unknown, texts: ShippedPages['texts']): unknown {
  if (Array.isArray(value)) return value.map((item) => withTexts(item, texts));
  if (!isObject(value)) return value;
  const key = Object.keys(value).length === 1 ? textIn(value.key) : undefined;
  const [, namespace, path] = TEXT_KEY.exec(key ?? '') ?? [];
  // A missing text is a fault of its own: a stand-in keeps it from being said twice.
  if (namespace && path) return { en: textAt(texts, namespace, path)?.slice(0, TEXT_MAX) || '?' };
  return Object.fromEntries(
    Object.entries(value).map(([name, inner]) => [name, withTexts(inner, texts)]),
  );
}

/** Texts: every key has its English, and no map of languages is written out. */
function textFaults(file: unknown, input: ShippedPages, say: Say): void {
  each(file, '', '', (value, place, member) => {
    if (!isObject(value)) return;
    const members = Object.keys(value);
    const key = members.length === 1 ? textIn(value.key) : undefined;
    if (key?.includes(':')) {
      const [, namespace, path] = TEXT_KEY.exec(key) ?? [];
      if (!namespace || !path) {
        say(place, `"${key}" is no text key; write it as "<namespace>:<path>"`);
        return;
      }
      const en = textAt(input.texts, namespace, path);
      if (!en) say(place, `"${key}" has no English text; add it to packages/i18n/locales/en.json`);
      else if ([...en].length > TEXT_MAX)
        say(place, `the text of "${key}" is over ${TEXT_MAX} characters; shorten it in en.json`);
      else if (en.includes('{{'))
        say(
          place,
          `the text of "${key}" has a {{…}} that no page fills in; use a text without one`,
        );
      // The page is checked again in the language on screen: one text too long, and it never opens.
      for (const [language, texts] of Object.entries(input.locales)) {
        const own = language === 'en' ? undefined : textAt(texts, namespace, path);
        if (own !== undefined && (own === '' || [...own].length > TEXT_MAX))
          say(
            place,
            `the text of "${key}" in ${language}.json is empty or over ${TEXT_MAX} characters; ` +
              'correct it there, or shorten the English where that file is generated',
          );
      }
      return;
    }
    const map =
      members.length > 0 &&
      members.every(
        (name) =>
          LANGUAGE_PATTERN.test(name) &&
          !NOT_A_LANGUAGE.includes(name) &&
          typeof value[name] === 'string',
      ) &&
      ('en' in value ||
        WORDS.includes(member) ||
        members.every((name) => Object.hasOwn(input.locales, name)));
    if (map)
      say(
        place,
        'a map of languages is written out; put the texts in the catalog and write ' +
          '{ "key": "<namespace>:<path>" } here',
      );
  });
}

/** Ids of the file that are nobody's but a tenant's or a template's. */
function foreignIds(file: unknown, own: ReadonlySet<string>, say: Say): void {
  const look = (text: string, place: string) => {
    for (const [id] of text.matchAll(ANY_ID))
      if (!own.has(id))
        say(
          place,
          `${id} is no page or block of this file, and an id of a tenant or a template is not ` +
            'the same elsewhere; name it by a module, a view or a parameter of the page instead',
        );
  };
  each(file, '', '', (value, place) => {
    // Where an action opens a page, the rule of actions speaks.
    if (/\.on\.\w+(\.then)*\.pageId$/.test(place)) return;
    if (typeof value === 'string') look(value, place);
    else if (isObject(value)) for (const name of Object.keys(value)) look(name, place);
  });
}

/** What a block names of the catalogue: a view or an operation. */
function named(
  name: string,
  what: 'view' | 'operation',
  input: ShippedPages,
  place: string,
  say: Say,
): CatalogueEntry | undefined {
  const entry = input.catalogue.find(
    (e) =>
      e.name === name &&
      (what === 'operation' ? e.kind === 'operation' : e.kind === 'rows' || e.kind === 'one'),
  );
  if (!entry)
    say(place, `there is no ${what} "${name}" in the catalogue; use a name of catalogue.json`);
  else if (entry.retired)
    say(place, `the ${what} "${name}" is retired; use the one that replaces it`);
  return entry;
}

/** The module and the settings a `settings` block names. */
function moduleFaults(settings: Obj, input: ShippedPages, place: string, say: Say): void {
  // A module given by a variable of the page is known only when the page is opened.
  if (!isObject(settings.module) || !('value' in settings.module)) return;
  const name = textIn(settings.module.value);
  const entry = input.catalogue.find(
    (e): e is CatalogueSettings => e.kind === 'settings' && e.name === name,
  );
  const at = `${place}.module`;
  if (!entry) {
    say(
      at,
      `there is no module "${name}" with settings in the catalogue; use one of catalogue.json`,
    );
    return;
  }
  if (entry.retired) say(at, `the settings of "${name}" are retired; take the block out`);
  for (const [i, key] of listOf(settings.keys).entries())
    if (!entry.settings.some((s) => s.key === key))
      say(`${place}.keys[${i}]`, `"${name}" has no setting "${key}"; use a key of catalogue.json`);
  for (const param of Object.keys(isObject(settings.params) ? settings.params : {}))
    if (!Object.hasOwn(entry.params ?? {}, param))
      say(`${place}.params`, `the settings of "${name}" take no "${param}"; take it out`);
}

/** Views, operations, modules and settings a block names, in its settings and its actions. */
function nameFaults({ node, place }: Node, input: ShippedPages, say: Say): void {
  const settings = isObject(node.settings) ? node.settings : {};
  if (node.type === 'settings') moduleFaults(settings, input, `${place}.settings`, say);
  const check = (name: unknown, what: 'view' | 'operation', at: string) => {
    if (typeof name === 'string') named(name, what, input, at, say);
  };
  for (const member of ['settings', 'on'] as const)
    each(node[member], `${place}.${member}`, member, (value, at, name) => {
      if (name === 'operation') check(value, 'operation', at);
      if (!isObject(value)) return;
      if (name === 'source') {
        check(value.view, 'view', `${at}.view`);
        check(value.save, 'operation', `${at}.save`);
      }
      if (name === 'from') check(value.view, 'view', `${at}.view`);
    });
  if (node.type === 'lines')
    for (const member of ['check', 'totals'] as const)
      check(settings[member], 'view', `${place}.settings.${member}`);
}

/** The members `output` lacks that `input` has: the schema drops what it does not know. */
function dropped(input: unknown, output: unknown, place: string): string[] {
  if (Array.isArray(input) && Array.isArray(output))
    return input.flatMap((item, i) => dropped(item, output[i], `${place}[${i}]`));
  if (!isObject(input) || !isObject(output)) return [];
  return Object.entries(input).flatMap(([name, inner]) =>
    Object.hasOwn(output, name)
      ? dropped(inner, output[name], `${place}.${name}`)
      : [`${place}.${name}`],
  );
}

/** The block is a standard one, its settings parse, and what hangs on it is drawn and fires. */
function blockFaults({ node, place }: Node, input: ShippedPages, say: Say): void {
  if (node.roles !== undefined)
    say(`${place}.roles`, 'a shipped page has no roles of a company; take "roles" out');
  const type = textIn(node.type) ?? '';
  const def = input.blocks.get(type);
  if (!def) {
    say(`${place}.type`, `"${type}" is no standard block; use a type of @erp/blocks/standard`);
    return;
  }
  const version = typeof node.v === 'number' ? node.v : 0;
  if (version > def.version) {
    say(
      `${place}.v`,
      `the block ${type} has version ${def.version} only; write "v": ${def.version}`,
    );
    return;
  }
  const settings = withTexts(node.settings, input.texts);
  const at = `${place}.settings`;
  let parsed: unknown;
  // As `migrateNode` of @erp/blocks does: what is older is brought up to date, then checked too.
  let current: { settings: unknown } | undefined = { settings };
  if (version < def.version) {
    try {
      current = { settings: def.migrate(structuredClone(settings), version) };
    } catch {
      current = undefined;
      say(
        at,
        `the block ${type} cannot read settings of version ${version}; write those of version ` +
          `${def.version} and "v": ${def.version}`,
      );
    }
  }
  if (current) {
    const result = def.settings.safeParse(current.settings);
    if (result.success) {
      parsed = result.data;
      for (const path of dropped(current.settings, parsed, at))
        say(path, `the block ${type} has no such setting and drops it; take it out or rename it`);
    } else {
      for (const issue of result.error.issues.slice(0, 3))
        say(
          [at, ...issue.path.map(String)].join('.'),
          `the block ${type} refuses this (${issue.message.replace(/\.$/, '')}); correct it`,
        );
    }
  }
  // Events may come from the settings (design 4.5, `eventsOf`).
  const more = (def as { eventsOf?: (s: unknown) => readonly string[] }).eventsOf;
  const events = [...(def.events ?? []), ...(parsed && more ? more(parsed) : [])];
  for (const event of Object.keys(isObject(node.on) ? node.on : {}))
    if (!events.includes(event))
      say(
        `${place}.on.${event}`,
        `the block ${type} never fires "${event}"; use one of: ${events.join(', ') || 'none'}`,
      );
  if (listOf(node.children).length > 0 && def.slots !== 'children')
    say(`${place}.children`, `the block ${type} draws no children; move them beside it`);
  // The slots of tabs are named by its settings, one for each tab.
  const tabs = isObject(node.settings) ? listOf(node.settings.tabs) : [];
  const slots = Array.isArray(def.slots)
    ? def.slots
    : tabs.map((tab) => (isObject(tab) ? tab.id : undefined));
  for (const slot of Object.keys(isObject(node.slots) ? node.slots : {}))
    if (!slots.includes(slot))
      say(`${place}.slots.${slot}`, `the block ${type} draws no such slot; move its blocks`);
}

/** The actions of a block, each with its place; also the one that follows another (`then`). */
function actionsOf({ node, place }: Node): { action: Obj; at: string }[] {
  const from = (action: unknown, at: string): { action: Obj; at: string }[] =>
    isObject(action) ? [{ action, at }, ...from(action.then, `${at}.then`)] : [];
  return Object.entries(isObject(node.on) ? node.on : {}).flatMap(([event, action]) =>
    from(action, `${place}.on.${event}`),
  );
}

/** An action opens only a drawer or dialog of the file, and no action names what a tenant has. */
function actionFaults(block: Node, pages: ReadonlyMap<unknown, Obj>, say: Say): void {
  for (const { action, at } of actionsOf(block)) {
    if (action.do === 'openPage')
      say(at, '"openPage" does not reach a page of a file; use "openDrawer" or "openModal"');
    else if (action.do === 'openDrawer' || action.do === 'openModal') {
      const opened = pages.get(action.pageId);
      if (!opened) {
        say(
          `${at}.pageId`,
          `${action.pageId} is no page of this file; add the drawer or dialog to "pages"`,
        );
        continue;
      }
      const params = listOf(opened.params).map((x) => (isObject(x) ? x.name : undefined));
      for (const name of Object.keys(isObject(action.params) ? action.params : {}))
        if (!params.includes(name))
          say(
            `${at}.params.${name}`,
            `the page it opens declares no "${name}"; add it to the "params" of that page`,
          );
    } else if (['createRecord', 'updateRecord', 'runWorkflow'].includes(textIn(action.do) ?? ''))
      say(
        at,
        `"${action.do}" names a record type or workflow of one tenant; run an operation of a ` +
          'module instead',
      );
  }
}

/** A variable the page reads is a parameter or variable it declares. */
function varFaults(page: Obj, place: string, say: Say): void {
  const names = (list: unknown) => listOf(list).map((x) => (isObject(x) ? x.name : undefined));
  const declared = { page: names(page.params), vars: names(page.vars) };
  each(page.root, `${place}.root`, 'root', (value, at) => {
    if (!isObject(value)) return;
    const [, scope, name] = /^(page|vars)\.(.+)$/.exec(textIn(value.var) ?? '') ?? [];
    if (scope && !declared[scope as 'page' | 'vars'].includes(name))
      say(
        `${at}.var`,
        `the page declares no "${name}"; add it to "${scope === 'page' ? 'params' : 'vars'}"`,
      );
  });
}

/** The page format, said as near the block as it can be. */
function formatFaults(page: Obj, place: string, input: ShippedPages, say: Say): void {
  const refused = (body: unknown): string | null => {
    try {
      const doc = {
        schemaVersion: CONFIG_SCHEMA_VERSION,
        objects: [{ id: page.id, kind: 'page', key: page.key, rev: 1, body }],
      };
      parseConfigDoc(doc);
      return null;
    } catch (error) {
      if (!(error instanceof ConfigFormatError)) throw error;
      return [...new Set(error.issues.map((issue) => issue.code))].join(', ');
    }
  };
  const { id: _id, key: _key, ...rest } = page;
  const body = withTexts(rest, input.texts) as Obj;
  const whole = refused(body);
  if (!whole) return;
  const wrong = (code: string) =>
    `the page format refuses this (${code}); see docs/contracts/configuration.md §2`;
  let found = false;
  const plain = { id: page.id, type: 'text', v: 1, settings: {} };
  // The page around a plain block, then each block alone, so that the fault has its place.
  const head = refused({ ...body, root: plain });
  if (head) {
    say(place, wrong(head));
    found = true;
  }
  for (const { node, place: at } of blocksOf(body.root, `${place}.root`, () => {})) {
    // Without the blocks below it, but with the lists that hold them: those may be wrong themselves.
    const emptied = (list: unknown) => (Array.isArray(list) ? [] : list);
    const alone = { ...node };
    if ('children' in node) alone.children = emptied(node.children);
    if (isObject(node.slots))
      alone.slots = Object.fromEntries(
        Object.entries(node.slots).map(([slot, list]) => [slot, emptied(list)]),
      );
    const code = refused({ ...body, root: alone });
    if (code && code !== head) {
      say(at, wrong(code));
      found = true;
    }
  }
  if (!found) say(place, wrong(whole));
}

interface Read {
  name: string;
  path: string;
  file: unknown;
  say: Say;
}

/** The name, the line in index.ts and the members of the file and its pages. */
function shapeFaults({ name, file, say }: Read, input: ShippedPages): Obj[] {
  if (!NAME.test(name))
    say('the file name', `a page name is ${NAME.source}; rename the file before it is merged`);
  const loaded = input.listed[name];
  if (!Object.hasOwn(input.listed, name))
    say('the file name', `index.ts has no line for "${name}"; add one that imports this file`);
  else if (!isDeepStrictEqual(loaded, file))
    say('the file name', `the line of "${name}" in index.ts does not load this file; correct it`);
  if (!isObject(file)) {
    say('the top', 'this is no object; write { "name", "pages" }');
    return [];
  }
  for (const member of Object.keys(file))
    if (!FILE_MEMBERS.includes(member))
      say(member, 'a page file has "name" and "pages" only; take this member out');
  if (file.name !== name) say('name', `it must be the file's name; write "${name}"`);
  const pages = listOf(file.pages);
  if (pages.length === 0) say('pages', 'there is no page; put the page first, then its drawers');
  return pages.flatMap((page, i) => {
    if (!isObject(page)) {
      say(`pages[${i}]`, 'this is no page; write one or take it out');
      return [];
    }
    for (const member of Object.keys(page))
      if (!PAGE_MEMBERS.includes(member))
        say(
          `pages[${i}].${member}`,
          `a shipped page has ${PAGE_MEMBERS.join(', ')} only; take this member out`,
        );
    return [page];
  });
}

/** The ids of ids.json and of main: nothing goes, and no name loses its file. */
function listFaults(
  input: ShippedPages,
  reads: readonly Read[],
  faults: string[],
  notes: string[],
): ReadonlySet<string> {
  const say = (wrong: string) => faults.push(`${IDS_FILE}, at the list: ${wrong}.`);
  const parse = (text: string): string[] | null => {
    try {
      const list: unknown = JSON.parse(text);
      return Array.isArray(list) && list.every((x) => typeof x === 'string') ? list : null;
    } catch {
      return null;
    }
  };
  const list = parse(input.ids);
  if (!list) say('it is no list of texts; write a JSON array of page names and ids');
  const listed = new Set(list ?? []);
  for (const entry of listed) {
    if (!NAME.test(entry)) continue;
    if (!reads.some((r) => r.name === entry))
      say(`there is no ${entry}.json; put the file back, the name of a shipped page is permanent`);
  }
  const main = input.onMain('ids.json');
  if (main.state === 'unknown') notes.push(`${IDS_FILE} was not compared with main: ${main.why}.`);
  if (main.state !== 'present') return listed;
  const before = parse(main.text);
  if (!before) notes.push(`${IDS_FILE} was not compared with main: main's list cannot be read.`);
  for (const entry of before ?? []) {
    if (!listed.has(entry))
      say(`"${entry}" is on main and gone here; put it back, names and ids are permanent`);
  }
  // A page that main has keeps its id: the list alone does not show an id that was exchanged.
  const idsOf = (file: unknown) =>
    listOf(isObject(file) ? file.pages : undefined).map((p) => (isObject(p) ? p.id : undefined));
  for (const { name, file, say: at } of reads) {
    const version = input.onMain(`${name}.json`);
    if (version.state === 'unknown')
      notes.push(`${FOLDER}/${name}.json was not compared with main: ${version.why}.`);
    if (version.state !== 'present') continue;
    let old: unknown;
    try {
      old = JSON.parse(version.text);
    } catch {
      notes.push(`${FOLDER}/${name}.json was not compared with main: main's file cannot be read.`);
      continue;
    }
    for (const id of idsOf(old))
      if (!idsOf(file).includes(id))
        at('pages', `the page ${id} that main has is gone; give the page or drawer its id back`);
  }
  return listed;
}

/** Every fault of the shipped pages. */
export function pageFaults(input: ShippedPages): Found {
  const faults: string[] = [];
  const notes: string[] = [];
  const sayIn =
    (path: string): Say =>
    (place, wrong) =>
      faults.push(`${path}, at ${place}: ${wrong.replace(/\s+/g, ' ')}.`);

  const reads: Read[] = [];
  for (const [fileName, text] of Object.entries(input.files)) {
    const path = `${FOLDER}/${fileName}`;
    const say = sayIn(path);
    if (!fileName.endsWith('.json')) {
      say('the file name', 'this folder holds page files, index.ts and ids.json; move it');
      continue;
    }
    try {
      reads.push({ name: fileName.slice(0, -5), path, file: JSON.parse(text), say });
    } catch (error) {
      say('the top', `this is no JSON (${(error as Error).message}); correct it`);
    }
  }
  for (const name of Object.keys(input.listed))
    if (!Object.hasOwn(input.files, `${name}.json`))
      sayIn(`${FOLDER}/index.ts`)(`the line "${name}"`, `there is no ${name}.json; add the file`);

  const listed = listFaults(input, reads, faults, notes);
  /** Where each id was first seen, over all files. */
  const seen = new Map<string, string>();

  for (const read of reads) {
    const { name, path, file, say } = read;
    const before = faults.length;
    const pages = shapeFaults(read, input);
    if (NAME.test(name) && !listed.has(name))
      say('the file name', `ids.json lacks "${name}"; add it there`);

    const blocks = pages.flatMap((page, i) =>
      blocksOf(page.root, `pages[${i}].root`, say).map((block) => ({ ...block, page })),
    );
    const own = new Set<string>();
    const ids = [
      ...pages.map((page, i) => ({ id: page.id, place: `pages[${i}].id` })),
      ...blocks.map(({ node, place }) => ({ id: node.id, place: `${place}.id` })),
    ];
    for (const { id, place } of ids) {
      // Also one that is wrong: that is one fault, not one of a tenant's id too.
      if (typeof id === 'string') own.add(id);
      if (typeof id !== 'string' || !NEW_ID.test(id)) {
        say(place, `"${id}" is no id that newId() made; make one with newId() of @erp/db/id`);
        continue;
      }
      const first = seen.get(id);
      if (first) say(place, `${id} is used at ${first} too; give this one an id of its own`);
      else seen.set(id, `${path} ${place}`);
      if (!listed.has(id)) say(place, `ids.json lacks ${id}; add it there`);
    }

    textFaults(file, input, say);
    foreignIds(file, own, say);
    const byId = new Map(pages.map((page) => [page.id, page] as const));
    for (const block of blocks) {
      blockFaults(block, input, say);
      nameFaults(block, input, say);
      actionFaults(block, byId, say);
    }
    for (const [i, page] of pages.entries()) {
      varFaults(page, `pages[${i}]`, say);
      formatFaults(page, `pages[${i}]`, input, say);
    }
    // Last, what the app itself does with the file: nothing passes here that it cannot open.
    if (faults.length > before) continue;
    try {
      pagesOf(file, name, (namespace, textPath) => {
        const en = textAt(input.texts, namespace, textPath);
        return en === undefined ? undefined : { en };
      });
    } catch (error) {
      say('the top', `the app cannot open this file (${(error as Error).message}); correct it`);
    }
  }
  return { faults, notes };
}
