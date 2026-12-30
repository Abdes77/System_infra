// A module's `module.json` and its objects, and the `when` of a base's `template.json` (design part
// 48, 10.3; configuration.md §3.7, §9). Every fault is answered at once, with a path and a code.
// Pure and safe for the browser; nothing here throws for what it is given.
import { PACK_LIMITS, type WordUse, wordsIn } from '@erp/industry-packs';
import { PORTAL_RECORD_VARIABLE, RULE_ACTIONS } from '@erp/permissions';
import { z } from 'zod';
import {
  type BaseManifest,
  CONFIG_SCHEMA_VERSION,
  type ConfigDoc,
  ConfigFormatError,
  KEY_PATTERN,
  LANGUAGE_PATTERN,
  type ModuleFile,
  PACK_LISTS,
  TENANT_KEY_PREFIX,
  TEXT_MAX,
} from './contract.ts';
import { parseConfigDoc } from './format/document.ts';
import { byCodeUnit, isPlain } from './format/issues.ts';
import { idSchema, localizedTextSchema } from './format/schema.ts';

/** Every code a fault of a module or of a base's manifest can have. */
export const MODULE_FAULT_CODES = Object.freeze([
  'unknown_member',
  'invalid_shape',
  'invalid_object',
  'rank_changed',
  'duplicate_rank',
  'unknown_feature',
  'unknown_table',
  'missing_ref',
  'unknown_list',
  'invalid_options',
  'circular',
  'invalid_base',
  'reserved_key',
  'role_grant',
  'foreign_type',
  'audience_mismatch',
  'portal_rule_open',
  'word_out_of_place',
  'unknown_word',
  'too_long',
] as const);
export type ModuleFaultCode = (typeof MODULE_FAULT_CODES)[number];

export interface ModuleFault {
  path: string;
  code: ModuleFaultCode;
  /** Of `invalid_object`: the code `parseConfigDoc` refuses the object with. */
  message?: string;
}

/** What a module is judged against; the caller gives the real lists, tests their own. */
export interface ModuleRefs {
  /** Every module's rank by key. */
  ranks: Record<string, number>;
  /** The feature keys that exist. */
  features: readonly string[];
  /** The tenant tables that exist. */
  tables: readonly string[];
  /** The `requires` of every module by key. */
  requires: Record<string, Record<string, number>>;
}

/** What a placeholder counts for: the longest a form of a word may be. */
const WORD_COUNTS = PACK_LIMITS.wordForm;
const TABLE_NAME = /^[a-z][a-z0-9_]{0,62}$/;

const moduleKey = z.string().regex(KEY_PATTERN);
const whenSchema = z.record(z.string(), z.array(moduleKey).min(1));

const MEMBERS = {
  id: idSchema,
  key: moduleKey,
  name: localizedTextSchema,
  rank: z.number().int(),
  requires: z.record(moduleKey, z.number().int().positive()),
  features: z.array(z.string()),
  roles: z
    .array(z.strictObject({ id: idSchema, for: z.enum(['admins', 'choose', 'portal']) }))
    .refine((l) => new Set(l.map((r) => r.id)).size === l.length),
  when: whenSchema,
  types: z.record(idSchema, moduleKey),
  options: z.record(idSchema, z.string()),
  extensible: z.record(moduleKey, z.strictObject({ class: z.string().nullable() })),
  tables: z.array(z.string()),
};
type Members = { [K in keyof typeof MEMBERS]: z.infer<(typeof MEMBERS)[K]> };

/** The faults of one answer: each path, code and message once, sorted. */
class Faults {
  private readonly all = new Map<string, ModuleFault>();
  add(path: string, code: ModuleFaultCode, message?: string): void {
    const key = JSON.stringify([path, code, message]);
    if (!this.all.has(key)) {
      this.all.set(key, message === undefined ? { path, code } : { path, code, message });
    }
  }
  get size(): number {
    return this.all.size;
  }
  list(): ModuleFault[] {
    return [...this.all.values()].sort(
      (a, b) =>
        byCodeUnit(a.path, b.path) ||
        byCodeUnit(a.code, b.code) ||
        byCodeUnit(a.message ?? '', b.message ?? ''),
    );
  }
}

