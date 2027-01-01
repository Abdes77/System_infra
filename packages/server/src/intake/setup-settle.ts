// Settling a set-up (docs/design/part-40-settings.md 5.1, step 5; autobuild/SPEC.md Q40.520): whether
// everything it asks for is published, the plan with the real fields and options in the place of the
// new ones, and what the round made. And taking it back (P12, Q40.522): what of it is still live, and
// whether a load holds on to it. Pure: no database and no clock.
import type { FieldBody, LiveObject } from '@erp/config';
import {
  type IntakePlan,
  type OptionRef,
  type PlanField,
  planIssues,
  type TargetField,
  type TargetType,
  type Transform,
} from '@erp/intake';
import {
  labelKey,
  type SetupItem,
  setupOps,
  type Wishes,
  type WishField,
  wishKeys,
} from '../intake-setup/index.ts';
import { canHold, fitsRole, sharedRole, wantedByRole } from '../intake-setup/stages.ts';
import { placesOf } from './setup-wishes.ts';

type Setup = { items: readonly SetupItem[]; wishes: Wishes };
type Ref = WishField['owner'];
type Table = IntakePlan['objects'][number];

const byId = (objects: readonly LiveObject[]) => new Map(objects.map((o) => [o.id, o]));

/** The id of the object an item makes or uses; none for one that is left out. */
export const objectOf = ({ choice, objectId, mapTo }: SetupItem): string | undefined =>
  choice === 'create' ? objectId : choice === 'map' ? mapTo : undefined;

/** The first item of each wished record type, by the wish's key, and the wish of each item. */
function wishedBy({ items, wishes }: Setup) {
  const keys = wishKeys(wishes);
  const byKey = new Map(items.map((item) => [item.key, item]));
  const types = new Map<string, SetupItem | undefined>();
  for (const [i, { key }] of wishes.types.entries()) {
    if (!types.has(key)) types.set(key, byKey.get(keys.types[i] as string));
  }
  return {
    /** The id of the record type an owner or a target names. */
    typeId(ref: Ref): string | undefined {
      if ('typeId' in ref) return ref.typeId;
      const item = types.get(ref.newType);
      return item && objectOf(item);
    },
    fields: new Map(wishes.fields.map((wish, i) => [keys.fields[i], wish])),
    options: new Map(wishes.options.map((wish, i) => [keys.options[i], wish])),
  };
}

// ---------- what is published ----------

/** Whether `setupOps` has nothing left to do for the look. Its id says nothing: a theme is changed. */
function hasLook(item: SetupItem, wishes: Wishes, live: LiveObject[]): boolean {
  const { batches, problems } = setupOps([item], wishes, live);
  return batches.length === 0 && problems.length === 0;
}

/**
 * The keys, sorted, of the items whose object, or one of whose options, is not published. What is made
 * is looked for in the whole configuration (`whole`), what is mapped only in what the person sees and
 * may write (`seen`): a hidden target is told as one that stands nowhere. The rules of what fits are
 * those by which `setupOps` made the operations.
 */
export function notPublished(
  setup: Setup,
  whole: LiveObject[],
  seen: readonly LiveObject[],
): string[] {
  const published = byId(whole);
  const visible = byId(seen);
  const { typeId, fields, options } = wishedBy(setup);
  const liveType = (ref: Ref): string | undefined => {
    const id = typeId(ref);
    return published.get(id ?? '')?.kind === 'record_type' ? id : undefined;
  };

  /** The field an item makes or uses, when it is there and is what was asked for. */
  const fieldOf = (item: SetupItem): FieldBody | undefined => {
    const id = objectOf(item) ?? '';
    const found = (item.choice === 'create' && item.kind === 'field' ? published : visible).get(id);
    if (found?.kind !== 'field') return undefined;
    const { body } = found;
    if (item.kind === 'options') {
      const wish = options.get(item.key);
      const isIt = wish?.fieldId === id && wish.typeId === body.typeId;
      return isIt && (body.type === 'choice' || body.type === 'multiChoice') ? body : undefined;
    }
    const wish = fields.get(item.key);
    const ownerId = wish && liveType(wish.owner);
    if (wish === undefined || ownerId === undefined) return undefined;
    // What the person confirmed as text is one, whatever became of its target.
    const isText = item.notes.includes('became_text');
    const target = wish.target && !isText ? liveType(wish.target) : undefined;
    const wanted = wantedByRole(wish, ownerId, target);
    if (item.choice === 'create') {
      return body.type === wanted.type && body.typeId === ownerId ? body : undefined;
    }
    const role = sharedRole(wish.role, wanted);
    const refers = wish.type === 'reference' || wish.type === 'multiReference';
    const isLost = refers && wish.target !== undefined && target === undefined && !isText;
    if (isLost && !(role && canHold(role, body))) return undefined;
    return fitsRole(role, { ...wanted, options: [] }, body) ? body : undefined;
  };

  const isThere = (item: SetupItem): boolean => {
    if (item.kind === 'look') return hasLook(item, setup.wishes, whole);
    if (item.kind === 'type') {
      const from = item.choice === 'create' ? published : visible;
      return from.get(objectOf(item) ?? '')?.kind === 'record_type';
    }
    const body = fieldOf(item);
    const ids = new Set(body?.options?.map(({ id }) => id));
    return body !== undefined && Object.values(item.optionIds ?? {}).every((id) => ids.has(id));
  };
  return setup.items
    .filter((item) => item.choice !== 'leave' && !isThere(item))
    .map(({ key }) => key)
    .sort();
}

