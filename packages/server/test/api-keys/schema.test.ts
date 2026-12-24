// What a key learns about the schema (docs/design/part-09.md 2.13; step T09AS04): for each role
// the record types a member with that role gets from `resolveConfig`, the conditions on the user
// made the one no record meets. The stack is the CRM template with, in the tenant's own document,
// roles that hide the input of a computed field and fields and a rule that read something hidden.
// Pure: no database.
import { join } from 'node:path';
import {
  type ConfigDoc,
  type ConfigInput,
  type ConfigObject,
  effectiveConfig,
  type ResolvedRecordType,
  resolveConfig,
  rolesOf,
} from '@erp/config';
import { describe, expect, it } from 'vitest';
import { readTemplate, templatesDir } from '../../../../tools/seed/templates.mjs';
import { serviceRecordTypes } from '../../src/api-keys/schema.ts';

const crm = readTemplate(join(templatesDir, 'crm')) as { id: string; doc: ConfigDoc };
const idOf = (kind: ConfigObject['kind'], key: string, typeId?: string): string => {
  const found = (crm.doc.objects as ConfigObject[]).find(
    (o) =>
      o.kind === kind &&
      o.key === key &&
      (typeId === undefined || (o.body as { typeId?: string }).typeId === typeId),
  );
  if (!found) throw new Error(`crm has no ${kind} ${key}`);
  return found.id;
};

const DEAL = idOf('record_type', 'deal');
const QUOTE = idOf('record_type', 'quote');
const LINE = idOf('record_type', 'quote_line');
const AMOUNT = idOf('field', 'amount', DEAL);
/** `amount` of a line is computed from it, and the `total` of a quote from the amounts. */
const UNIT_PRICE = idOf('field', 'unit_price', LINE);
const LINE_AMOUNT = idOf('field', 'amount', LINE);
const QUOTE_TOTAL = idOf('field', 'total', QUOTE);

const own = (n: string) => `0190f300-0000-7000-8000-00000000a${n}`;
const LIMITED = own('401');
const PRICELESS = own('402');
const PERSONAL = own('403');
const SECRET = own('404');
const OVER_SECRET = own('405');
const DEFAULTED = own('406');
const SHOWN_WHEN = own('407');
const PLAIN_RULE = own('408');
const SECRET_RULE = own('409');
const NOTE_TYPE = own('410');

const USER = '0190f300-0000-7000-8000-00000000b001';
const allow = { allow: true };
const when = (root: unknown) => ({ allow: true, when: { v: 1, root } });
const role = (id: string, key: string, rules: Record<string, unknown>) => ({
  id,
  kind: 'role',
  key,
  rev: 1,
  body: { name: { en: key }, grants: {}, rules },
});
const field = (id: string, key: string, order: number, body: Record<string, unknown>) => ({
  id,
  kind: 'field',
  key,
  rev: 1,
  body: { typeId: NOTE_TYPE, name: { en: key }, order, ...body },
});

const objects = [
  {
    id: NOTE_TYPE,
    kind: 'record_type',
    key: 'x_note',
    rev: 1,
    body: {
      name: { en: 'Note' },
      pluralName: { en: 'Notes' },
      storage: 'json',
      rules: [
        {
          id: PLAIN_RULE,
          check: 'LEN(x_defaulted) < 100',
          message: { en: 'Too long' },
          fieldId: SECRET,
        },
        { id: SECRET_RULE, check: 'x_secret < 100', message: { en: 'Too much' } },
      ],
    },
  },
  field(SECRET, 'x_secret', 1, { type: 'number' }),
  field(OVER_SECRET, 'x_over_secret', 2, {
    type: 'number',
    computed: { formula: 'x_secret * 2' },
  }),
  field(DEFAULTED, 'x_defaulted', 3, { type: 'text', defaultValue: { formula: '"a"' } }),
  field(SHOWN_WHEN, 'x_shown_when', 4, { type: 'text', showWhen: { formula: 'x_secret > 1' } }),
  role(LIMITED, 'x_limited', {
    [DEAL]: { read: allow, create: allow, update: allow, fields: { [AMOUNT]: 'hidden' } },
    [NOTE_TYPE]: {
      read: when({
        op: 'or',
        args: [
          { op: 'eq', left: { field: 'ownerId' }, right: { var: 'user.id' } },
          { op: 'eq', left: { field: DEFAULTED }, right: { value: 'open' } },
        ],
      }),
      // A condition over the hidden field: `opaque`, for the member and for the key.
      update: when({ op: 'gt', left: { field: SECRET }, right: { value: 1 } }),
      fields: { [SECRET]: 'hidden', [DEFAULTED]: 'readonly' },
    },
  }),
  role(PRICELESS, 'x_priceless', {
    [QUOTE]: { read: allow },
    [LINE]: { read: allow, create: allow, fields: { [UNIT_PRICE]: 'hidden' } },
  }),
  role(PERSONAL, 'x_personal', {
    [DEAL]: {
      read: when({ op: 'in', left: { field: 'ownerId' }, right: [{ var: 'user.colleagues' }] }),
    },
  }),
] as unknown as ConfigObject[];