/** The own member of a plain object, else undefined: keys that come from data are read with it. */
export const own = (o: unknown, key: string): unknown =>
  isPlain(o) && Object.hasOwn(o, key) ? o[key] : undefined;

/** `z.record` drops a member `__proto__` without a word; it names nothing, so it is a fault. */
function protoFault(value: unknown, path: string, faults: Faults): void {
  if (isPlain(value) && Object.hasOwn(value, '__proto__')) {
    faults.add(`${path}.__proto__`, 'invalid_shape');
  }
}

function zodFaults(error: z.ZodError, prefix: string, faults: Faults): void {
  for (const issue of error.issues) {
    const path = [prefix, ...issue.path.map(String)].join('.');
    if (issue.code === 'unrecognized_keys') {
      for (const key of issue.keys) faults.add(`${path}.${key}`, 'unknown_member');
    } else faults.add(path, 'invalid_shape');
  }
}

// ---------- the entries of a document ----------

interface Entry {
  id: string;
  kind: string;
  key: string;
  body: Record<string, unknown>;
  /** Whether `parseConfigDoc` accepts it. */
  sound: boolean;
  raw: Record<string, unknown>;
}

/** The nodes of a page body, the root first; whatever the body is. */
export function nodesIn(body: unknown): Record<string, unknown>[] {
  const out: Record<string, unknown>[] = [];
  const stack: unknown[] = [own(body, 'root')];
  while (stack.length > 0) {
    const node = stack.pop();
    if (!isPlain(node)) continue;
    out.push(node);
    const lists: unknown[] = [own(node, 'children')];
    const slots = own(node, 'slots');
    if (isPlain(slots)) for (const list of Object.values(slots)) lists.push(list);
    for (const list of lists) if (Array.isArray(list)) for (const child of list) stack.push(child);
  }
  return out;
}

/** The entries as `parseConfigDoc` takes them: a role gets the `grants: {}` it needs. */
function withGrants(entry: unknown): unknown {
  if (!isPlain(entry) || entry.kind !== 'role' || !isPlain(entry.body)) return entry;
  return { ...entry, body: { ...entry.body, grants: {} } };
}

/** The entries of a layer and the document they make; a fault of the format is answered. */
function readEntries(
  objects: unknown,
  faults: Faults,
): { entries: Entry[]; doc: ConfigDoc | null } {
  if (!Array.isArray(objects)) {
    faults.add('objects', 'invalid_shape');
    return { entries: [], doc: null };
  }
  const given = objects.map(withGrants);
  const refused = new Set<string>();
  let doc: ConfigDoc | null = null;
  try {
    doc = parseConfigDoc({ schemaVersion: CONFIG_SCHEMA_VERSION, objects: given });
  } catch (error) {
    if (error instanceof ConfigFormatError) {
      for (const issue of error.issues) {
        refused.add(issue.path);
        faults.add(issue.path, 'invalid_object', issue.code);
      }
    } else faults.add('objects', 'invalid_object');
  }
  const entries: Entry[] = [];
  const seen = new Set<string>();
  objects.forEach((raw: unknown) => {
    if (!isPlain(raw) || typeof raw.id !== 'string' || seen.has(raw.id)) return;
    seen.add(raw.id);
    entries.push({
      id: raw.id,
      kind: typeof raw.kind === 'string' ? raw.kind : '',
      key: typeof raw.key === 'string' ? raw.key : '',
      body: isPlain(raw.body) ? raw.body : {},
      sound: isPlain(raw.body) && !refused.has(`objects.${raw.id}`) && !refused.has('objects'),
      raw,
    });
  });
  return { entries, doc };
}

