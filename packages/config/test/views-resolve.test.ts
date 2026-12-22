// Views in the result (T09BS02, design part 9, 2.36, section 5; configuration.md §5.11; KC7): a
// view is given to a user only when `views.core` is on, its `roles` (if any) name a held role, its
// record type is kept for the user, and every field it names is a system field or a field of that
// type the user sees. The cases run on apps-template-v2 with a tenant document written here: the
// role agent does not see `priority`, a role `x_auditor` reads tickets without `subject`, a role
// `x_guest` has no rules, and a record type `x_secret` is read by the admin only. Which fields each
// role set sees is stated by the table `SEEN` below, never computed by the code under test; one
// case checks the table against `buildAccessPolicy` of `@erp/permissions`. KC7 counts the kept
// views that name a field outside their type's `fields` over every case: it must stay 0.
import { buildAccessPolicy } from '@erp/permissions';
import { FIELD_TYPES, type FieldTypeKey, SYSTEM_FIELDS } from '@erp/records/model';
import { afterAll, describe, expect, it } from 'vitest';
import {
  type ConfigDoc,
  type ConfigInput,
  type ConfigLayer,
  type ConfigObject,
  effectiveConfig,
  type ResolvedConfig,
  type ResolvedView,
  resolveConfig,
  rolesOf,
  stackIssues,
  type ViewBody,
} from '../src/index.ts';
import { fixture } from './contract/helpers.ts';

const v2 = fixture<{ templateId: string; version: number; doc: ConfigDoc }>(
  'apps-template-v2',
  'v2',
);
const LAYER: ConfigLayer = { templateId: v2.templateId, version: v2.version, doc: v2.doc };
const USER = { id: '0190f1aa-0000-7000-8000-000000000001' };
const VIEWS = 'views.core';

const TICKET = '0190f100-0000-7000-8000-000000003101';
const SUBJECT = '0190f100-0000-7000-8000-000000003201';
const STATUS = '0190f100-0000-7000-8000-000000003202';
const PRIORITY = '0190f100-0000-7000-8000-000000003203';
const ADMIN = '0190f100-0000-7000-8000-000000003501';
const AGENT = '0190f100-0000-7000-8000-000000003502';
/** The view of the template: open tickets; names subject, status and `createdAt`. */
const TEMPLATE_VIEW = '0190f100-0000-7000-8000-000000003e01';

const id = (n: number): string => `0190f109-0000-7000-8000-${String(n).padStart(12, '0')}`;
const AUDITOR = id(901);
const GUEST = id(902);
const SECRET = id(911);
const CODE = id(912);
const VIEW = id(950);

const bodyOf = (objectId: string): unknown => {
  const o = v2.doc.objects.find((x) => x.id === objectId) as { body: unknown } | undefined;
  if (!o) throw new Error(`no object ${objectId} in apps-template-v2`);
  return structuredClone(o.body);
};
const revOf = (objectId: string): number =>
  (v2.doc.objects.find((x) => x.id === objectId) as { rev: number }).rev;
/** A tenant override of an object of the template, with its whole new body. */
const override = (objectId: string, kind: string, key: string, body: unknown): ConfigObject =>
  ({
    id: objectId,
    kind,
    key,
    rev: 1,
    base: { layer: v2.templateId, rev: revOf(objectId) },
    body,
  }) as ConfigObject;

const ALL = { allow: true };
const agentBody = bodyOf(AGENT) as { rules: Record<string, Record<string, unknown>> };
agentBody.rules[TICKET] = { ...agentBody.rules[TICKET], fields: { [PRIORITY]: 'hidden' } };
const adminBody = bodyOf(ADMIN) as { rules: Record<string, unknown> };
adminBody.rules[SECRET] = { read: ALL, create: ALL, update: ALL, delete: ALL };

