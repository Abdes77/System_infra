// Draft operations and the rebase of a draft (docs/contracts/configuration.md §6, §7.8, §7.9).
// Pure and browser-safe.
import {
  CONFIG_OBJECTS_MAX,
  CONFIG_SCHEMA_VERSION,
  type ConfigDoc,
  ConfigFormatError,
  type ConfigIssueCode,
  type ConfigObject,
  DRAFT_OPS_MAX,
  type DraftOp,
  type DraftTarget,
  ID_PATTERN,
  type LiveObject,
  TENANT_KEY_PREFIX,
} from './contract.ts';
import { documentIssues, parseConfigDoc } from './format/document.ts';
import { byCodeUnit, isPlain } from './format/issues.ts';

const EMPTY: ConfigDoc = { schemaVersion: CONFIG_SCHEMA_VERSION, objects: [] };

function fail(path: string, code: ConfigIssueCode): never {
  throw new ConfigFormatError([{ path, code }]);
}

const sorted = (entries: Iterable<ConfigObject>): ConfigDoc => ({
  schemaVersion: CONFIG_SCHEMA_VERSION,
  objects: [...entries].sort((a, b) => byCodeUnit(a.id, b.id)),
});

const readDoc = (input: unknown): ConfigDoc =>
  input === undefined || input === null ? structuredClone(EMPTY) : parseConfigDoc(input);

/** §3.2: the live objects of the layers alone, each with the template it came from. */
function liveBelow(
  layers: DraftTarget['layers'],
): Map<string, { object: LiveObject; layer: string }> {
  const live = new Map<string, { object: LiveObject; layer: string }>();
  for (const layer of layers) {
    for (const entry of parseConfigDoc(layer.doc).objects) {
      if (entry.removed === true) live.delete(entry.id);
      else live.set(entry.id, { object: entry, layer: layer.templateId });
    }
  }
  return live;
}

const hasOnly = (x: Record<string, unknown>, members: string[]): boolean =>
  Object.keys(x).every((k) => members.includes(k));

/** §6.7: whether the operation has one of the four forms. */
function wellFormed(op: unknown): op is DraftOp {
  if (!isPlain(op)) return false;
  if (op.op === 'add') {
    const o = op.object;
    return (
      hasOnly(op, ['op', 'object']) &&
      isPlain(o) &&
      hasOnly(o, ['id', 'kind', 'key', 'body']) &&
      typeof o.id === 'string' &&
      typeof o.kind === 'string' &&
      typeof o.key === 'string' &&
      o.body !== undefined
    );
  }
  if (op.op === 'update') {
    return hasOnly(op, ['op', 'id', 'body']) && typeof op.id === 'string' && op.body !== undefined;
  }
  if (op.op === 'remove' || op.op === 'restore') {
    return hasOnly(op, ['op', 'id']) && typeof op.id === 'string';
  }
  return false;
}

/** The order in which §6.7 reports what §4.1 says about the entry an operation writes. */
const ENTRY_CODES: ConfigIssueCode[] = [
  'invalid_shape',
  'duplicate_id',
  'invalid_key',
  'invalid_condition',
  'too_large',
];

/**
 * configuration.md §6: the draft document after the operations, in ascending order of `id`.
 * Throws a `ConfigFormatError` with one issue; nothing is applied then.
 */
