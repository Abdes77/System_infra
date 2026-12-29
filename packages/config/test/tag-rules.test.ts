// T12DS02a (docs/design/part-12.md 2.12; configuration.md §2.8, §3.6): tag rules live in role bodies
// (`tagRules`, a type rule's `tags`), the shape check refuses anything but at most 20 tags of
// `TAG_PATTERN` mapped to `hidden` or `readonly`, `rolesOf` expands them with the schema of the same
// stack, and through `loadAccess` a tagged field, a computed field over it and a field tagged in a
// later publish are hidden from a role with the tag rule, in the record store and in what
// `resolveConfig` gives. `roleDefChanged` sees a tag change as a change of the roles it touches.
// The database cases share one tenant, made once.
import { getTenantDb } from '@erp/db';
import type { RoleCache } from '@erp/permissions/server';
import { createRecordStore } from '@erp/records';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  type ConfigDoc,
  ConfigFormatError,
  type ConfigStack,
  effectiveConfig,
  expandedRoleDef,
  parseConfigDoc,
  roleDefChanged,
  rolesOf,
  TAG_RULES_MAX,
  toSchemaView,
} from '../src/index.ts';
import {
  applyDraftOps,
  type DraftOp,
  getDraft,
  loadAccess,
  publish,
  resetLoaderCaches,
} from '../src/server/index.ts';
import { purgeTenants, type Tenant, tenantWith, userActor } from './contract/helpers.ts';

const id = (n: number): string => `0190f912-0000-7000-8000-${String(n).padStart(12, '0')}`;
const STAFF_TYPE = id(1);
const NAME = id(11);
const SALARY = id(12);
const DOUBLE = id(13);
const BONUS = id(14);
const NOTE = id(15);
const ADMIN = id(21);
const CLERK = id(22);
const AUDITOR = id(23);
const en = (text: string) => ({ en: text });

const staffType = {
  id: STAFF_TYPE,
  kind: 'record_type',
  key: 'x_staff',
  rev: 1,
  body: { name: en('Staff'), pluralName: en('Staff'), storage: 'json' },
};
const field = (fieldId: string, key: string, order: number, body: Record<string, unknown>) => ({
  id: fieldId,
  kind: 'field',
  key,
  rev: 1,
  body: { typeId: STAFF_TYPE, name: en(key), order, ...body },
});
const ALL = {
  read: { allow: true },
  create: { allow: true },
  update: { allow: true },
  delete: { allow: true },
};
const role = (roleId: string, key: string, body: Record<string, unknown>) => ({
  id: roleId,
  kind: 'role',
  key,
  rev: 1,
  body: { name: en(key), grants: {}, ...body },
});

const FIELDS = [
  field(NAME, 'x_name', 1, { type: 'text' }),
  field(SALARY, 'x_salary', 2, { type: 'number', tags: ['financial'] }),
  field(DOUBLE, 'x_double', 3, { type: 'number', computed: { formula: 'x_salary * 2' } }),
  field(NOTE, 'x_note', 4, { type: 'text', tags: ['personal'] }),
];
const ROLES = [
  role(ADMIN, 'x_admin', { rules: { [STAFF_TYPE]: ALL } }),
  // Every type: financial fields hidden.
  role(CLERK, 'x_clerk', { rules: { [STAFF_TYPE]: ALL }, tagRules: { financial: 'hidden' } }),
  // This type only: personal fields read-only, financial hidden over an explicit read-only.
  role(AUDITOR, 'x_auditor', {
    rules: {
      [STAFF_TYPE]: {
        read: { allow: true },
        update: { allow: true },
        fields: { [SALARY]: 'readonly' },
        tags: { personal: 'readonly', financial: 'hidden' },
      },
    },
  }),
];
const docOf = (objects: unknown[]): ConfigDoc =>
  ({ schemaVersion: 2, objects }) as unknown as ConfigDoc;
