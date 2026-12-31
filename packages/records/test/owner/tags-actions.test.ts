// `setRecordOwner` beside field tags and named actions (independent review of the merge of track
// T12D; docs/contracts/records.md §6.16, §6.17; docs/contracts/permissions.md §1.4, §3.10, §4.3).
// A named action, whatever its key, neither gives the hand-over nor takes it away: the rights are
// those of `update` and the maker-and-owner rule. A field hidden through its tag, and the computed
// fields that read it, show in no answer, no error, no repeat and no audit detail. `@erp/records`
// cannot import `@erp/permissions`, so the policies here are what `expandTagRules` makes of a role
// with a tag rule: every field with the effective tag is in `hidden`. On both storage settings.
import { getTenantDb, type Json, type TenantDb, type TestTenant } from '@erp/db';
import { newId } from '@erp/db/id';
import { createTestTenant, purgeTenant, withConn } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import {
  type AccessRule,
  auditDetailsFor,
  type ConflictError,
  createRecordStore,
  type FieldDef,
  type RecordRow,
  type RecordStoreDeps,
  type SchemaView,
  setRecordOwner,
  type TypePolicy,
  type ValidationError,
} from '../../src/index.ts';
import { withComputedTags } from '../../src/model/index.ts';
import { sampleSchema } from '../../src/testing.ts';
import { eq, NONE, rule, STORAGES, typeIn } from '../via/support.ts';
import { answerOf } from './set-owner.ts';

const ME = newId();
const ANN = newId();
const ALLOW: AccessRule = { allow: true };
/** Keys a caller could take for the right to hand a record over, beside the built-in `export`. */
const KEYS = ['export', 'owner', 'set_owner', 'assign', 'hand_over'];
const actions = (each: AccessRule) => Object.fromEntries(KEYS.map((key) => [key, each]));