/** The tenant document every case starts from. */
const BASE_OBJECTS: ConfigObject[] = [
  override(AGENT, 'role', 'agent', agentBody),
  override(ADMIN, 'role', 'admin', adminBody),
  {
    id: AUDITOR,
    kind: 'role',
    key: 'x_auditor',
    rev: 1,
    body: {
      name: { en: 'Auditor' },
      grants: {},
      rules: { [TICKET]: { read: ALL, fields: { [SUBJECT]: 'hidden' } } },
    },
  } as ConfigObject,
  {
    id: GUEST,
    kind: 'role',
    key: 'x_guest',
    rev: 1,
    body: { name: { en: 'Guest' }, grants: {}, rules: {} },
  } as ConfigObject,
  {
    id: SECRET,
    kind: 'record_type',
    key: 'x_secret',
    rev: 1,
    body: { name: { en: 'Secret' }, pluralName: { en: 'Secrets' }, storage: 'json' },
  } as ConfigObject,
  {
    id: CODE,
    kind: 'field',
    key: 'x_code',
    rev: 1,
    body: { typeId: SECRET, type: 'text', name: { en: 'Code' }, order: 10 },
  } as ConfigObject,
];

const viewObject = (objectId: string, key: string, body: ViewBody): ConfigObject =>
  ({ id: objectId, kind: 'view', key, rev: 1, body }) as ConfigObject;
const stackWith = (...extra: ConfigObject[]): { layers: ConfigLayer[]; doc: ConfigDoc } => ({
  layers: [LAYER],
  doc: { schemaVersion: 2, objects: [...BASE_OBJECTS, ...extra] } as ConfigDoc,
});

// ---------- what each role set sees of a ticket (stated, not computed) ----------

type RoleSet =
  | 'none'
  | 'admin'
  | 'agent'
  | 'x_auditor'
  | 'agent+x_auditor'
  | 'admin+agent'
  | 'x_guest';
const ROLES: Record<RoleSet, string[]> = {
  none: [],
  admin: [ADMIN],
  agent: [AGENT],
  x_auditor: [AUDITOR],
  // hidden in one held role, seen in the other: seen
  'agent+x_auditor': [AGENT, AUDITOR],
  'admin+agent': [ADMIN, AGENT],
  x_guest: [GUEST],
};
/** Whether the role set reads tickets at all, and the custom fields of a ticket it does not see. */
const SEEN: Record<RoleSet, { reads: boolean; hidden: string[] }> = {
  none: { reads: false, hidden: [] },
  admin: { reads: true, hidden: [] },
  agent: { reads: true, hidden: [PRIORITY] },
  x_auditor: { reads: true, hidden: [SUBJECT] },
  'agent+x_auditor': { reads: true, hidden: [] },
  'admin+agent': { reads: true, hidden: [] },
  x_guest: { reads: false, hidden: [] },
};
const ROLE_SETS = Object.keys(ROLES) as RoleSet[];

/** The fields of a ticket by name: the three custom ones and the system field `createdAt`. */
const TICKET_FIELDS: { name: string; field: string; type: FieldTypeKey; system: boolean }[] = [
  { name: 'subject', field: SUBJECT, type: 'text', system: false },
  { name: 'status', field: STATUS, type: 'choice', system: false },
  { name: 'priority', field: PRIORITY, type: 'number', system: false },
  { name: 'createdAt', field: 'createdAt', type: SYSTEM_FIELDS.createdAt.type, system: true },
];
const CUSTOM = TICKET_FIELDS.filter((f) => !f.system).map((f) => f.field);

/** Whether a role set sees a field of a ticket: it reads tickets, and the field is not hidden. */
const sees = (set: RoleSet, field: string): boolean =>
  SEEN[set].reads && (Object.hasOwn(SYSTEM_FIELDS, field) || !SEEN[set].hidden.includes(field));

// ---------- the views of every place ----------

type Place = 'filter' | 'sort' | 'columns' | 'groupBy' | 'thenBy' | 'sum';
const PLACES: Place[] = ['filter', 'sort', 'columns', 'groupBy', 'thenBy', 'sum'];