// ---------- words ----------

/** Whether a value inside the `settings` of a block node is a language map (§3.7, step 3). */
export const isLanguageMap = (value: unknown): value is Record<string, string> =>
  isPlain(value) &&
  Object.hasOwn(value, 'en') &&
  Object.entries(value).every(([k, v]) => LANGUAGE_PATTERN.test(k) && typeof v === 'string');

/**
 * The language maps of an object's body where step 3 of §3.7 looks. The one list of them: a file is
 * judged by it here and composed by it in `./compose.ts`.
 */
export function languageMapsOf(entry: Pick<Entry, 'kind' | 'body'>): unknown[] {
  const body = entry.body;
  const list = (value: unknown): unknown[] => (Array.isArray(value) ? value : []);
  const maps: unknown[] = [];
  switch (entry.kind) {
    case 'record_type':
      maps.push(own(body, 'name'), own(body, 'pluralName'));
      for (const rule of list(own(body, 'rules'))) maps.push(own(rule, 'message'));
      break;
    case 'field':
      maps.push(own(body, 'name'));
      for (const option of list(own(body, 'options'))) maps.push(own(option, 'label'));
      break;
    case 'nav_item':
      maps.push(own(body, 'label'));
      break;
    case 'role':
    case 'view':
      maps.push(own(body, 'name'));
      break;
    case 'workflow':
      maps.push(own(body, 'name'), own(body, 'description'));
      break;
    case 'page':
      maps.push(own(body, 'title'));
      break;
    case 'data_source':
      maps.push(own(body, 'name'));
      for (const column of list(own(body, 'columns'))) maps.push(own(column, 'name'));
      break;
  }
  return maps;
}

/** The characters a text has when each known word in it counts `WORD_COUNTS`. */
function countedLength(text: string, uses: WordUse[]): number {
  let length = [...text].length;
  for (const use of uses) {
    if (use.known) length += WORD_COUNTS - `$t(words:${use.word}.${use.form})`.length;
  }
  return length;
}

/**
 * Judges every `$t(words:` of a value: it may stand in the language maps of `maps` and in the
 * strings of `settings`. Answers whether any stands in it at all. No recursion: any depth.
 */
function judgeWords(
  value: unknown,
  path: string,
  maps: Set<unknown>,
  settings: Set<unknown>,
  faults: Faults,
): boolean {
  let found = false;
  const stack: { value: unknown; path: string; inSettings: boolean; inMap: boolean }[] = [
    { value, path, inSettings: false, inMap: false },
  ];
  const judge = (text: string, at: string, allowed: boolean, inMap: boolean): void => {
    const uses = wordsIn(text);
    if (uses.length === 0) return;
    found = true;
    if (!allowed) {
      faults.add(at, 'word_out_of_place');
      return;
    }
    if (uses.some((u) => !u.known)) faults.add(at, 'unknown_word');
    else if (inMap && countedLength(text, uses) > TEXT_MAX) faults.add(at, 'too_long');
  };
  while (stack.length > 0) {
    const item = stack.pop() as (typeof stack)[number];
    const v = item.value;
    if (typeof v === 'string') {
      judge(v, item.path, item.inSettings || item.inMap, item.inMap);
      continue;
    }
    if (typeof v !== 'object' || v === null) continue;
    const inSettings = item.inSettings || settings.has(v);
    const inMap = maps.has(v) || (inSettings && isLanguageMap(v));
    for (const [key, member] of Object.entries(v)) {
      judge(key, `${item.path}.${key}`, false, false);
      stack.push({
        value: member,
        path: `${item.path}.${key}`,
        inSettings,
        inMap: inMap && typeof member === 'string',
      });
    }
  }
  return found;
}

