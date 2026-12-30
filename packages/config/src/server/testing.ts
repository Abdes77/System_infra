// @erp/config/testing: a sound stack made from the files of the repository, for the tests of the
// tracks that build modules (Q48.804). Test code only: it reads files, `src/index.ts` and
// `./index.ts` never import it, and it stands under `src/server` because only this folder of the
// package may import `@erp/db`.
import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { TENANT_TABLES } from '@erp/db';
import { newId } from '@erp/db/id';
import {
  checkPack,
  type IndustryPack,
  MODULE_RANKS,
  type ModuleRef,
  packObjects,
} from '@erp/industry-packs';
import { composeLayers } from '../compose.ts';
import {
  CONFIG_SCHEMA_VERSION,
  type ConfigDoc,
  ConfigFormatError,
  type ConfigStack,
  type RawLayer,
} from '../contract.ts';
import { FEATURE_KEYS } from '../feature-keys.ts';
import { keepParsed, parseConfigDoc } from '../format/document.ts';
import { stackIssues } from '../format/index.ts';
import { byCodeUnit } from '../format/issues.ts';
import {
  type ModuleRefs,
  own,
  type ParsedModule,
  parseBaseManifest,
  parseModule,
} from '../module-file.ts';

const inRepository = (path: string): string =>
  fileURLToPath(new URL(`../../../../${path}`, import.meta.url));
/** Where the bases lie, one folder each. */
export const TEMPLATES_FOLDER = inRepository('templates');
/** Where the modules lie, one folder each; it is made with the first module. */
export const MODULES_FOLDER = join(TEMPLATES_FOLDER, 'modules');
const PACKS_FOLDER = inRepository('packages/industry-packs/packs');

/** One thing that is wrong with a stack. */
export interface StackFault {
  /** The key of the module, base or pack it was found in; `stack`: in all layers together. */
  layer: string;
  path: string;
  code: string;
  message?: string;
}

/** Thrown by `composeStack` with everything that is wrong, not with the first thing. */
export class StackError extends Error {
  readonly faults: readonly StackFault[];
  constructor(faults: readonly StackFault[], named: ReadonlyMap<string, string> = new Map()) {
    const lines = faults.map(({ layer, path, code, message }) => {
      const object = named.get(path);
      return `  ${layer}: ${path}${object ? ` (${object})` : ''} ${code}${message ? `: ${message}` : ''}`;
    });
    super(`composeStack: ${faults.length} fault(s)\n${lines.join('\n')}`);
    this.name = 'StackError';
    this.faults = faults;
  }
}
const refuse = (layer: string, path: string, code: string, message: string): never => {
  throw new StackError([{ layer, path, code, message }]);
};

export interface ComposeStackOptions {
  /** Folders besides `templates/modules` that hold modules, one folder each. */
  folders?: readonly string[];
  /** The folder of the base under `templates`; needed only when there is more than one. */
  base?: string;
  /** Laid over the real lists, member by member; only the tests of samples need it. */
  refs?: Partial<ModuleRefs>;
}

// ---------- files ----------

function readJson(file: string): unknown {
  try {
    return JSON.parse(readFileSync(file, 'utf8'));
  } catch (error) {
    throw new Error(`composeStack: ${file} cannot be read: ${(error as Error).message}`);
  }
}

/** The folders inside `folder` that hold `file`, by name; none when there is no such folder. */
function foldersWith(folder: string, file: string): Map<string, string> {
  if (!existsSync(folder)) return new Map();
  return new Map(
    readdirSync(folder)
      .sort(byCodeUnit)
      .map((name): [string, string] => [name, join(folder, name)])
      .filter(([, path]) => existsSync(join(path, file))),
  );
}

/** The objects of every file of `objects/`, ordered by id as the seed publishes them. */
function readObjects(folder: string): unknown[] {
  const objects = join(folder, 'objects');
  const all = readdirSync(objects)
    .filter((name) => name.endsWith('.json'))
    .sort(byCodeUnit)
    // What is no list or no object goes on as it is: the parser names it.
    .flatMap((name) => own(readJson(join(objects, name)), 'objects') as unknown);
  return all.sort((a, b) => byCodeUnit(String(own(a, 'id')), String(own(b, 'id'))));
}

/** The keys of the modules that lie in a folder; none when there is no such folder. */
export const moduleKeysIn = (folder: string): string[] => [
  ...foldersWith(folder, 'module.json').keys(),
];