/** A grouping by a field the record store accepts: with a period where the type has periods. */
const groupOf = (field: string, type: FieldTypeKey): ViewBody['groupBy'] =>
  FIELD_TYPES[type].periods ? { field, period: 'month' } : { field };

/**
 * A view that names `field` in `place` and nothing the role sets do not all see besides it, or
 * null when the record store refuses the field there (`sum` only on a number).
 */
function viewAt(place: Place, f: (typeof TICKET_FIELDS)[number]): ViewBody | null {
  const base = { name: { en: `${f.name} in ${place}` }, typeId: TICKET };
  switch (place) {
    case 'filter':
      return { ...base, filter: { v: 1, root: { op: 'empty', arg: { field: f.field } } } };
    case 'sort':
      return { ...base, sort: [{ field: f.field, dir: 'asc' }] };
    case 'columns':
      return { ...base, columns: [f.field] };
    case 'groupBy':
      return { ...base, groupBy: groupOf(f.field, f.type), measures: [{ fn: 'count' }] };
    case 'thenBy': {
      // The first grouping names a field every reader sees.
      const first = f.system ? { field: STATUS } : groupOf('createdAt', 'dateTime');
      return {
        ...base,
        groupBy: first,
        thenBy: groupOf(f.field, f.type),
        measures: [{ fn: 'count' }],
      };
    }
    case 'sum':
      return FIELD_TYPES[f.type].totalable
        ? { ...base, measures: [{ fn: 'sum', field: f.field }] }
        : null;
  }
}

const GENERATED = ROLE_SETS.flatMap((set) =>
  TICKET_FIELDS.flatMap((f) =>
    PLACES.flatMap((place) => {
      const body = viewAt(place, f);
      return body === null ? [] : [{ set, name: f.name, field: f.field, place, body }];
    }),
  ),
);

// ---------- KC7 over every case ----------

/** The ids of every live field of every type, from the effective configuration of a stack. */
const fieldIdsOf = (stack: { layers: ConfigLayer[]; doc: ConfigDoc }): Set<string> =>
  new Set(
    effectiveConfig(stack)
      .objects.filter((o) => o.kind === 'field')
      .map((o) => o.id),
  );
/** Every string anywhere in a value: an oracle that does not share the code under test. */
function stringsIn(value: unknown): string[] {
  if (typeof value === 'string') return [value];
  if (Array.isArray(value)) return value.flatMap(stringsIn);
  if (value !== null && typeof value === 'object') return Object.values(value).flatMap(stringsIn);
  return [];
}
let kc7 = 0;
let kc7Views = 0;
/**
 * Resolves a stack for a role set and counts, for KC7, every kept view that names the id of a live
 * field outside its type's `fields`, or that carries `roles`.
 */
function resolve(
  stack: { layers: ConfigLayer[]; doc: ConfigDoc },
  roles: readonly string[],
  features: readonly string[] = [VIEWS],
): ResolvedConfig {
  const input: ConfigInput = { ...stack, features };
  const result = resolveConfig(input, roles, USER);
  const allFields = fieldIdsOf(stack);
  for (const view of result.views ?? []) {
    kc7Views += 1;
    const type = result.recordTypes.find((t) => t.id === view.typeId);
    const shown = new Set(type?.fields.map((f) => f.id) ?? []);
    const outside = stringsIn(view).filter((s) => allFields.has(s) && !shown.has(s));
    if (type === undefined || outside.length > 0 || 'roles' in view) kc7 += 1;
  }
  return result;
}
const viewIds = (result: ResolvedConfig): string[] => (result.views ?? []).map((v) => v.id);

afterAll(() => {
  // KC7 = 0: no kept view of any case names a field its user does not see.
  expect(kc7Views).toBeGreaterThan(0);
  expect(kc7).toBe(0);
});