/** The words of every entry: whether any stands in the layer. */
function judgeLayerWords(entries: Entry[], faults: Faults): boolean {
  let found = false;
  for (const entry of entries) {
    const maps = new Set<unknown>(languageMapsOf(entry).filter((m) => isPlain(m)));
    const settings = new Set<unknown>();
    if (entry.kind === 'page') {
      for (const node of nodesIn(entry.body)) {
        const s = own(node, 'settings');
        if (isPlain(s)) settings.add(s);
      }
    }
    if (judgeWords(entry.raw, `objects.${entry.id}`, maps, settings, faults)) found = true;
  }
  return found;
}

// ---------- the rule of an admins' role ----------

/** The types of a module and, by tag, the types of every field that carries it. */
export interface AdminsRoleScope {
  ownTypeIds: Iterable<string>;
  taggedTypes: ReadonlyMap<string, Iterable<string>>;
}

/**
 * The rule of a role `for: "admins"` (design part 48, D5): it grants nothing, it has rules only
 * for the module's own types, and it names a tag only when every field that carries it is on one
 * of them. `parseModule` uses it on the file; whoever gives the role uses it on the role as it is
 * published and effective, which a company may have changed. A `false` grant says nothing.
 */
export function adminsRoleFaults(role: unknown, scope: AdminsRoleScope): ModuleFault[] {
  const faults = new Faults();
  // Fail closed: what is no role body meets no rule.
  if (!isPlain(role)) faults.add('', 'invalid_shape');
  const types = new Set(scope.ownTypeIds);
  const grants = own(role, 'grants');
  if (
    grants !== undefined &&
    (!isPlain(grants) || Object.values(grants).some((g) => g !== false && g !== undefined))
  ) {
    faults.add('grants', 'role_grant');
  }
  const tag = (name: string, path: string): void => {
    const carriers = [...(scope.taggedTypes.get(name) ?? [])];
    if (carriers.length === 0 || carriers.some((t) => !types.has(t))) {
      faults.add(path, 'foreign_type');
    }
  };
  const tagRules = own(role, 'tagRules');
  if (isPlain(tagRules)) for (const name of Object.keys(tagRules)) tag(name, `tagRules.${name}`);
  const rules = own(role, 'rules');
  if (isPlain(rules)) {
    for (const [typeId, rule] of Object.entries(rules)) {
      if (!types.has(typeId)) faults.add(`rules.${typeId}`, 'foreign_type');
      const tags = own(rule, 'tags');
      if (isPlain(tags)) {
        for (const name of Object.keys(tags)) tag(name, `rules.${typeId}.tags.${name}`);
      }
    }
  }
  return faults.list();
}

// ---------- the rule of a portal role ----------

interface FieldInfo {
  typeId: unknown;
  type: unknown;
  targetTypeId: unknown;
}

/** One action of one type that a role allows. */
interface Allowed {
  typeId: string;
  /** `read`, `create`, `update`, `delete` or the key of a named action. */
  action: string;
  rule: Record<string, unknown>;
  path: string;
}

/** Whether `when` compares a reference field of the type with the portal user's record by `eq`. */
function tiedCondition(
  typeId: string,
  when: unknown,
  fields: ReadonlyMap<string, FieldInfo>,
): boolean {
  const sole = (operand: unknown, member: string): unknown =>
    isPlain(operand) && Object.keys(operand).length === 1 ? own(operand, member) : undefined;
  const isReference = (operand: unknown): boolean => {
    const id = sole(operand, 'field');
    const field = typeof id === 'string' ? fields.get(id) : undefined;
    return field?.type === 'reference' && field.typeId === typeId;
  };
  const isPortal = (operand: unknown): boolean => sole(operand, 'var') === PORTAL_RECORD_VARIABLE;
  const compares = (node: unknown): boolean =>
    own(node, 'op') === 'eq' &&
    ((isReference(own(node, 'left')) && isPortal(own(node, 'right'))) ||
      (isPortal(own(node, 'left')) && isReference(own(node, 'right'))));
  const root = own(when, 'root');
  if (compares(root)) return true;
  const args = own(root, 'args');
  return own(root, 'op') === 'and' && Array.isArray(args) && args.some(compares);
}