describe.each(STORAGES)('setRecordOwner beside tags and named actions, %s storage', (storage) => {
  const sample = sampleSchema();
  const typeId = typeIn(sample, storage).id;
  const [secret, echo, twice, open, ruleId] = [newId(), newId(), newId(), newId(), newId()];
  const computed = (formula: string) => ({ computed: { formula } });
  const added: FieldDef[] = [
    { id: secret, key: 'secret', type: 'text', tags: ['personal'] },
    { id: echo, key: 'echo', type: 'text', ...computed('"echo " & secret') },
    { id: twice, key: 'twice', type: 'text', ...computed('echo & "!"') },
    // It changes with the owner, so the hand-over has a change to list beside the hidden ones.
    {
      id: open,
      key: 'open',
      type: 'text',
      ...computed('IF(owner = created_by, "kept", "given")'),
    },
  ];
  const rules = [
    { id: ruleId, check: 'OR(secret <> "stay", owner = created_by)', message: {}, fieldId: secret },
  ];
  const schema: SchemaView = withComputedTags({
    types: sample.types.map((t) =>
      t.id === typeId ? { ...t, fields: [...t.fields, ...added], rules } : t,
    ),
  });
  const type = typeIn(schema, storage);
  const hidden = type.fields.filter((x) => x.tags?.includes('personal')).map((x) => x.id);
  let tenant: TestTenant;
  let db: TenantDb;

  beforeAll(async () => {
    tenant = await createTestTenant();
    db = getTenantDb(tenant.tenantId);
  });
  afterAll(async () => {
    await purgeTenant(tenant.tenantId);
  });

  const depsOf = (over: Partial<TypePolicy> = {}, userId = ME): RecordStoreDeps => ({
    db,
    schema,
    policy: {
      types: {
        [typeId]: rule({ read: ALLOW, create: ALLOW, update: ALLOW, delete: ALLOW, ...over }),
      },
    },
    actor: { userId, staffId: null, requestId: 'test.owner-tags' },
  });
  const make = (text: string, userId = ME): Promise<RecordRow> =>
    createRecordStore(depsOf({}, userId)).create(typeId, { values: { [secret]: text } });
  const give = (over: Partial<TypePolicy>, record: RecordRow, commandId?: string) =>
    answerOf(() =>
      setRecordOwner(depsOf(over), typeId, record.id, {
        expectedVersion: record.version,
        ownerId: ANN,
        ...(commandId ? { commandId } : {}),
      }),
    );
  const ownerOf = async (record: RecordRow) =>
    (await createRecordStore(depsOf()).get(typeId, record.id))?.ownerId;

  it('no named action gives the hand-over without the update rule', async () => {
    const record = await make('a');
    const refusing: Partial<TypePolicy>[] = [
      { update: NONE },
      { update: { allow: true, when: eq(secret, 'another') } },
      { update: { allow: true, when: eq('ownerId', ME) } },
    ];
    for (const over of refusing) {
      expect((await give({ ...over, actions: actions(ALLOW) }, record)).outcome).toBe('forbidden');
    }
    expect(await ownerOf(record)).toBe(ME);
  });

  it('no named action gives the hand-over of a record somebody else made', async () => {
    const record = await make('b', ANN);
    expect((await give({ actions: actions(ALLOW) }, record)).outcome).toBe('forbidden');
    expect(await ownerOf(record)).toBe(ANN);
  });

  it('a refused named action takes the hand-over from nobody who may update', async () => {
    const record = await make('c');
    expect((await give({ actions: actions(NONE) }, record)).outcome).toBe('done');
    expect(await ownerOf(record)).toBe(ANN);
  });

  it('shows no field hidden by its tag, nor what is computed from it, in any answer', async () => {
    // The computed fields carry the tag of what they read, at any depth.
    expect(new Set(hidden)).toEqual(new Set([secret, echo, twice]));
    const record = await make('whisper');
    expect(record.values).toMatchObject({ [secret]: 'whisper', [twice]: 'echo whisper!' });

    const stale = await give({ hidden }, { ...record, version: 7 });
    if (stale.outcome !== 'conflict') throw new Error(`not a conflict: ${stale.outcome}`);
    expect((stale.error as ConflictError).current.values).toEqual({ [open]: 'kept' });

    const commandId = newId();
    for (const _call of ['the hand-over', 'its repeat']) {
      const answer = await give({ hidden }, record, commandId);
      if (answer.outcome !== 'done') throw new Error(`not handed over: ${answer.outcome}`);
      expect(answer.value).toMatchObject({ ownerId: ANN, version: 2 });
      expect(answer.value.values).toEqual({ [open]: 'given' });
    }
    // What was hidden from the giver is stored as it was.
    const whole = await createRecordStore(depsOf()).get(typeId, record.id);
    expect(whole?.values).toEqual({ ...record.values, [open]: 'given' });
  });

  it('names no hidden field when a rule about it refuses the new owner', async () => {
    const record = await make('stay');
    const issue = { code: 'rule_failed', ruleId };
    const blind = await give({ hidden }, record);
    if (blind.outcome !== 'validation') throw new Error(`not refused: ${blind.outcome}`);
    expect((blind.error as ValidationError).issues).toEqual([{ ...issue, path: '' }]);
    const seeing = await give({}, record);
    if (seeing.outcome !== 'validation') throw new Error(`not refused: ${seeing.outcome}`);
    expect((seeing.error as ValidationError).issues).toEqual([{ ...issue, path: secret }]);
  });

  it('its audit detail follows the reader: the owners, and only the changes they may see', async () => {
    const record = await make('d');
    expect((await give({}, record)).outcome).toBe('done');
    const detail = await withConn('admin', tenant.target, async (c) => {
      await c.query(`select set_config('app.tenant_id', $1, false)`, [tenant.tenantId]);
      const [row] = await c.query<{ detail: Json }>(
        `select detail from tenant.audit_log where object_id = $1 and action = 'record.owner'`,
        [record.id],
      );
      return row?.detail ?? null;
    });
    const asRead = async (over: Partial<TypePolicy>) =>
      (
        await auditDetailsFor(depsOf(over), [{ objectKind: 'record', objectId: record.id, detail }])
      )[0];
    const kept = { typeId, version: 2, owner: [ME, ANN] };
    expect(await asRead({ hidden })).toEqual({ ...kept, changes: { [open]: ['kept', 'given'] } });
    expect(await asRead({ hidden: [...hidden, open] })).toEqual({ ...kept, changes: {} });
    // A reader the record is not for, such as the giver once it is only the owner's: nothing.
    expect(await asRead({ read: { allow: true, when: eq('ownerId', ME) } })).toEqual({});
  });
});