export function applyOps(target: DraftTarget, ops: readonly DraftOp[]): ConfigDoc {
  if (!Array.isArray(ops) || ops.length === 0 || ops.length > DRAFT_OPS_MAX) {
    fail('ops', 'out_of_range');
  }
  const base = new Map(readDoc(target.base).objects.map((o) => [o.id, o]));
  const below = liveBelow(target.layers);
  const entries = new Map<string, ConfigObject>(readDoc(target.doc).objects.map((o) => [o.id, o]));

  /** §6.6. */
  const revOf = (id: string): number => (base.get(id)?.rev ?? 0) + 1;

  ops.forEach((op: unknown, index) => {
    const path = `ops.${index}`;
    const refuse: (code: ConfigIssueCode) => never = (code) => fail(path, code);
    if (!wellFormed(op)) refuse('invalid_shape');
    if (op.op === 'add' && !ID_PATTERN.test(op.object.id)) refuse('invalid_id');

    /** §6.5: the entry must pass §4.1 for its kind and have a key of its owner. */
    const write = (entry: ConfigObject): void => {
      const own = `objects.${entry.id}`;
      const issues = documentIssues({
        schemaVersion: CONFIG_SCHEMA_VERSION,
        objects: [entry],
      }).filter((i) => i.path === own);
      const code = ENTRY_CODES.find((c) => issues.some((i) => i.code === c));
      if (code !== undefined) refuse(code);
      if (issues.length > 0) refuse(issues[0]?.code as ConfigIssueCode);
      if (entry.base === undefined) {
        const tenantKey = entry.key.startsWith(TENANT_KEY_PREFIX);
        if (tenantKey !== (target.owner === 'tenant')) refuse('reserved_key');
      }
      if (!entries.has(entry.id) && entries.size >= CONFIG_OBJECTS_MAX) refuse('too_large');
      entries.set(entry.id, entry);
    };

    if (op.op === 'add') {
      const { id, kind, key, body } = structuredClone(op.object);
      if (entries.has(id) || below.has(id)) refuse('duplicate_id');
      write({ id, kind, key, rev: revOf(id), body } as ConfigObject);
      return;
    }
    const { id } = op;
    const existing = entries.get(id);
    const live = below.get(id);
    const baseRef = live ? { layer: live.layer, rev: live.object.rev } : undefined;
    if (op.op === 'update') {
      if (existing && existing.removed !== true) {
        write({
          ...existing,
          rev: revOf(id),
          body: structuredClone(op.body),
        } as ConfigObject);
        return;
      }
      if (existing || !live || !baseRef) refuse('not_found');
      const { kind, key } = live.object;
      write({
        id,
        kind,
        key,
        rev: revOf(id),
        base: baseRef,
        body: structuredClone(op.body),
      } as ConfigObject);
      return;
    }
    if (op.op === 'remove') {
      if (live && baseRef) {
        if (existing?.removed === true) refuse('not_found');
        const { kind, key } = existing ?? live.object;
        write({
          id,
          kind,
          key,
          rev: revOf(id),
          base: existing?.base ?? baseRef,
          removed: true,
        });
        return;
      }
      if (existing && existing.removed !== true) {
        entries.delete(id);
        return;
      }
      refuse('not_found');
    }
    // restore
    if (existing?.base === undefined) refuse('not_found');
    entries.delete(id);
  });
  return sorted(entries.values());
}

/** Structural equality of two JSON values, whatever the order of the members. */
export function same(a: unknown, b: unknown): boolean {
  if (a === b) return true;
  if (Array.isArray(a)) {
    return Array.isArray(b) && a.length === b.length && a.every((x, i) => same(x, b[i]));
  }
  if (isPlain(a) && isPlain(b)) {
    const keys = Object.keys(a).filter((k) => a[k] !== undefined);
    const other = Object.keys(b).filter((k) => b[k] !== undefined);
    return (
      keys.length === other.length && keys.every((k) => Object.hasOwn(b, k) && same(a[k], b[k]))
    );
  }
  return false;
}

/**
 * configuration.md §7.8, §7.9: the draft moved from one base document to another. What the draft
 * did not touch comes from the new base; what it touched stays exactly as the draft has it.
 */
export function rebaseDraft(oldBase: unknown, newBase: unknown, draft: unknown): ConfigDoc {
  const index = (doc: ConfigDoc) =>
    new Map<string, ConfigObject>(doc.objects.map((o) => [o.id, o]));
  const [before, after, mine] = [oldBase, newBase, draft].map((d) => index(readDoc(d)));
  const ids = new Set([...(before?.keys() ?? []), ...(mine?.keys() ?? [])]);
  for (const id of after?.keys() ?? []) ids.add(id);
  const result: ConfigObject[] = [];
  for (const id of ids) {
    const touched = !same(mine?.get(id), before?.get(id));
    const entry = touched ? mine?.get(id) : after?.get(id);
    if (entry) result.push(structuredClone(entry));
  }
  return sorted(result);
}
