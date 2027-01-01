// The profile of a system: the data that says how the tables of its export become records (design
// part 40, 14.3 and M15). A profile names record types only as keys. Every name in it is looked up
// in a Map or a Set: `constructor` is a name like any other.
import { z } from 'zod';
import { normalizeName } from './headers.ts';
import { planSchema } from './plan.ts';
import type { PlanField, PlanObject } from './types.ts';

export interface Profile {
  id: string;
  version: 1;
  system: { name: string; kind: 'crm' | 'field_service' | 'address_book' | 'sheet' };
  tables: ProfileTable[]; // 1 to 40
  notes?: Record<string, string>; // by language code
}

/** A table of the export: what it is known by, and the records it becomes or why it becomes none. */
export type ProfileTable = {
  id: string;
  recognise: {
    /** The table is known when each of these groups has a column. */
    required: string[][];
    optional?: string[][];
    /** Decides only between two tables that fit equally well. */
    fileNames?: string[];
  };
} & (
  | {
      /**
       * `source` is the table's own `id`. A column is named by the id of its alias group, which is
       * the first alias. Fields with one `to` are alternatives: the first usable one is used. An
       * empty `currency.fixed` or `zone` is the workspace's.
       */
      object: PlanObject;
      override?: Override[];
    }
  | { leaveOut: true; reason: string }
);

/** A word of the column `by` that decides the choice field `to`, whatever its own column says. */
interface Override {
  to: string;
  by: string;
  map: Record<string, string>; // the source's word -> option id
}

/** The largest size of each part of a profile; `bytes` is the whole as JSON in UTF-8. */
const LIMITS = {
  tables: 40,
  groups: 300, // a table, required and optional together
  aliases: 40, // a group
  overrides: 5, // a table
  overrideMap: 100,
  reason: 200,
  note: 2000,
  bytes: 262_144,
} as const;

const name = z.string().min(1);
/** One of over 10,000 signs is refused with the others: no header of a file could equal it. */
const normalized = name.refine(
  (text) => normalizeName(text) === text,
  'not in the form of normalizeHeader',
);

/** zod leaves a key `__proto__` out of a record without a word; here it is refused. */
const PROTO = 'the key __proto__';
const hasProto = (value: unknown) =>
  typeof value === 'object' && value !== null && Object.hasOwn(value, '__proto__');
const ownKeys = z.unknown().refine((value) => !hasProto(value), PROTO);

const member = (value: unknown, key: string): unknown =>
  typeof value === 'object' && value !== null ? Reflect.get(value, key) : undefined;

/** The plan's own schema; the maps of its choices are looked at first, for the one key of them. */
const planObject = z
  .unknown()
  .superRefine((object, ctx) => {
    const fields = member(object, 'fields');
    if (!Array.isArray(fields)) return;
    fields.forEach((field, f) => {
      if (hasProto(member(member(field, 'transform'), 'map'))) {
        const path = ['fields', f, 'transform', 'map'];
        ctx.addIssue({ code: 'custom', path, message: PROTO });
      }
    });
  })
  .pipe(planSchema.shape.objects.element);

const groups = z.array(z.array(normalized).min(1).max(LIMITS.aliases));

const recognise = z
  .strictObject({
    required: groups.min(1),
    optional: groups.optional(),
    fileNames: z.array(normalized).optional(),
  })
  .superRefine(({ required, optional = [] }, ctx) => {
    if (required.length + optional.length > LIMITS.groups) {
      ctx.addIssue({ code: 'custom', message: `more than ${LIMITS.groups} groups` });
    }
    const seen = new Set<string>();
    for (const [member, list] of Object.entries({ required, optional })) {
      list.forEach((aliases, g) => {
        aliases.forEach((alias, a) => {
          if (seen.has(alias)) {
            ctx.addIssue({ code: 'custom', path: [member, g, a], message: 'alias used twice' });
          }
          seen.add(alias);
        });
      });
    }
  });

const override = z.strictObject({
  to: name,
  by: name,
  map: ownKeys
    .pipe(z.record(z.string(), name))
    .refine(
      (map) => Object.keys(map).length <= LIMITS.overrideMap,
      `more than ${LIMITS.overrideMap} entries`,
    ),
});

const profileTable = z.discriminatedUnion('leaveOut', [
  z.strictObject({
    id: name,
    recognise,
    leaveOut: z.undefined().optional(),
    object: planObject,
    override: z.array(override).max(LIMITS.overrides).optional(),
  }),
  z.strictObject({
    id: name,
    recognise,
    leaveOut: z.literal(true),
    reason: z.string().min(1).max(LIMITS.reason),
  }),
]);

type Path = (string | number)[];
type Refuse = (path: Path, message: string) => void;
type RecordTable = Extract<ProfileTable, { object: PlanObject }>;

