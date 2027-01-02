// How `publishCheck` puts its parts together (configuration.md §7.14), without a request or a
// database: it runs on stacks given to it. The delegation rule refuses a role that opens a field
// already, so what the check asks of the roles the write leaves is seen here with that rule silent:
// the second line must hold by itself.
import { type ConfigStack, effectiveConfig, toSchemaView } from '@erp/config';
import type { PublishCheckInput, PublishCheckTx } from '@erp/config/server';
import type { TenantDb } from '@erp/db';
import { closeConnections } from '@erp/db/testing';
import type { AccessPolicy, SchemaView } from '@erp/records/model';
import { afterAll, describe, expect, it, vi } from 'vitest';
import { hiddenFromSome } from '../../src/procedures/formula-publish.ts';
import { publishCheck } from '../../src/procedures/publishing.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
vi.hoisted(() => vi.resetModules());
afterAll(async () => {
  await closeConnections();
  vi.resetModules();
});

const rule = vi.hoisted(() => ({ silent: false }));
vi.mock('@erp/config', async (importOriginal) => {
  const real = await importOriginal<typeof import('@erp/config')>();
  return {
    ...real,
    roleDelegationIssues: (...args: Parameters<typeof real.roleDelegationIssues>) =>
      rule.silent ? [] : real.roleDelegationIssues(...args),
  };
});

const id = (n: number) => `0190f820-0000-7000-8000-${String(n).padStart(12, '0')}`;
const [TYPE, NAME, SECRET, ROLE, USER] = [id(1), id(2), id(3), id(4), id(5)];
const en = (text: string) => ({ en: text });
const type = {
  id: TYPE,
  kind: 'record_type',
  key: 'x_ticket',
  rev: 1,
  body: { name: en('Ticket'), pluralName: en('Tickets'), storage: 'json' },
};
const field = (fieldId: string, key: string, more: object = {}) => ({
  id: fieldId,
  kind: 'field',
  key,
  rev: 1,
  body: { typeId: TYPE, type: 'text', name: en(key), order: 1, ...more },
});
const role = (fields: object, more: object = {}) => ({
  id: ROLE,
  kind: 'role',
  key: 'x_editor',
  rev: 1,
  body: {
    name: en('Editor'),
    grants: { 'config.publish': true },
    rules: { [TYPE]: { read: { allow: true }, fields } },
    ...more,
  },
});
const stack = (...objects: object[]): ConfigStack => ({
  layers: [],
  doc: { schemaVersion: 1, objects: [type, field(NAME, 'x_name'), ...objects] },
});

const NONE = Object.fromEntries(
  ['read', 'create', 'update', 'delete'].map((action) => [action, { allow: false }]),
);

/** The issues of a write, as `path message`, and which reads of the past the check asked for. */
async function judged(
  before: ConfigStack,
  after: ConfigStack,
  held?: ConfigStack,
  /** Whether the log reaches back to the end of `held`; absent: that is not to be asked. */
  known?: boolean,
  /** The roles that somebody has together; absent: that is not to be asked. */
  together?: string[],
) {
  const asked: string[] = [];
  const input: PublishCheckInput = {
    before,
    after,
    roleIdsOf: async () => [ROLE],
    inTransaction: async (run) => {
      const query = async (sql: string) => {
        if (known !== undefined && sql.includes('as known')) return [{ known }];
        // A tenant without versions: what the check of reused ids (`reusedFieldIssues`) reads.
        if (!sql.includes('as known') && sql.includes('tenant.config_versions')) return [];
        if (together !== undefined && sql.includes('pg_advisory')) return [];
        if (together !== undefined && sql.includes('as mapped'))
          return [{ role_ids: together, mapped: false }];
        if (known === undefined) throw new Error('no such question here');
        return sql.includes('audit_log') ? [] : [{ role_id: ROLE }];
      };
      return run({ tenantId: id(9), query } as unknown as PublishCheckTx);
    },
    neverHeld: async (ids) => {
      asked.push('neverHeld');
      return [...ids];
    },
    lastFields: async () => {
      asked.push('lastFields');
      return new Map(
        held === undefined
          ? []
          : [[SECRET, [{ ...held, endedBy: known === undefined ? null : 2 }]]],
      );
    },
    lastHeld: async () => {
      asked.push('lastHeld');
      return new Map();
    },
  };
  const check = publishCheck({ userId: USER, staffId: null }, {}, {} as TenantDb);
  const issues = await check(input).then(
    () => [],
    (error: { issues: { path: string; code: string; message?: string }[] }) => error.issues,
  );
  return { issues: issues.map((i) => `${i.path} ${i.message ?? i.code}`), asked };
}