const stackOf = (objects: unknown[]): ConfigStack => ({ layers: [], doc: docOf(objects) });
const STACK = stackOf([staffType, ...FIELDS, ...ROLES]);

/** The issues `parseConfigDoc` gives for a document with one role of this body. */
function roleIssues(body: Record<string, unknown>): string[] {
  try {
    parseConfigDoc(docOf([staffType, role(CLERK, 'x_clerk', body)]));
    return [];
  } catch (error) {
    if (!(error instanceof ConfigFormatError)) throw error;
    return error.issues.map((i) => `${i.path} ${i.code}`);
  }
}

describe('the shape check of tag rules (§2.8)', () => {
  const rules = { [STAFF_TYPE]: { read: { allow: true } } };
  const withRule = (tags: unknown) => ({
    rules: { [STAFF_TYPE]: { read: { allow: true }, tags } },
  });
  const many = (n: number) =>
    Object.fromEntries(Array.from({ length: n }, (_, i) => [`tag_${i}`, 'hidden']));
  const refused = [`objects.${CLERK} invalid_shape`];

  it('accepts `tagRules` and a type rule`s `tags` of up to 20 tags of TAG_PATTERN', () => {
    expect(TAG_RULES_MAX).toBe(20);
    expect(
      roleIssues({ rules, tagRules: { financial: 'hidden', case_notes: 'readonly' } }),
    ).toEqual([]);
    expect(roleIssues({ rules, tagRules: many(20) })).toEqual([]);
    expect(roleIssues(withRule({ personal: 'readonly', x9: 'hidden' }))).toEqual([]);
    expect(roleIssues(withRule(many(20)))).toEqual([]);
  });

  it('refuses more than 20 entries, a key outside TAG_PATTERN, another value or another form', () => {
    for (const tagRules of [
      many(21),
      { Financial: 'hidden' },
      { '1tag': 'hidden' },
      { __proto__x: 'hidden' },
      { ['a'.repeat(41)]: 'hidden' },
      { financial: 'visible' },
      { financial: true },
      ['financial'],
      'financial',
      null,
    ]) {
      expect(roleIssues({ rules, tagRules }), JSON.stringify(tagRules)).toEqual(refused);
      expect(roleIssues(withRule(tagRules)), JSON.stringify(tagRules)).toEqual(refused);
    }
  });
});

describe('rolesOf expands the tag rules with the schema of the same stack (§3.6)', () => {
  it('gives ordinary `fields` entries, no `tagRules` and no `tags`, the stricter entry winning', () => {
    const effective = effectiveConfig(STACK);
    const [admin, clerk, auditor] = rolesOf(effective, [ADMIN, CLERK, AUDITOR]);
    expect(admin).toEqual({ id: ADMIN, grants: {}, rules: { [STAFF_TYPE]: ALL } });
    // The computed field reads the salary, so it carries `financial` too.
    expect(clerk).toEqual({
      id: CLERK,
      grants: {},
      rules: { [STAFF_TYPE]: { ...ALL, fields: { [SALARY]: 'hidden', [DOUBLE]: 'hidden' } } },
    });
    expect(auditor).toEqual({
      id: AUDITOR,
      grants: {},
      rules: {
        [STAFF_TYPE]: {
          read: { allow: true },
          update: { allow: true },
          fields: { [SALARY]: 'hidden', [DOUBLE]: 'hidden', [NOTE]: 'readonly' },
        },
      },
    });
    // The same through the one helper, and with the stack itself.
    expect(expandedRoleDef(STACK, CLERK)).toEqual(clerk);
    expect(expandedRoleDef(effective, AUDITOR)).toEqual(auditor);
    expect(expandedRoleDef(STACK, id(99))).toBeUndefined();
  });

  it('expands with the schema it is handed, and asks for it only when a role has a tag rule', () => {
    const effective = effectiveConfig(STACK);
    let asked = 0;
    const schemaOf = () => {
      asked += 1;
      return toSchemaView(effective);
    };
    rolesOf(effective, [ADMIN], schemaOf);
    expect(asked).toBe(0);
    rolesOf(effective, [ADMIN, CLERK], schemaOf);
    expect(asked).toBe(1);
  });
});