const input: ConfigInput = {
  layers: [{ templateId: crm.id, version: 1, doc: crm.doc }],
  doc: { schemaVersion: 1, objects },
  features: ['core'],
};
const effective = effectiveConfig(input);
const asKey = (roleId: string) => serviceRecordTypes(effective, rolesOf(effective, [roleId]));
const asMember = (roleId: string) => resolveConfig(input, [roleId], { id: USER }).recordTypes;

const isObject = (x: unknown): x is Record<string, unknown> => typeof x === 'object' && x !== null;
const NEVER = { op: 'empty', arg: { field: 'id' } };
let replaced = 0;
/** A condition's tree with each comparison on the user made the one no record meets. */
function withoutUser(node: unknown): unknown {
  if (Array.isArray(node)) return node.map(withoutUser);
  if (!isObject(node)) return node;
  if ([node.left, node.right].some((o) => isObject(o) && o.var === 'user.id')) {
    replaced += 1;
    return NEVER;
  }
  return Object.fromEntries(Object.entries(node).map(([k, v]) => [k, withoutUser(v)]));
}
const expected = (types: ResolvedRecordType[]) =>
  types.map((t) => ({ ...t, access: withoutUser(t.access) }));

describe('serviceRecordTypes', () => {
  for (const [name, roleId, onUser] of [
    ['admin', idOf('role', 'admin'), false],
    ['sales', idOf('role', 'sales'), true],
    ['viewer', idOf('role', 'viewer'), false],
    ['limited', LIMITED, true],
    ['priceless', PRICELESS, false],
    ['personal', PERSONAL, false],
  ] as const) {
    it(`the role ${name}: what a member with it gets, but for conditions on the user`, () => {
      const member = asMember(roleId);
      expect(member.length).toBeGreaterThan(0);
      replaced = 0;
      const want = expected(member);
      expect(replaced > 0, 'the role has conditions on the user').toBe(onUser);
      const got = asKey(roleId);
      expect(got).toEqual(want);
      expect(JSON.stringify(got)).not.toContain('user.');
    });
  }

  it('a hidden field, its id and a computed field that reads it are nowhere in the JSON', () => {
    const admin = JSON.stringify(asKey(idOf('role', 'admin')));
    for (const id of [AMOUNT, UNIT_PRICE, LINE_AMOUNT, QUOTE_TOTAL]) expect(admin).toContain(id);

    const priceless = asKey(PRICELESS);
    expect(priceless.map((t) => t.id).sort()).toEqual([QUOTE, LINE].sort());
    const json = JSON.stringify(priceless);
    for (const id of [UNIT_PRICE, LINE_AMOUNT, QUOTE_TOTAL]) expect(json).not.toContain(id);
    for (const word of ['unit_price', '"key":"amount"', '"key":"total"', 'SUM(']) {
      expect(json).not.toContain(word);
    }

    const limited = JSON.stringify(asKey(LIMITED));
    for (const id of [AMOUNT, SECRET, OVER_SECRET]) expect(limited).not.toContain(id);
    expect(limited).not.toContain('x_secret');
  });

  it('a default, condition or rule that reads something hidden is absent, the others stay', () => {
    const note = asKey(LIMITED).find((t) => t.id === NOTE_TYPE);
    expect(note?.fields.map((f) => f.id)).toEqual([DEFAULTED, SHOWN_WHEN]);
    expect(note?.fields[0]).toMatchObject({ readonly: true, defaultValue: { formula: '"a"' } });
    expect(note?.fields[1]).not.toHaveProperty('showWhen');
    // Without its `fieldId`, which names the hidden field.
    expect(note?.rules).toEqual([
      { id: PLAIN_RULE, check: 'LEN(x_defaulted) < 100', message: { en: 'Too long' } },
    ]);
    expect(note?.access.update).toEqual({ allow: true, opaque: true });
  });

  it('no role sees nothing, and the configuration is not changed', () => {
    const before = structuredClone(effective);
    expect(serviceRecordTypes(effective, [])).toEqual([]);
    asKey(LIMITED);
    expect(effective).toEqual(before);
  });
});