/**
 * The portal rules of a module (design part 48, 10.3): only its own types, and every rule that
 * allows is tied to the portal user's record, directly or through link rules that all lead to a
 * tied one. A circle of link rules ties nothing.
 */
function portalFaults(
  body: Record<string, unknown>,
  path: string,
  ownTypes: ReadonlySet<string>,
  fields: ReadonlyMap<string, FieldInfo>,
  faults: Faults,
): void {
  const rules = own(body, 'rules');
  if (!isPlain(rules)) return;
  const allowed: Allowed[] = [];
  for (const [typeId, typeRule] of Object.entries(rules)) {
    if (!ownTypes.has(typeId)) {
      faults.add(`${path}.rules.${typeId}`, 'foreign_type');
      continue;
    }
    const actions: [string, unknown, string][] = RULE_ACTIONS.map((a) => [a, own(typeRule, a), a]);
    const named = own(typeRule, 'actions');
    if (isPlain(named)) {
      for (const [a, rule] of Object.entries(named)) actions.push([a, rule, `actions.${a}`]);
    }
    for (const [action, rule, at] of actions) {
      if (isPlain(rule) && rule.allow === true) {
        allowed.push({ typeId, action, rule, path: `${path}.rules.${typeId}.${at}` });
      }
    }
  }
  // The least set of tied rules: those tied by their own condition, then, until nothing changes,
  // those whose link rules all lead to a tied one. A circle never gets in.
  const nameOf = (typeId: unknown, action: unknown): string =>
    `${String(typeId)} ${String(action)}`;
  const tied = new Set<string>();
  const linked: Allowed[] = [];
  for (const a of allowed) {
    const via = own(a.rule, 'via');
    if (a.rule.when !== undefined) {
      if (via === undefined && tiedCondition(a.typeId, a.rule.when, fields)) {
        tied.add(nameOf(a.typeId, a.action));
      }
    } else if (Array.isArray(via) && via.length > 0) linked.push(a);
  }
  const leads = (a: Allowed, entry: unknown): boolean => {
    const id = own(entry, 'field');
    const field = typeof id === 'string' ? fields.get(id) : undefined;
    if (!field || field.typeId !== a.typeId) return false;
    if (field.type !== 'reference' && field.type !== 'multiReference') return false;
    return tied.has(nameOf(field.targetTypeId, own(entry, 'action') ?? 'read'));
  };
  for (let changed = true; changed; ) {
    changed = false;
    for (const a of linked) {
      const name = nameOf(a.typeId, a.action);
      if (!tied.has(name) && (a.rule.via as unknown[]).every((entry) => leads(a, entry))) {
        tied.add(name);
        changed = true;
      }
    }
  }
  for (const a of allowed) {
    if (!tied.has(nameOf(a.typeId, a.action))) faults.add(a.path, 'portal_rule_open');
  }
}

// ---------- the module ----------

/** Whether a cycle of `requires` is reached from `key`. */
function circularFrom(
  key: string,
  requiresOf: (module: string) => Record<string, number> | undefined,
): boolean {
  const state = new Map<string, 'open' | 'done'>();
  const stack: { key: string; next: string[] }[] = [];
  const open = (k: string): void => {
    state.set(k, 'open');
    stack.push({ key: k, next: Object.keys(requiresOf(k) ?? {}) });
  };
  open(key);
  while (stack.length > 0) {
    const top = stack[stack.length - 1] as (typeof stack)[number];
    const needed = top.next.pop();
    if (needed === undefined) {
      state.set(top.key, 'done');
      stack.pop();
    } else if (state.get(needed) === 'open') return true;
    else if (!state.has(needed)) open(needed);
  }
  return false;
}