// ---------- a transform that fits ----------

/**
 * Whether the package lets a transform fill a field of this type. It is asked with a plan of one field:
 * its table of what fits is its own, and a second one here could differ from it.
 */
function fills(transform: Transform, type: FieldBody['type']): boolean {
  const field: PlanField = {
    to: { fieldKey: 'f' },
    from: { constant: '' },
    transform: 'map' in transform ? { ...transform, map: {} } : transform,
    onError: 'skip_value',
  };
  const target: TargetField = {
    key: 'f',
    labels: [],
    type: type as TargetField['type'],
    required: false,
    writable: true,
    indexed: false,
  };
  const issues = planIssues(
    {
      version: 1,
      objects: [{ source: 's', target: { typeKey: 't' }, match: { by: 'link' }, fields: [field] }],
    },
    { tables: [], targets: [{ key: 't', labels: [], fields: [target] }] },
  );
  return !issues.some(({ code }) => code === 'transform_not_for_type');
}

type OptionMap = Record<string, OptionRef>;

/** The option of a field for a key of `optionIds` or, without one, for a label. */
type FindOption = (key: string, label: string) => string | undefined;

function optionFinder(item: SetupItem, body: FieldBody): FindOption {
  const own = new Map(Object.entries(item.optionIds ?? {}));
  const byLabel = new Map<string, string>();
  for (const { id, label } of body.options ?? []) {
    for (const text of Object.values(label)) {
      const key = labelKey(text);
      if (!byLabel.has(key)) byLabel.set(key, id);
    }
  }
  return (key, label) => own.get(key) ?? byLabel.get(labelKey(label));
}

/** The map of the plan with ids; an option that a mapped field lacks stays a new one. */
const withIds = (map: OptionMap, find: FindOption): OptionMap =>
  Object.fromEntries(
    Object.entries(map).map(([cell, ref]) => {
      const id = 'newOption' in ref ? find(labelKey(ref.newOption), ref.newOption) : undefined;
      return [cell, id === undefined ? ref : { optionId: id }];
    }),
  );

/**
 * The map of a column the plan did not read as a choice. The key of a wished option is what a row
 * holds for it, which may be an id: it goes before a label that reads the same.
 */
function mapOfWish(wish: WishField | undefined, find: FindOption): OptionMap {
  const map = new Map<string, OptionRef>();
  const known = new Map<string, string>();
  const found = (wish?.options ?? []).flatMap(({ key, label }) => {
    const id = find(key, label);
    return id === undefined ? [] : [{ key, label, id }];
  });
  for (const { key, id } of found) {
    map.set(key, { optionId: id });
    known.set(key, id);
  }
  for (const { label, id } of found) {
    const name = labelKey(label);
    if ((known.get(name) ?? id) !== id) continue;
    known.set(name, id);
    map.set(label, { optionId: id });
  }
  // The one text no plan keeps (`textIssues` of `plan.ts`): `other` answers for it.
  map.delete('__proto__');
  return Object.fromEntries(map);
}

/** A separator that stands in none of the texts, so that a cell stays one value. */
function separatorFor(texts: readonly string[]): string {
  const isFree = (separator: string) => !texts.some((text) => text.includes(separator));
  const usual = ['||', ';;', '~~', '^^'].find(isFree);
  if (usual !== undefined) return usual;
  // Characters for private use: the texts cannot hold them all.
  for (let code = 0xe000; ; code++) {
    const separator = String.fromCodePoint(code);
    if (isFree(separator)) return separator;
  }
}