describe('roleDefChanged compares the expanded definitions', () => {
  const tagged = (tags: string[] | undefined, extra: unknown[] = []) =>
    stackOf([
      staffType,
      field(NAME, 'x_name', 1, { type: 'text', ...(tags ? { tags } : {}) }),
      ...FIELDS.slice(1),
      ...ROLES,
      ...extra,
    ]);

  it('a tag added to a field changes the roles whose tag rules reach it, and no other', () => {
    const before = tagged(undefined);
    const after = tagged(['financial']);
    expect(roleDefChanged(before, after, CLERK)).toBe(true);
    expect(roleDefChanged(before, after, AUDITOR)).toBe(true);
    expect(roleDefChanged(before, after, ADMIN)).toBe(false);
    // A tag no rule names changes nothing.
    expect(roleDefChanged(before, tagged(['marketing']), CLERK)).toBe(false);
    // Each side with its own schema: the effective configurations give the same answer.
    expect(roleDefChanged(effectiveConfig(before), effectiveConfig(after), CLERK)).toBe(true);
  });

  it('a changed tag rule is a change; equal definitions written otherwise are not', () => {
    const narrower = tagged(undefined, []);
    const swapped = structuredClone(narrower);
    const clerk = (swapped.doc.objects as { id: string; body: Record<string, unknown> }[]).find(
      (o) => o.id === CLERK,
    );
    if (!clerk) throw new Error('no clerk');
    clerk.body.tagRules = { financial: 'readonly' };
    expect(roleDefChanged(narrower, swapped, CLERK)).toBe(true);
    // The tag rule written out as the entries it gives is the same role.
    clerk.body.tagRules = undefined;
    delete clerk.body.tagRules;
    clerk.body.rules = {
      [STAFF_TYPE]: { ...ALL, fields: { [DOUBLE]: 'hidden', [SALARY]: 'hidden' } },
    };
    expect(roleDefChanged(narrower, swapped, CLERK)).toBe(false);
  });

  it('a role live on one side only has changed; on neither it has not', () => {
    const without = stackOf([staffType, ...FIELDS]);
    expect(roleDefChanged(without, STACK, CLERK)).toBe(true);
    expect(roleDefChanged(STACK, without, CLERK)).toBe(true);
    expect(roleDefChanged(null, STACK, CLERK)).toBe(true);
    expect(roleDefChanged(without, without, CLERK)).toBe(false);
  });
});