/** The members of `module.json` that have their shape; every other one is answered as a fault. */
function readMembers(file: unknown, faults: Faults): Partial<Members> {
  if (!isPlain(file)) {
    faults.add('file', 'invalid_shape');
    return {};
  }
  for (const key of Object.keys(file)) {
    if (!Object.hasOwn(MEMBERS, key)) faults.add(`file.${key}`, 'unknown_member');
  }
  const out: Record<string, unknown> = {};
  for (const [name, schema] of Object.entries(MEMBERS)) {
    const value = own(file, name);
    protoFault(value, `file.${name}`, faults);
    const parsed = schema.safeParse(value);
    if (parsed.success) out[name] = parsed.data;
    else zodFaults(parsed.error, `file.${name}`, faults);
  }
  return out as Partial<Members>;
}

/**
 * The ids a `when` can name: the objects and block nodes of a layer without the root node of any
 * page, which always stays (§3.7, step 1): `when` names the page instead.
 */
function whenIds(entries: Entry[]): Set<string> {
  const ids = new Set<string>();
  const roots = new Set<string>();
  for (const entry of entries) {
    ids.add(entry.id);
    if (entry.kind !== 'page') continue;
    nodesIn(entry.body).forEach((node, i) => {
      if (typeof node.id === 'string') (i === 0 ? roots : ids).add(node.id);
    });
  }
  for (const id of roots) ids.delete(id);
  return ids;
}

/** `when` of a module or a base: the modules it names, against `known` when there is a list. */
function whenFaults(
  when: Record<string, string[]>,
  isThere: (key: string) => boolean,
  known: Record<string, number> | null,
  faults: Faults,
): void {
  for (const [key, modules] of Object.entries(when)) {
    if (!isThere(key)) faults.add(`file.when.${key}`, 'missing_ref');
    if (known && modules.some((m) => !Object.hasOwn(known, m))) {
      faults.add(`file.when.${key}`, 'missing_ref');
    }
  }
}

function checkLists(m: Partial<Members>, refs: ModuleRefs, faults: Faults): void {
  const { key, rank } = m;
  if (key?.startsWith(TENANT_KEY_PREFIX)) faults.add('file.key', 'reserved_key');
  if (key !== undefined && rank !== undefined) {
    if (!Object.hasOwn(refs.ranks, key) || refs.ranks[key] !== rank) {
      faults.add('file.rank', 'rank_changed');
    }
    if (Object.entries(refs.ranks).some(([k, r]) => k !== key && r === rank)) {
      faults.add('file.rank', 'duplicate_rank');
    }
  }
  const features = new Set(refs.features);
  m.features?.forEach((feature, i) => {
    if (!features.has(feature)) faults.add(`file.features.${i}`, 'unknown_feature');
  });
  const tables = new Set(refs.tables);
  m.tables?.forEach((table, i) => {
    if (!TABLE_NAME.test(table) || !tables.has(table)) {
      faults.add(`file.tables.${i}`, 'unknown_table');
    }
  });
  if (m.requires) {
    for (const needed of Object.keys(m.requires)) {
      if (!Object.hasOwn(refs.ranks, needed)) faults.add(`file.requires.${needed}`, 'missing_ref');
    }
    const requires = m.requires;
    const requiresOf = (module: string): Record<string, number> | undefined => {
      if (module === key) return requires;
      return Object.hasOwn(refs.requires, module) ? refs.requires[module] : undefined;
    };
    if (key !== undefined && circularFrom(key, requiresOf)) faults.add('file.requires', 'circular');
  }
}

function checkObjects(entries: Entry[], faults: Faults): void {
  for (const { id, key, raw, body, kind } of entries) {
    const path = `objects.${id}`;
    if (Object.hasOwn(raw, 'base') || Object.hasOwn(raw, 'removed')) {
      faults.add(path, 'invalid_base');
    }
    if (key.startsWith(TENANT_KEY_PREFIX)) faults.add(path, 'reserved_key');
    if (kind === 'role' && Object.hasOwn(body, 'grants')) {
      faults.add(`${path}.body.grants`, 'role_grant');
    }
  }
}