/** The keys of the packs of the repository. */
export const packKeys = (): string[] =>
  existsSync(PACKS_FOLDER)
    ? readdirSync(PACKS_FOLDER)
        .filter((name) => name.endsWith('.json'))
        .map((name) => name.slice(0, -'.json'.length))
        .sort(byCodeUnit)
    : [];

/**
 * The folder of the base under `root`: the one named, else the only one that holds a
 * `template.json`. A folder `modules` holds modules and is never a base.
 */
export function baseFolder(root: string, name?: string): string {
  const there = foldersWith(root, 'template.json');
  there.delete('modules');
  const found = name ?? (there.size === 1 ? [...there.keys()][0] : undefined);
  const folder = found === undefined ? undefined : there.get(found);
  if (folder !== undefined) return folder;
  const why = name === undefined ? 'name one of them as `base`' : 'there is no such base';
  return refuse(name ?? 'base', root, 'unknown_base', `${why}: ${[...there.keys()].join(', ')}`);
}

// ---------- layers ----------

/** Freezes to the bottom, also what is frozen at the top; no recursion. */
function freeze(value: unknown): void {
  const open = [value];
  while (open.length > 0) {
    const next = open.pop();
    if (typeof next !== 'object' || next === null) continue;
    Object.freeze(next);
    for (const member of Object.values(next)) open.push(member);
  }
}

/** What a parser refused a document with, as faults of a layer; any other error is thrown on. */
function formatFaults(layer: string, error: unknown): StackFault[] {
  if (error instanceof ConfigFormatError) return error.issues.map((issue) => ({ layer, ...issue }));
  throw error;
}

/** The bases read so far, by folder: reading and judging one is half the time of a stack. */
const bases = new Map<string, RawLayer>();

function readBase(folder: string): RawLayer {
  const known = bases.get(folder);
  if (known) return known;
  const file = readJson(join(folder, 'template.json')) as { id: string; key: string };
  const written = { schemaVersion: CONFIG_SCHEMA_VERSION, objects: readObjects(folder) };
  let doc: ConfigDoc;
  try {
    doc = parseConfigDoc(written);
  } catch (error) {
    throw new StackError(formatFaults(file.key, error));
  }
  const read = parseBaseManifest(file, doc);
  if ('faults' in read) {
    throw new StackError(read.faults.map((fault) => ({ layer: file.key, ...fault })));
  }
  const { manifest } = read;
  // A base that says nothing has no manifest (§3.7), as the templates published until today.
  const says = Object.hasOwn(file, 'when') || manifest.words;
  freeze(doc);
  keepParsed(doc);
  const base: RawLayer = Object.freeze({
    templateId: file.id,
    version: 1,
    kind: 'base',
    key: file.key,
    doc,
    manifest: says ? manifest : null,
    pack: null,
  });
  bases.set(folder, base);
  return base;
}

function readModules(
  keys: readonly string[],
  folders: readonly string[],
  given: Partial<ModuleRefs>,
): ParsedModule[] {
  const faults: StackFault[] = [];
  const inputs = new Map<string, { file: unknown; objects: unknown }>();
  for (const key of new Set(keys)) {
    const places = folders.flatMap((f) => foldersWith(f, 'module.json').get(key) ?? []);
    const [place] = places;
    if (place !== undefined && places.length === 1) {
      inputs.set(key, { file: readJson(join(place, 'module.json')), objects: readObjects(place) });
    } else {
      const code = place === undefined ? 'unknown_module' : 'duplicate_module';
      const message = `${places.length} folders of this name in ${folders.join(', ')}`;
      faults.push({ layer: key, path: 'module.json', code, message });
    }
  }
  const requires: ModuleRefs['requires'] = {};
  for (const [key, { file }] of inputs) {
    // Any JSON may stand in the file: the parser below names what is wrong with it.
    requires[key] = (own(file, 'requires') ?? {}) as Record<string, number>;
  }
  const refs: ModuleRefs = {
    ranks: MODULE_RANKS,
    features: FEATURE_KEYS,
    tables: Object.keys(TENANT_TABLES),
    requires,
    ...given,
  };
  const modules: ParsedModule[] = [];
  for (const [key, input] of inputs) {
    const read = parseModule(input, refs);
    if ('faults' in read) {
      faults.push(...read.faults.map((fault) => ({ layer: key, ...fault })));
      continue;
    }
    if (read.module.key !== key) {
      const message = `the folder ${key} holds the module ${read.module.key}`;
      faults.push({ layer: key, path: 'file.key', code: 'key_changed', message });
    }
    modules.push(read);
    for (const needed of Object.keys(read.module.requires)) {
      if (inputs.has(needed)) continue;
      const message = `${key} needs the module ${needed}, which is not in the list`;
      faults.push({ layer: key, path: `file.requires.${needed}`, code: 'requires', message });
    }
  }
  if (faults.length > 0) throw new StackError(faults);
  return modules.sort(
    (a, b) => a.module.rank - b.module.rank || byCodeUnit(a.module.key, b.module.key),
  );
}