/** The transform of a place as it fits the published field. */
function fitting(
  transform: Transform,
  item: SetupItem,
  body: FieldBody,
  wish: WishField | undefined,
): Transform {
  const find = optionFinder(item, body);
  const planned = 'map' in transform ? transform : undefined;
  if (fills(transform, body.type)) {
    return planned ? { ...planned, map: withIds(planned.map, find) } : transform;
  }
  if (body.type === 'text' || body.type === 'longText') return { kind: 'text' };
  if (body.type !== 'choice' && body.type !== 'multiChoice') return transform;
  const map = planned ? withIds(planned.map, find) : mapOfWish(wish, find);
  // As the rules propose it: a value nobody named is asked for in the preview.
  const other = planned?.other ?? 'new';
  if (body.type === 'choice') return { kind: 'choice', map, other };
  const separator = separatorFor([
    ...Object.keys(map),
    ...Object.values(map).flatMap((ref) => ('newOption' in ref ? [ref.newOption] : [])),
    ...(body.options ?? []).flatMap(({ label }) => Object.values(label)),
  ]);
  return { kind: 'multiChoice', separator, map, other };
}

// ---------- the plan ----------

const KEY_MAX = 40;
/** `key`, or with a number at its end, so that it is not in `taken`. */
function freeKey(key: string, taken: ReadonlySet<string>): string {
  let free = key;
  for (let n = 2; taken.has(free); n++) free = `${key.slice(0, KEY_MAX - 1 - `${n}`.length)}_${n}`;
  return free;
}

const scopeOf = ({ target }: Table): string =>
  JSON.stringify('typeKey' in target ? [target.typeKey] : [target.newType.key, 'new']);
const typeKeyOf = ({ target }: Table): string =>
  'typeKey' in target ? target.typeKey : target.newType.key;
/** The key of the value a place gives. */
const valueKey = (to: PlanField['to']): string | undefined =>
  'fieldKey' in to ? to.fieldKey : 'newField' in to ? to.newField.key : undefined;

/**
 * What stays new keeps its key, but where that is the key of something published now, or where two
 * record types of the plan became one and both have a new field with it: a plan may not say so.
 */
function withFreeKeys(plan: IntakePlan, was: IntakePlan, targets: readonly TargetType[]): Table[] {
  const existing = new Map(
    targets.map(({ key, fields }) => [key, new Set(fields.map((field) => field.key))]),
  );
  const newTypes = plan.objects.flatMap(({ target }) => ('newType' in target ? [target] : []));
  const usedTypes = new Set([...existing.keys(), ...newTypes.map(({ newType }) => newType.key)]);
  const typeKeys = new Map<string, string>();
  for (const { key } of newTypes.map(({ newType }) => newType)) {
    if (typeKeys.has(key)) continue;
    const free = existing.has(key) ? freeKey(key, usedTypes) : key;
    typeKeys.set(key, free);
    usedTypes.add(free);
  }
  const tables = plan.objects.map((table): Table => {
    if (!('newType' in table.target)) return table;
    const { key, label } = table.target.newType;
    return { ...table, target: { newType: { key: typeKeys.get(key) ?? key, label } } };
  });

  const typeOf = new Map(tables.map((table) => [table.source, typeKeyOf(table)]));
  /** By record type: every key in use, and what the kept keys of new fields stand for. */
  const scopes = new Map<string, { used: Set<string>; kept: Map<string, string> }>();
  for (const table of tables) {
    const scope = scopeOf(table);
    const there = 'typeKey' in table.target ? existing.get(table.target.typeKey) : undefined;
    const { used } = scopes.get(scope) ?? { used: new Set(there) };
    for (const { to } of table.fields) if ('newField' in to) used.add(to.newField.key);
    scopes.set(scope, { used, kept: new Map() });
  }
  /** By the record type a new field had in the plan of before, and its key there. */
  const given = new Map<string, string>();
  return tables.map((table, o) => {
    const before = was.objects[o] as Table;
    const scope = scopeOf(table);
    const { used, kept } = scopes.get(scope) as { used: Set<string>; kept: Map<string, string> };
    const there = 'typeKey' in table.target ? existing.get(table.target.typeKey) : undefined;
    const keyFor = ({ to, transform }: PlanField): string => {
      const { key, type, label } = (
        to as { newField: { key: string; type: string; label: string } }
      ).newField;
      const own = JSON.stringify([scope, scopeOf(before), key]);
      const had = given.get(own);
      if (had !== undefined) return had;
      const refers = transform.kind === 'reference' ? typeOf.get(transform.object) : undefined;
      const means = JSON.stringify([type, label, refers]);
      const isFree = !there?.has(key) && (kept.get(key) ?? means) === means;
      const free = isFree ? key : freeKey(key, used);
      used.add(free);
      kept.set(free, means);
      given.set(own, free);
      return free;
    };
    const fields = table.fields.map((field): PlanField => {
      if (!('newField' in field.to)) return field;
      return { ...field, to: { newField: { ...field.to.newField, key: keyFor(field) } } };
    });
    const { match } = table;
    if (match.by !== 'field') return { ...table, fields };
    const at = before.fields.findIndex(({ to }) => valueKey(to) === match.fieldKey);
    const now = fields[at] && valueKey(fields[at].to);
    return { ...table, fields, match: now === undefined ? match : { ...match, fieldKey: now } };
  });
}