function checkTypesAndOptions(
  m: Partial<Members>,
  byId: ReadonlyMap<string, Entry>,
  entries: Entry[],
  faults: Faults,
): void {
  const neutral = new Set<string>();
  for (const [typeId, name] of Object.entries(m.types ?? {})) {
    if (byId.get(typeId)?.kind !== 'record_type') {
      faults.add(`file.types.${typeId}`, 'missing_ref');
    }
    if (neutral.has(name)) faults.add(`file.types.${typeId}`, 'invalid_shape');
    neutral.add(name);
  }
  if (m.types) {
    // A rollback counts data only for the types the file names (design part 48, D2).
    for (const e of entries) {
      if (e.kind === 'record_type' && !Object.hasOwn(m.types, e.id)) {
        faults.add(`objects.${e.id}`, 'missing_ref');
      }
    }
    for (const [typeKey, extension] of Object.entries(m.extensible ?? {})) {
      const typeId = Object.entries(m.types).find(
        ([id, name]) => name === typeKey && byId.get(id)?.kind === 'record_type',
      )?.[0];
      if (typeId === undefined) faults.add(`file.extensible.${typeKey}`, 'missing_ref');
      else if (
        extension.class !== null &&
        !entries.some(
          (e) => e.kind === 'field' && e.body.typeId === typeId && e.key === extension.class,
        )
      ) {
        faults.add(`file.extensible.${typeKey}.class`, 'missing_ref');
      }
    }
  }
  for (const [fieldId, list] of Object.entries(m.options ?? {})) {
    const path = `file.options.${fieldId}`;
    if (!(PACK_LISTS as readonly string[]).includes(list)) faults.add(path, 'unknown_list');
    const field = byId.get(fieldId);
    if (field?.kind !== 'field') faults.add(path, 'missing_ref');
    else if (
      field.sound &&
      (field.body.type !== 'choice' ||
        !Array.isArray(field.body.options) ||
        field.body.options.length === 0)
    ) {
      faults.add(path, 'invalid_options');
    }
  }
}

function checkRoles(
  m: Partial<Members>,
  byId: ReadonlyMap<string, Entry>,
  entries: Entry[],
  faults: Faults,
): void {
  if (!m.roles) return;
  const listed = new Map(m.roles.map((r, i) => [r.id, { for: r.for, index: i }]));
  for (const [id, { index }] of listed) {
    if (byId.get(id)?.kind !== 'role') faults.add(`file.roles.${index}`, 'missing_ref');
  }
  const fields = new Map<string, FieldInfo>();
  const ownTypes = new Set<string>();
  const taggedTypes = new Map<string, Set<string>>();
  for (const e of entries) {
    if (e.kind === 'record_type') ownTypes.add(e.id);
    if (e.kind !== 'field') continue;
    fields.set(e.id, {
      typeId: e.body.typeId,
      type: e.body.type,
      targetTypeId: e.body.targetTypeId,
    });
    const { tags, typeId } = e.body;
    if (!Array.isArray(tags) || typeof typeId !== 'string') continue;
    for (const tag of tags) {
      if (typeof tag !== 'string') continue;
      taggedTypes.set(tag, (taggedTypes.get(tag) ?? new Set()).add(typeId));
    }
  }
  for (const e of entries) {
    if (e.kind !== 'role') continue;
    const path = `objects.${e.id}`;
    const entry = listed.get(e.id);
    if (!entry) faults.add(path, 'missing_ref');
    const portal = e.body.audience === 'portal';
    if (entry && (entry.for === 'portal') !== portal) faults.add(path, 'audience_mismatch');
    if (!e.sound) continue;
    if (entry?.for === 'admins' && m.types) {
      const { grants: _, ...body } = e.body;
      for (const f of adminsRoleFaults(body, {
        ownTypeIds: Object.keys(m.types ?? {}),
        taggedTypes,
      })) {
        faults.add(`${path}.body.${f.path}`, f.code);
      }
    }
    if (entry?.for === 'portal' || portal) {
      portalFaults(e.body, `${path}.body`, ownTypes, fields, faults);
    }
  }
}