/** What the parts of a profile say of one another, looked up by table id. */
interface Known {
  /** The ids of the alias groups of every table that becomes records. */
  groups: Map<string, Set<string>>;
  leftOut: Set<string>;
}

/** The key of the field that `to` names; `ownerId` is no field. */
function fieldKey(to: PlanField['to']): string | undefined {
  if ('fieldKey' in to) return to.fieldKey;
  return 'newField' in to ? to.newField.key : undefined;
}

/** Every group id and table id that an object names must be there. */
function checkObject({ id, object }: RecordTable, known: Known, refuse: Refuse): void {
  const checkGroup = (table: string, group: string, path: Path) => {
    if (!known.groups.get(table)?.has(group)) refuse(path, `no alias group ${group} in ${table}`);
  };
  if (object.source !== id) refuse(['source'], 'not the id of the table');
  if (object.sourceId !== undefined) checkGroup(id, object.sourceId, ['sourceId']);
  object.fields.forEach(({ from, transform }, f) => {
    if ('column' in from) checkGroup(id, from.column, ['fields', f, 'from', 'column']);
    if ('columns' in from) {
      from.columns.forEach((column, c) => {
        checkGroup(id, column, ['fields', f, 'from', 'columns', c]);
      });
    }
    const path = ['fields', f, 'transform'];
    if (transform.kind === 'money' && 'column' in transform.currency) {
      checkGroup(id, transform.currency.column, [...path, 'currency', 'column']);
    }
    if (transform.kind !== 'reference') return;
    if (!known.groups.has(transform.object)) {
      const why = known.leftOut.has(transform.object) ? 'a table left out' : 'no such table';
      refuse([...path, 'object'], why);
    } else if (transform.by !== 'sourceId') {
      checkGroup(transform.object, transform.by.column, [...path, 'by', 'column']);
    }
  });
}

/** An override decides a field that is a choice of one column in every alternative. */
function checkOverrides(table: RecordTable, known: Known, refuse: Refuse): void {
  table.override?.forEach(({ to, by }, o) => {
    const fields = table.object.fields.filter((field) => fieldKey(field.to) === to);
    const choices = fields.filter(
      ({ from, transform }) => transform.kind === 'choice' && 'column' in from,
    );
    if (fields.length === 0 || choices.length < fields.length) {
      refuse([o, 'to'], 'not a choice field of one column');
    }
    if (!known.groups.get(table.id)?.has(by)) {
      refuse([o, 'by'], `no alias group ${by} in ${table.id}`);
    }
  });
}

/** The checks between the tables of a profile. */
function checkTables(tables: readonly ProfileTable[], refuse: Refuse): void {
  const known: Known = { groups: new Map(), leftOut: new Set() };
  const ids = new Set<string>();
  tables.forEach((table, t) => {
    const { id, recognise } = table;
    if (ids.has(id)) refuse([t, 'id'], 'table id used twice');
    ids.add(id);
    if (!('object' in table)) {
      known.leftOut.add(id);
      return;
    }
    const all = [...recognise.required, ...(recognise.optional ?? [])];
    known.groups.set(id, new Set(all.flatMap((aliases) => aliases.slice(0, 1))));
  });
  tables.forEach((table, t) => {
    if (!('object' in table)) return;
    checkObject(table, known, (path, message) => refuse([t, 'object', ...path], message));
    checkOverrides(table, known, (path, message) => refuse([t, 'override', ...path], message));
  });
}

/**
 * The shape of `Profile` and the agreement of its parts: an unknown member is refused at every
 * depth. The `object` of a table is checked by the plan's own schema. What only the file or the
 * workspace can tell (whether a type, a field or an option exists, the open currency and zone) is
 * the matter of `planIssues`, once a plan is made. As with `planSchema`, the `path` of an error may
 * hold a word of a map, which is a text of cells: whoever logs an error leaves `path` out.
 */
export const profileSchema = z
  .strictObject({
    id: name,
    version: z.literal(1),
    system: z.strictObject({
      name,
      kind: z.enum(['crm', 'field_service', 'address_book', 'sheet']),
    }),
    tables: z.array(profileTable).min(1).max(LIMITS.tables),
    notes: ownKeys
      .pipe(z.record(z.string().regex(/^[a-z]{2}$/), z.string().max(LIMITS.note)))
      .optional(),
  })
  .superRefine((profile, ctx) => {
    checkTables(profile.tables, (path, message) => {
      ctx.addIssue({ code: 'custom', path: ['tables', ...path], message });
    });
    if (new TextEncoder().encode(JSON.stringify(profile)).length > LIMITS.bytes) {
      ctx.addIssue({ code: 'custom', message: `the profile is over ${LIMITS.bytes} bytes` });
    }
  });