/**
 * The plan with the published record types, fields and options in the place of the new ones. Keys are
 * read from the published objects by the ids of the items. A place without an item, or whose item is
 * left out, stays new. `targets` are what the plan will be checked against.
 */
export function settledPlan(
  plan: IntakePlan,
  setup: Setup,
  live: {
    whole: readonly LiveObject[];
    seen: readonly LiveObject[];
    targets: readonly TargetType[];
  },
): IntakePlan {
  const published = byId(live.whole);
  const items = new Map(setup.items.map((item) => [item.key, item]));
  const { fields: wished } = wishedBy(setup);
  const places = placesOf(plan, setup.wishes, live.seen);
  const at = (key: string | undefined) => {
    const item = key === undefined ? undefined : items.get(key);
    const object = item && published.get(objectOf(item) ?? '');
    return item && object ? { item, object } : undefined;
  };
  const objects = plan.objects.map((table, o): Table => {
    const place = places.objects[o];
    const type = at(place?.type);
    return {
      ...table,
      target: type ? { typeKey: type.object.key } : table.target,
      fields: table.fields.map((field, f): PlanField => {
        const found = at(place?.fields[f]);
        if (found?.object.kind !== 'field') return field;
        const { item, object } = found;
        const transform = fitting(field.transform, item, object.body, wished.get(item.key));
        return { ...field, to: { fieldKey: object.key }, transform };
      }),
    };
  });
  return { ...plan, objects: withFreeKeys({ ...plan, objects }, plan, live.targets) };
}

// ---------- what the round made ----------

/** What a settled round made, as `intake_setup.made` holds it. */
export interface Made {
  /** The key of the item. */
  item: string;
  objectId?: string;
  /** The ids of the options it added. */
  options?: string[];
  look?: NonNullable<Wishes['look']>;
}

const optionsIn = (live: ReadonlyMap<string, LiveObject>, id: string): Set<string> => {
  const found = live.get(id);
  return new Set(found?.kind === 'field' ? found.body.options?.map((option) => option.id) : []);
};

/**
 * What the items made, where `before` is what was published when they were proposed. An object with an
 * item's own id is of this set-up, also when a later proposal found it by its name and maps to it.
 */
export function madeBy({ items, wishes }: Setup, before: LiveObject[]): Made[] {
  const had = byId(before);
  return items.flatMap((item): Made[] => {
    const id = objectOf(item);
    if (id === undefined) return [];
    if (item.kind === 'look') {
      const { look } = wishes;
      return look && !hasLook(item, wishes, before) ? [{ item: item.key, look }] : [];
    }
    const isOwn = item.kind !== 'options' && id === item.objectId;
    // Without an order a map adds none: what it names there is another item's.
    const adds = isOwn || item.choice === 'create' || item.order !== undefined;
    const old = optionsIn(had, id);
    const named = adds ? new Set(Object.values(item.optionIds ?? {})) : [];
    const options = [...named].filter((option) => !old.has(option));
    if (!isOwn && options.length === 0) return [];
    return [
      {
        item: item.key,
        ...(isOwn && { objectId: id }),
        ...(options.length > 0 && { options }),
      },
    ];
  });
}

// ---------- taking it back ----------

/** The ids of all objects and options of a configuration. */
export function idsOf(live: readonly LiveObject[]): Set<string> {
  const ids = new Set<string>();
  for (const { id, kind, body } of live) {
    ids.add(id);
    if (kind === 'field') for (const option of body.options ?? []) ids.add(option.id);
  }
  return ids;
}