function readPack(pack: string | IndustryPack): IndustryPack {
  let read: unknown = pack;
  if (typeof pack === 'string') {
    const keys = packKeys();
    if (!keys.includes(pack)) {
      return refuse(pack, 'pack', 'unknown_pack', `there are: ${keys.join(', ') || 'none'}`);
    }
    read = readJson(join(PACKS_FOLDER, `${pack}.json`));
  }
  const faults = checkPack(read);
  if (faults.length > 0) {
    const layer = typeof pack === 'string' ? pack : String(pack.key);
    throw new StackError(
      faults.map(({ path, code, detail }) => ({
        layer,
        path,
        code,
        ...(detail === undefined ? {} : { message: detail }),
      })),
    );
  }
  return read as IndustryPack;
}

/** A pack's file holds no id of a template: each key gets one, the same as long as the process. */
const packIds = new Map<string, string>();
function packId(key: string): string {
  const id = packIds.get(key) ?? newId();
  packIds.set(key, id);
  return id;
}

/** A module as a pack sees it. */
function refOf({ module, doc }: ParsedModule): ModuleRef {
  const roles = doc.objects.filter((o) => o.kind === 'role').map((o) => o.key);
  return { key: module.key, types: module.types, extensible: module.extensible, roles };
}

// ---------- the stack ----------

/**
 * The stack of a company with these modules and this pack (its key or the pack itself), composed as
 * the platform does (§3.7) and sound: `templates/<base>`, the modules by rank, the pack, and an empty
 * tenant document. Each layer has version 1. The order of `modules` does not matter; one that
 * another requires must be named. Throws one `StackError` with every fault. The documents of the
 * layers are frozen: copy one before you change it.
 */
export function composeStack(
  modules: readonly string[],
  pack?: string | IndustryPack | null,
  opts: ComposeStackOptions = {},
): ConfigStack {
  const base = readBase(baseFolder(TEMPLATES_FOLDER, opts.base));
  const parsed = readModules(modules, [MODULES_FOLDER, ...(opts.folders ?? [])], opts.refs ?? {});
  const raw: RawLayer[] = [
    base,
    ...parsed.map(
      ({ module, doc, words }): RawLayer => ({
        templateId: module.id,
        version: 1,
        kind: 'module',
        key: module.key,
        doc,
        manifest: { ...module, words },
        pack: null,
      }),
    ),
  ];
  if (pack !== undefined && pack !== null) {
    const read = readPack(pack);
    raw.push({
      templateId: packId(read.key),
      version: 1,
      kind: 'pack',
      key: read.key,
      doc: { schemaVersion: CONFIG_SCHEMA_VERSION, objects: packObjects(read, parsed.map(refOf)) },
      manifest: null,
      pack: read,
    });
  }
  const layers = composeLayers(raw);
  const named = new Map<string, string>();
  for (const { doc } of layers) {
    // Frozen, so what was checked once stays true, and a test that changes one is told.
    freeze(doc);
    keepParsed(doc);
    for (const { id, kind, key } of (doc as ConfigDoc).objects) {
      named.set(`objects.${id}`, `${kind} ${key}`);
    }
  }
  const stack: ConfigStack = {
    layers,
    doc: { schemaVersion: CONFIG_SCHEMA_VERSION, objects: [] },
  };
  let faults: StackFault[];
  try {
    faults = stackIssues(stack).map((issue) => ({ layer: 'stack', ...issue }));
  } catch (error) {
    faults = formatFaults('stack', error);
  }
  if (faults.length > 0) throw new StackError(faults, named);
  return stack;
}