describe('the fixture of the views cases', () => {
  it('has no issue, and every generated view adds none', () => {
    expect(stackIssues(stackWith())).toEqual([]);
    for (const g of GENERATED) {
      expect(
        stackIssues(stackWith(viewObject(VIEW, 'x_case', g.body))),
        `${g.name} in ${g.place}`,
      ).toEqual([]);
    }
  });

  it('states for each role set the hidden fields that buildAccessPolicy computes', () => {
    const { objects } = effectiveConfig(stackWith());
    for (const set of ROLE_SETS) {
      const policy = buildAccessPolicy(rolesOf({ objects }, ROLES[set]), USER);
      const ticket = Object.hasOwn(policy.types, TICKET) ? policy.types[TICKET] : undefined;
      expect(ticket?.read.allow === true, set).toBe(SEEN[set].reads);
      if (SEEN[set].reads)
        expect([...(ticket?.hidden ?? [])].sort(), set).toEqual(SEEN[set].hidden);
    }
  });

  it('generates at least 90 cases', () => {
    expect(GENERATED.length).toBeGreaterThanOrEqual(90);
    expect(new Set(GENERATED.map((g) => g.place))).toEqual(new Set(PLACES));
  });
});

describe('a generated view for each role set, field and place (§5.11)', () => {
  it.each(GENERATED)('$set: $name in $place', ({ set, field, body }) => {
    const result = resolve(stackWith(viewObject(VIEW, 'x_case', body)), ROLES[set]);
    const ticket = result.recordTypes.find((t) => t.id === TICKET);
    // `ticket.fields` is what the table says the role set sees
    expect(ticket !== undefined).toBe(SEEN[set].reads);
    if (ticket) {
      expect(ticket.fields.map((f) => f.id).sort()).toEqual(
        CUSTOM.filter((c) => !SEEN[set].hidden.includes(c)).sort(),
      );
    }
    // the view is given exactly when the type is kept and the field is seen
    const expected = SEEN[set].reads && sees(set, field);
    expect(viewIds(result).includes(VIEW)).toBe(expected);
    // the template's view names subject, status and createdAt
    expect(viewIds(result).includes(TEMPLATE_VIEW)).toBe(
      sees(set, SUBJECT) && sees(set, STATUS) && sees(set, 'createdAt'),
    );
    if (expected) {
      const kept = result.views?.find((v) => v.id === VIEW);
      expect(kept).toEqual({ id: VIEW, key: 'x_case', ...body });
    }
  });
});