describe('through loadAccess (one tenant)', () => {
  const USERS = { admin: id(31), clerk: id(32), auditor: id(33) };
  const table: Record<string, string[]> = {
    [USERS.admin]: [ADMIN],
    [USERS.clerk]: [CLERK],
    [USERS.auditor]: [AUDITOR],
  };
  const roles: RoleCache = {
    get: async (_db, userId) => [...(table[userId] ?? [])],
    clear: () => undefined,
  };
  let tenant: Tenant;
  let recordId: string;

  const accessOf = (user: keyof typeof USERS) =>
    loadAccess({ tenantId: tenant.tenantId, user: { id: USERS[user] }, features: [], roles });
  const storeOf = async (user: keyof typeof USERS) => {
    const access = await accessOf(user);
    return createRecordStore({
      db: getTenantDb(tenant.tenantId),
      schema: access.schema,
      policy: access.policy,
      actor: { userId: USERS[user], staffId: null, requestId: `tag-rules-${user}` },
    });
  };
  const fieldIdsOf = async (user: keyof typeof USERS) =>
    (await accessOf(user)).config.recordTypes
      .find((t) => t.id === STAFF_TYPE)
      ?.fields.map((f) => f.id);

  beforeAll(async () => {
    resetLoaderCaches();
    tenant = await tenantWith(docOf([staffType, ...FIELDS, ...ROLES]), [], 2);
    const created = await (await storeOf('admin')).create(STAFF_TYPE, {
      values: { [NAME]: 'Ada', [SALARY]: 5000, [NOTE]: 'private' },
    });
    recordId = created.id;
  });
  afterAll(async () => {
    resetLoaderCaches();
    await purgeTenants();
  });

  it('a tagged field and a computed field over it are absent from a store row and from the resolved fields', async () => {
    const admin = await (await storeOf('admin')).get(STAFF_TYPE, recordId);
    expect(admin?.values).toMatchObject({ [NAME]: 'Ada', [SALARY]: 5000, [DOUBLE]: 10000 });
    const clerk = await (await storeOf('clerk')).get(STAFF_TYPE, recordId);
    expect(clerk?.values[NAME]).toBe('Ada');
    expect(clerk?.values[NOTE]).toBe('private');
    expect(clerk?.values).not.toHaveProperty(SALARY);
    expect(clerk?.values).not.toHaveProperty(DOUBLE);
    const auditor = await (await storeOf('auditor')).get(STAFF_TYPE, recordId);
    expect(auditor?.values).not.toHaveProperty(SALARY);
    expect(auditor?.values).not.toHaveProperty(DOUBLE);

    expect(await fieldIdsOf('admin')).toEqual([NAME, SALARY, DOUBLE, NOTE]);
    expect(await fieldIdsOf('clerk')).toEqual([NAME, NOTE]);
    expect(await fieldIdsOf('auditor')).toEqual([NAME, NOTE]);
    // The policy is what the expanded role gives: the personal note is read-only for the auditor.
    const policy = (await accessOf('auditor')).policy.types[STAFF_TYPE];
    expect(policy?.readonly).toContain(NOTE);
    // And it holds on a write: a value sent for the hidden field is not written.
    await (await storeOf('clerk')).update(STAFF_TYPE, recordId, {
      expectedVersion: admin?.version ?? 0,
      values: { [SALARY]: 1, [NAME]: 'Ada L.' },
    });
    const written = await (await storeOf('admin')).get(STAFF_TYPE, recordId);
    expect(written?.values).toMatchObject({ [NAME]: 'Ada L.', [SALARY]: 5000 });
  });

  it('a field tagged in a later publish is hidden at once', async () => {
    const draft = await getDraft(tenant.db);
    if (!draft) throw new Error('not provisioned');
    const ops = [
      {
        op: 'add',
        object: {
          id: BONUS,
          kind: 'field',
          key: 'x_bonus',
          body: {
            typeId: STAFF_TYPE,
            name: en('Bonus'),
            order: 5,
            type: 'number',
            tags: ['financial'],
          },
        },
      },
    ] as unknown as DraftOp[];
    const after = await applyDraftOps(tenant.db, userActor, { expectedRev: draft.rev, ops });
    await publish(tenant.db, userActor, { baseVersion: after.baseVersion, expectedRev: after.rev });
    const before = await (await storeOf('admin')).get(STAFF_TYPE, recordId);
    await (await storeOf('admin')).update(STAFF_TYPE, recordId, {
      expectedVersion: before?.version ?? 0,
      values: { [BONUS]: 700 },
    });

    expect(await fieldIdsOf('admin')).toContain(BONUS);
    expect(await fieldIdsOf('clerk')).toEqual([NAME, NOTE]);
    const clerk = await (await storeOf('clerk')).get(STAFF_TYPE, recordId);
    expect(clerk?.values).not.toHaveProperty(BONUS);
    const admin = await (await storeOf('admin')).get(STAFF_TYPE, recordId);
    expect(admin?.values[BONUS]).toBe(700);
  });
});