/** Whether the theme has the name and the logo a round gave it (D35). */
function isLookLive(look: NonNullable<Made['look']>, live: LiveObject[]): boolean {
  const item: SetupItem = {
    key: 'look',
    kind: 'look',
    label: '',
    detail: '',
    objectId: '',
    choice: 'create',
    notes: [],
  };
  return hasLook(item, { language: 'en', types: [], fields: [], options: [], look }, live);
}

/** The keys, sorted, of the items of which something that was made is in this configuration. */
export function stillLive(made: readonly Made[], live: LiveObject[]): string[] {
  const ids = idsOf(live);
  return made
    .filter(
      ({ objectId, options = [], look }) =>
        [objectId, ...options].some((id) => id !== undefined && ids.has(id)) ||
        (look !== undefined && isLookLive(look, live)),
    )
    .map(({ item }) => item)
    .sort();
}

/** A run that writes records, as it is stored: nothing of its shape is certain. */
export interface LoadRun {
  isOver: boolean;
  /** Whether it handed over a batch whose outcome it never counted, as when it was cut off. */
  hasBatch: boolean;
  /** `counts.objects`. */
  objects: unknown;
  /** Whether a run that is `done` took it back, and what that one kept: its `counts.undo.kept`. */
  isUndone: boolean;
  kept: unknown;
}

const membersOf = (value: unknown): [string, unknown][] | undefined =>
  typeof value === 'object' && value !== null && !Array.isArray(value)
    ? Object.entries(value)
    : undefined;

/** Whether the run says of every table that it wrote no record. */
function wroteNothing({ isOver, hasBatch, objects }: LoadRun): boolean {
  if (!isOver || hasBatch) return false;
  const tables = membersOf(objects) ?? [];
  return (
    tables.length > 0 &&
    tables.every(([, counts]) => {
      const { created, updated } = (counts ?? {}) as Record<string, unknown>;
      return created === 0 && updated === 0;
    })
  );
}

/**
 * Whether records an undo left are there; those that were `gone` before it are not. An undo that does not
 * say what it kept may have kept some.
 */
const keptSome = (kept: unknown): boolean =>
  membersOf(kept)?.some(([reason, count]) => reason !== 'gone' && count !== 0) ?? true;

/**
 * Whether records of a load may hold on to what a round made (D37). What is not known counts as
 * records: a wrong "no" would take a record type away from under them. The ledger is not asked, for its
 * rows are deleted after 30 days and the records stay.
 */
export const isStanding = (run: LoadRun): boolean =>
  run.isUndone ? keptSome(run.kept) : !wroteNothing(run);

/**
 * Why the loads of a project do not let a round be taken back: `records_stand` while one stands that no
 * undo took back; `records_kept` when all that is left is what an undo kept. Null: none stands.
 */
export type Hold = 'records_stand' | 'records_kept';
export function holdOf(runs: readonly LoadRun[]): Hold | null {
  const standing = runs.filter(isStanding);
  if (standing.length === 0) return null;
  return standing.every(({ isUndone }) => isUndone) ? 'records_kept' : 'records_stand';
}

/** What the last settled round left in the row of a set-up. */
export interface Round {
  made: Made[];
  baseVersion: number | null;
  publishedVersion: number | null;
}

/**
 * Whether a round can be taken back, and by which step next (D32); null: none was settled. A `rollback` is
 * only right for the version this was worked out on: `expectedVersion` names it for the call.
 */
export function undoOf(
  round: Round | null,
  now: { live: LiveObject[]; version: number | null; hold: Hold | null },
): {
  possible: boolean;
  toVersion: number | null;
  expectedVersion: number | null;
  next: 'rollback' | 'revert' | null;
  reason?: 'later_version' | Hold;
} {
  const no = { possible: false, toVersion: null, expectedVersion: null, next: null };
  if (round === null) return no;
  if (now.hold !== null) return { ...no, reason: now.hold };
  // Whoever rolled back, and also when the client was cut off after it: the number is a new one then.
  if (stillLive(round.made, now.live).length === 0) {
    return { possible: true, toVersion: null, expectedVersion: null, next: 'revert' };
  }
  const { baseVersion, publishedVersion } = round;
  if (baseVersion === null || publishedVersion !== now.version) {
    return { ...no, reason: 'later_version' };
  }
  return {
    possible: true,
    toVersion: baseVersion,
    expectedVersion: publishedVersion,
    next: 'rollback',
  };
}