describe('publishCheck', () => {
  const hides = role({ [SECRET]: 'hidden' });
  const before = stack(field(SECRET, 'x_secret'), hides);
  const opens = stack(field(SECRET, 'x_secret'), role({}));

  it('asks the roles as the write leaves them, also were the delegation rule to let them pass', async () => {
    expect((await judged(before, opens)).issues).toEqual([`objects.${ROLE} exceeds_own_rights`]);
    rule.silent = true;
    try {
      expect((await judged(before, opens)).issues).toEqual([`objects.${SECRET} field_shown`]);
      expect((await judged(before, before)).issues).toEqual([]);
    } finally {
      rule.silent = false;
    }
  });

  it.each([
    ['the field', { fields: { [SECRET]: 'hidden' } }],
    ['a tag, for the type', { tags: { pay: 'hidden' } }],
  ])('asks who has which roles together where a role hides by %s', async (_by, marks) => {
    const when = { v: 1, root: { op: 'eq', left: { field: NAME }, right: { value: 'x' } } };
    const some = { allow: true, when };
    const [KEEPS, OPENS] = [id(7), id(8)];
    const rules = (read: object, more: object = {}) => ({ rules: { [TYPE]: { read, ...more } } });
    const world = (opens: object) =>
      stack(
        field(SECRET, 'x_secret', { tags: ['pay'] }),
        role({}, rules(some)),
        { ...role({}, rules({ allow: true }, marks)), id: KEEPS, key: 'x_keeps' },
        { ...role({}, rules(some, opens)), id: OPENS, key: 'x_opens' },
      );
    const both = [KEEPS, OPENS];
    const open = await judged(world(marks), world({}), undefined, undefined, both);
    expect(open.issues).toEqual([`objects.${OPENS} field_opened`]);
    expect((await judged(world({}), world(marks), undefined, undefined, both)).issues).toEqual([]);
  });

  it('reads the past only when the write adds a field', async () => {
    const more = stack(field(SECRET, 'x_secret'), hides, field(id(6), 'x_more'));
    expect(await judged(before, more)).toEqual({ issues: [], asked: ['lastFields'] });
    expect(await judged(more, before)).toEqual({ issues: [], asked: [] });
    expect(await judged(more, more)).toEqual({ issues: [], asked: [] });
  });

  it('a field that comes back was hidden when the roles of then or those of today hide it', async () => {
    const back = field(SECRET, 'x_secret');
    const gone = `objects.${SECRET} field_returning`;
    expect((await judged(stack(role({})), stack(role({}), back), opens)).issues).toEqual([]);
    expect((await judged(stack(role({})), stack(role({}), back), before)).issues).toEqual([gone]);
    // The rule of today speaks of a tag the field had then.
    const byTag = role({}, { tagRules: { secret: 'hidden' } });
    const then = stack(field(SECRET, 'x_secret', { tags: ['secret'] }), role({}));
    expect((await judged(stack(byTag), stack(byTag, back), then)).issues).toEqual([gone]);
  });

  it('a field some role hid does not come back when the log cannot tell who held which role', async () => {
    const other = { ...role({ [SECRET]: 'hidden' }), id: id(7), key: 'x_other' };
    const gone = stack(role({}));
    const back = stack(role({}), field(SECRET, 'x_secret'));
    const then = stack(field(SECRET, 'x_secret'), role({}), other);
    expect((await judged(gone, back, then, true)).issues).toEqual([]);
    expect((await judged(gone, back, then, false)).issues).toEqual([
      `objects.${SECRET} field_returning`,
    ]);
  });

  it('a field of the past was for everybody unless a role that works with its type hid it', () => {
    const viewOf = (view: ConfigStack) => toSchemaView(effectiveConfig(view));
    const schema = viewOf(before);
    const entry = (allow: boolean, hidden: string[]) => () =>
      ({ types: { [TYPE]: { ...NONE, read: { allow }, hidden } } }) as AccessPolicy;
    const asked = (prev: SchemaView, ...roles: (() => AccessPolicy)[]) =>
      hiddenFromSome(schema, prev, roles)(SECRET);
    expect(asked(schema)).toBe(false);
    expect(asked(schema, entry(true, []), entry(false, []))).toBe(false);
    expect(asked(schema, entry(true, []), entry(true, [SECRET]))).toBe(true);
    // Of a record type that is gone too, nobody's rights of today speak.
    expect(asked({ types: [] }, entry(true, []))).toBe(true);
  });
});