describe('the three cases of design part 9, section 5', () => {
  /** A view of visible fields with `priority` in one place only. */
  const withPriority: ViewBody[] = [
    {
      name: { en: 'f' },
      typeId: TICKET,
      columns: [SUBJECT],
      filter: { v: 1, root: { op: 'gte', left: { field: PRIORITY }, right: { value: 3 } } },
    },
    {
      name: { en: 's' },
      typeId: TICKET,
      columns: [SUBJECT, STATUS],
      sort: [
        { field: STATUS, dir: 'asc' },
        { field: PRIORITY, dir: 'desc' },
      ],
    },
    { name: { en: 'c' }, typeId: TICKET, columns: [SUBJECT, PRIORITY, STATUS] },
    {
      name: { en: 'g' },
      typeId: TICKET,
      groupBy: { field: PRIORITY },
      measures: [{ fn: 'count' }],
    },
    {
      name: { en: 't' },
      typeId: TICKET,
      groupBy: { field: STATUS },
      thenBy: { field: PRIORITY },
      measures: [{ fn: 'count' }],
    },
    {
      name: { en: 'm' },
      typeId: TICKET,
      groupBy: { field: STATUS },
      measures: [{ fn: 'count' }, { fn: 'sum', field: PRIORITY }],
    },
    { name: { en: 'a' }, typeId: TICKET, measures: [{ fn: 'avg', field: PRIORITY }] },
  ];

  it.each(withPriority.map((body, i) => ({ i, body })))(
    'a hidden field in one place drops the whole view ($i)',
    ({ body }) => {
      const stack = stackWith(viewObject(VIEW, 'x_case', body));
      expect(stackIssues(stack)).toEqual([]);
      expect(viewIds(resolve(stack, [AGENT]))).not.toContain(VIEW);
      expect(viewIds(resolve(stack, [ADMIN]))).toContain(VIEW);
      expect(viewIds(resolve(stack, [AGENT, AUDITOR]))).toContain(VIEW);
      // not even in part: no view the agent is given names the field (the template's list block
      // names it in its settings, which §5.9 passes on as stored)
      expect(JSON.stringify(resolve(stack, [AGENT]).views ?? [])).not.toContain(PRIORITY);
    },
  );

  it('gives a view with roles only to a holder of one of them, without its roles', () => {
    const body: ViewBody = {
      name: { en: 'For auditors' },
      typeId: TICKET,
      columns: [STATUS, 'createdAt'],
      roles: [AUDITOR, GUEST],
    };
    const stack = stackWith(viewObject(VIEW, 'x_case', body));
    expect(stackIssues(stack)).toEqual([]);
    expect(viewIds(resolve(stack, [AGENT]))).not.toContain(VIEW);
    expect(viewIds(resolve(stack, [ADMIN]))).not.toContain(VIEW);
    expect(viewIds(resolve(stack, []))).not.toContain(VIEW);
    // x_guest holds a named role but reads no ticket
    expect(viewIds(resolve(stack, [GUEST]))).not.toContain(VIEW);
    for (const roles of [[AUDITOR], [AGENT, AUDITOR]]) {
      const kept = resolve(stack, roles).views?.find((v) => v.id === VIEW);
      expect(kept).toEqual({
        id: VIEW,
        key: 'x_case',
        name: body.name,
        typeId: TICKET,
        columns: body.columns,
      });
      expect(kept && 'roles' in kept).toBe(false);
    }
  });

  it('gives no view when views.core is off', () => {
    const stack = stackWith(
      viewObject(VIEW, 'x_case', { name: { en: 'v' }, typeId: TICKET, columns: [STATUS] }),
    );
    for (const set of ROLE_SETS) {
      for (const features of [[], ['apps.tickets'], ['views.coreX', 'views']]) {
        const result = resolve(stack, ROLES[set], features);
        expect('views' in result, set).toBe(false);
      }
      // with the feature on, the same stack gives them (`open_tickets` before `x_case`)
      const on = !SEEN[set].reads ? [] : sees(set, SUBJECT) ? [TEMPLATE_VIEW, VIEW] : [VIEW];
      expect(viewIds(resolve(stack, ROLES[set])), set).toEqual(on);
    }
  });
});

describe('a view on a record type the user cannot see', () => {
  it('is given to the admin, who reads the type, and to nobody else', () => {
    const body: ViewBody = { name: { en: 'Codes' }, typeId: SECRET, columns: [CODE, 'createdAt'] };
    const stack = stackWith(viewObject(VIEW, 'x_codes', body));
    expect(stackIssues(stack)).toEqual([]);
    for (const set of ROLE_SETS) {
      const result = resolve(stack, ROLES[set]);
      const readsSecret = set === 'admin' || set === 'admin+agent';
      expect(
        result.recordTypes.some((t) => t.id === SECRET),
        set,
      ).toBe(readsSecret);
      expect(viewIds(result).includes(VIEW), set).toBe(readsSecret);
    }
  });

  it('is not given when its type names no live record type (a missing_ref, resolved all the same)', () => {
    const body: ViewBody = { name: { en: 'Gone' }, typeId: id(999), columns: ['createdAt'] };
    const stack = stackWith(viewObject(VIEW, 'x_gone', body));
    expect(stackIssues(stack).map((i) => i.code)).toContain('missing_ref');
    for (const set of ROLE_SETS)
      expect(viewIds(resolve(stack, ROLES[set])), set).not.toContain(VIEW);
  });
});