export interface ParsedModule {
  module: ModuleFile;
  /** The layer's document: the objects, each role with `grants: {}`. */
  doc: ConfigDoc;
  /** Whether a `$t(words:` stands anywhere in the layer. */
  words: boolean;
}

/**
 * Reads a `module.json` and the objects of its files (all entries in one list) against `refs`. All
 * faults come at once, sorted by path.
 */
export function parseModule(
  input: { file: unknown; objects: unknown },
  refs: ModuleRefs,
): ParsedModule | { faults: ModuleFault[] } {
  const faults = new Faults();
  const m = readMembers(input.file, faults);
  const { entries, doc } = readEntries(input.objects, faults);
  const byId = new Map(entries.map((e) => [e.id, e]));
  checkLists(m, refs, faults);
  checkObjects(entries, faults);
  if (m.when) {
    const ids = whenIds(entries);
    whenFaults(m.when, (key) => ids.has(key), refs.ranks, faults);
  }
  checkTypesAndOptions(m, byId, entries, faults);
  checkRoles(m, byId, entries, faults);
  const words = judgeLayerWords(entries, faults);
  // A name of the manifest is no text of the layer: nothing puts a word into it.
  judgeWords(input.file, 'file', new Set(), new Set(), faults);
  if (faults.size > 0 || !doc) return { faults: faults.list() };
  return { module: m as ModuleFile, doc, words };
}

/** Whether `<role id>:<type id>` names a rule of a role of the layer. */
function namesRule(key: string, byId: ReadonlyMap<string, Entry>): boolean {
  const [roleId, typeId, ...rest] = key.split(':');
  if (roleId === undefined || typeId === undefined || rest.length > 0) return false;
  const role = byId.get(roleId);
  const rules = role?.kind === 'role' ? own(role.body, 'rules') : undefined;
  return isPlain(rules) && Object.hasOwn(rules, typeId);
}

/**
 * Reads the `when` of a base's `template.json` (its other members are the template's own) by the
 * rules of a module's `when`, with `<role id>:<type id>` for one rule of a role besides. The
 * modules it names are not checked: a base is read without the list of modules. `doc` is the
 * base's document.
 */
export function parseBaseManifest(
  file: unknown,
  doc: unknown,
): { manifest: BaseManifest } | { faults: ModuleFault[] } {
  const faults = new Faults();
  if (!isPlain(file)) faults.add('file', 'invalid_shape');
  const raw = isPlain(file) && Object.hasOwn(file, 'when') ? file.when : {};
  protoFault(raw, 'file.when', faults);
  const parsed = whenSchema.safeParse(raw);
  if (!parsed.success) zodFaults(parsed.error, 'file.when', faults);
  const objects = own(doc, 'objects');
  if (!Array.isArray(objects)) faults.add('objects', 'invalid_shape');
  const entries: Entry[] = [];
  for (const entry of Array.isArray(objects) ? (objects as unknown[]) : []) {
    if (!isPlain(entry) || typeof entry.id !== 'string') continue;
    entries.push({
      id: entry.id,
      kind: typeof entry.kind === 'string' ? entry.kind : '',
      key: typeof entry.key === 'string' ? entry.key : '',
      body: isPlain(entry.body) ? entry.body : {},
      sound: true,
      raw: entry,
    });
  }
  const byId = new Map(entries.map((e) => [e.id, e]));
  if (parsed.success) {
    const ids = whenIds(entries);
    whenFaults(parsed.data, (key) => ids.has(key) || namesRule(key, byId), null, faults);
  }
  const words = judgeLayerWords(entries, faults);
  if (!parsed.success || faults.size > 0) return { faults: faults.list() };
  return { manifest: { when: parsed.data, words } };
}