describe('the member views', () => {
  const simple = (name: string): ViewBody => ({
    name: { en: name },
    typeId: TICKET,
    columns: [STATUS],
  });

  it('orders the kept views by key, then id', () => {
    const [A, B, C, D] = [id(961), id(962), id(963), id(964)];
    // two views share a key (a duplicate_key issue, which resolves by the rules all the same)
    const stack = stackWith(
      viewObject(D, 'x_b', simple('d')),
      viewObject(A, 'x_c', simple('a')),
      viewObject(C, 'x_a', simple('c')),
      viewObject(B, 'x_b', simple('b')),
    );
    const views = resolve(stack, [ADMIN]).views ?? [];
    expect(views.map((v) => [v.key, v.id])).toEqual([
      ['open_tickets', TEMPLATE_VIEW],
      ['x_a', C],
      ['x_b', B],
      ['x_b', D],
      ['x_c', A],
    ]);
  });

  it('is absent when no view is kept, never an empty list', () => {
    const stack = stackWith(viewObject(VIEW, 'x_case', simple('v')));
    for (const roles of [[], [GUEST]]) expect('views' in resolve(stack, roles)).toBe(false);
    // the auditor does not see subject, which both the template's view and this one name
    const hidden = stackWith(
      viewObject(VIEW, 'x_case', { name: { en: 'v' }, typeId: TICKET, columns: [SUBJECT] }),
    );
    expect('views' in resolve(hidden, [AUDITOR])).toBe(false);
  });

  it('leaves the rest of the result unchanged, with or without views', () => {
    const stack = stackWith(viewObject(VIEW, 'x_case', simple('v')));
    const bare = {
      layers: [
        { ...LAYER, doc: { ...v2.doc, objects: v2.doc.objects.filter((o) => o.kind !== 'view') } },
      ],
      doc: { schemaVersion: 2, objects: BASE_OBJECTS } as ConfigDoc,
    };
    for (const set of ROLE_SETS) {
      const on = resolve(stack, ROLES[set]);
      const { views, ...rest } = on;
      expect(rest).toEqual(resolve(stack, ROLES[set], []));
      expect(rest).toEqual(resolve(bare, ROLES[set], [VIEWS]));
      expect('views' in resolve(bare, ROLES[set], [VIEWS])).toBe(false);
      for (const view of views ?? []) expect('roles' in view).toBe(false);
      expect(views === undefined).toBe(!SEEN[set].reads);
    }
  });

  it('keeps the members of a view as stored, each one only when the view has it', () => {
    const full: ViewBody = {
      name: { en: 'Everything', de: 'Alles' },
      typeId: TICKET,
      filter: { v: 1, root: { op: 'eq', left: { field: STATUS }, right: { value: 'open' } } },
      sort: [{ field: 'createdAt', dir: 'desc' }],
      columns: [SUBJECT, STATUS, PRIORITY],
      groupBy: { field: STATUS },
      thenBy: groupOf('createdAt', 'dateTime'),
      measures: [{ fn: 'count' }, { fn: 'sum', field: PRIORITY }],
      roles: [ADMIN],
    };
    const stack = stackWith(viewObject(VIEW, 'x_full', full));
    expect(stackIssues(stack)).toEqual([]);
    const kept = resolve(stack, [ADMIN]).views?.find((v) => v.id === VIEW);
    const { roles: _roles, ...stored } = full;
    const expected: ResolvedView = { id: VIEW, key: 'x_full', ...stored };
    expect(kept).toEqual(expected);
    expect(Object.keys(kept ?? {})).toEqual([
      'id',
      'key',
      'name',
      'typeId',
      'filter',
      'sort',
      'columns',
      'groupBy',
      'thenBy',
      'measures',
    ]);
  });
});
