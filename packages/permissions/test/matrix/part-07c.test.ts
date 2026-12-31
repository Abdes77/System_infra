// The comment permission matrix of part 07, track T07C (docs/design/part-07.md section 5, "K2
// cases"; autobuild/archive/T07C/SPEC.md Q7.51; KPI K2 beside the frozen `../contract/matrix.test.ts`).
// Commenting needs only the right to read the record: every comment operation answers exactly when
// the caller's record store answers `get(typeId, recordId)`. The cases are the read rule {allowed,
// condition true for the record, condition false for the record, denied} by the operation
// {`comments.list`, `create`, `edit` own, `remove` own, mention notification} by the storage
// setting. Roles go through `buildAccessPolicy`, stores through `createRecordStore`, other users'
// records and comments through a `systemPolicy()` store; the comment store and `commentRecipients`
// are the server's own code, called with a `CommentCaller` built from the case's store. Nothing is
// stubbed: a refusal is `NotFoundError` with `tenant.comments`, `tenant.audit_log` and
// `tenant.outbox` read unchanged before and after, and a mention of someone who may not read the
// record gives no recipient.
import { ForbiddenError, getTenantDb, type TenantDb, type TestTenant } from '@erp/db';
import { createTestTenant, purgeTenant, withConn } from '@erp/db/testing';
import { type AccessRule, createRecordStore, NotFoundError, type RecordStore } from '@erp/records';
import { systemPolicy } from '@erp/records/system';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { commentRecipients } from '../../../server/src/comments/recipients.ts';
import {
  type CommentCaller,
  createComment,
  deleteComment,
  editComment,
  listTimeline,
} from '../../../server/src/comments/store.ts';
import { type AccessPolicy, buildAccessPolicy, type RoleDef } from '../../src/index.ts';
import {
  ALLOW,
  actorOf,
  eq,
  fieldId,
  OTHER,
  STORAGES,
  sampleType,
  USER,
  when,
} from '../contract/support.ts';

/** The record's `email`; the condition of a rule compares it with one of these. */
const SEEN = 'seen@example.com';
const ELSEWHERE = 'elsewhere@example.com';

const READ_RULES = ['allowed', 'condition true', 'condition false', 'denied'] as const;
type ReadRule = (typeof READ_RULES)[number];
const OPERATIONS = [
  'comments.list',
  'comments.create',
  'comments.edit own',
  'comments.remove own',
  'mention notification',
] as const;

/** Whether the rule lets the user read the case's record (its `email` is `SEEN`). */
const READS: Record<ReadRule, boolean> = {
  allowed: true,
  'condition true': true,
  'condition false': false,
  denied: false,
};

const CASES = READ_RULES.flatMap((rule) => OPERATIONS.map((operation) => ({ rule, operation })));

/** The user's names as the comment store asks for them: USER and OTHER are members. */
const NAMES = new Map([
  [USER, 'Uma User'],
  [OTHER, 'Otto Other'],
]);
const people = async (ids: readonly string[]): Promise<Map<string, string>> =>
  new Map(ids.flatMap((id) => (NAMES.has(id) ? [[id, NAMES.get(id) ?? '']] : [])));

it('the matrix of part 07c has at least 40 cases (design part 07, section 5)', () => {
  expect(STORAGES.length * CASES.length).toBeGreaterThanOrEqual(40);
});

describe.each(STORAGES)('comment permission matrix of part 07c on %s storage', (storage) => {
  const type = sampleType(storage);
  const typeId = type.id;
  const schema = { types: [type] };
  const email = fieldId(type, 'email');
  let tenant: TestTenant;
  let db: TenantDb;

  /** The one role of a case: its read rule on the type, nothing else. */
  const roleOf = (rule: ReadRule): RoleDef => {
    const reads: Record<ReadRule, AccessRule | undefined> = {
      allowed: ALLOW,
      'condition true': when(eq(email, { value: SEEN })),
      'condition false': when(eq(email, { value: ELSEWHERE })),
      denied: undefined,
    };
    const read = reads[rule];
    return {
      id: '0190d700-0000-7000-8000-00000000c001',
      grants: {},
      rules: read ? { [typeId]: { read } } : {},
    };
  };
  /** The user's policy under the role of `rule`. */
  const policyOf = (rule: ReadRule): AccessPolicy =>
    buildAccessPolicy([roleOf(rule)], { id: USER });
  /** The user's store under the role of `rule`. */
  const storeAs = (rule: ReadRule): RecordStore =>
    createRecordStore({ db, schema, policy: policyOf(rule), actor: actorOf(USER) });
  /** The store of another user that reads everything. */
  const sys = (): RecordStore =>
    createRecordStore({ db, schema, policy: systemPolicy(), actor: actorOf(OTHER) });
  /** The comment caller of `userId` with `store` and its policy: no `customize`, no grants. */
  const callerOf = (store: RecordStore, policy: AccessPolicy, userId = USER): CommentCaller => ({
    db,
    store,
    access: { schema, policy },
    actor: actorOf(userId),
    features: ['records.comments'],
    lang: 'en',
    canRemoveAny: false,
    people,
  });

  /** Runs `sql` as the table owner, under the tenant's row security. */
  const asOwner = <T>(sql: string): Promise<T[]> =>
    withConn('admin', tenant.target, async (c) => {
      await c.query('begin');
      await c.query(`select set_config('app.tenant_id', $1, true)`, [tenant.tenantId]);
      const rows = await c.query<T & Record<string, unknown>>(sql, [tenant.tenantId]);
      await c.query('commit');
      return rows as T[];
    });
  /** What a comment operation may write: the comments, the audit rows, the outbox. */
  const written = async () => ({
    comments: await asOwner<Record<string, unknown>>(
      `select id::text as id, type_id::text as type_id, record_id::text as record_id,
              parent_id::text as parent_id, author_id::text as author_id, body,
              mentions::text[] as mentions, edited_at::text as edited_at,
              deleted_at::text as deleted_at
         from tenant.comments where tenant_id = $1::uuid order by id`,
    ),
    audit: await asOwner<Record<string, unknown>>(
      `select id::text as id, action, object_id::text as object_id
         from tenant.audit_log where tenant_id = $1::uuid order by id`,
    ),
    outbox: await asOwner<Record<string, unknown>>(
      `select id::text as id, topic from tenant.outbox where tenant_id = $1::uuid order by id`,
    ),
  });

  /** Whether `store` answers `get` for the record; a refusal of the whole type is "no". */
  async function answers(store: RecordStore, recordId: string): Promise<boolean> {
    try {
      return (await store.get(typeId, recordId)) !== null;
    } catch (error) {
      if (error instanceof ForbiddenError || error instanceof NotFoundError) return false;
      throw error;
    }
  }

  beforeAll(async () => {
    tenant = await createTestTenant();
    db = getTenantDb(tenant.tenantId);
  });
  afterAll(async () => {
    await purgeTenant(tenant.tenantId);
  });

  it.each(CASES)('read rule $rule, $operation', async ({ rule, operation }) => {
    // Another user's record that the condition true reads and the condition false leaves out,
    // and another user's comment on it that mentions the user.
    const record = await sys().create(typeId, { values: { [email]: SEEN } });
    const recordId = record.id;
    const theirs = await createComment(callerOf(sys(), systemPolicy(), OTHER), {
      typeId,
      recordId,
      body: `the other user's comment for @[${USER}]`,
    });
    expect(theirs.mentions.map((m) => m.id)).toEqual([USER]);
    // The user's own comment, posted while their role let them read the record.
    const own =
      operation === 'comments.edit own' || operation === 'comments.remove own'
        ? await createComment(callerOf(storeAs('allowed'), policyOf('allowed')), {
            typeId,
            recordId,
            body: 'my own words',
          })
        : null;

    const store = storeAs(rule);
    const reads = await answers(store, recordId);
    // The policy is real: the role's read rule decides what `get` answers.
    expect(reads, 'store.get answers').toBe(READS[rule]);
    const caller = callerOf(store, policyOf(rule));
    const before = await written();

    if (operation === 'mention notification') {
      const recipients = await commentRecipients(
        {
          authorId: OTHER,
          mentions: theirs.mentions.map((m) => m.id),
          parentAuthorId: null,
          ownerId: null,
          typeId,
          recordId,
        },
        async (userId) => (userId === USER ? store : null),
      );
      expect(recipients).toEqual(reads ? [{ userId: USER, kind: 'comment.mention' }] : []);
      expect(await written(), 'nothing written').toEqual(before);
      return;
    }

    const run = async (): Promise<void> => {
      if (operation === 'comments.list') {
        const page = await listTimeline(caller, { typeId, recordId });
        expect(page.entries.map((e) => e.id)).toEqual([theirs.id]);
        expect(page.entries[0]).toMatchObject({
          k: 'comment',
          body: theirs.body,
          mine: false,
          mentions: [{ id: USER, name: 'Uma User' }],
        });
      } else if (operation === 'comments.create') {
        const entry = await createComment(caller, { typeId, recordId, body: 'a word from me' });
        expect(entry).toMatchObject({ body: 'a word from me', mine: true, deleted: false });
      } else if (operation === 'comments.edit own') {
        const entry = await editComment(caller, { id: own?.id ?? '', body: 'my words, again' });
        expect(entry).toMatchObject({ id: own?.id, body: 'my words, again', mine: true });
      } else {
        expect(await deleteComment(caller, { id: own?.id ?? '' })).toEqual({ ok: true });
      }
    };

    if (!reads) {
      await expect(run()).rejects.toBeInstanceOf(NotFoundError);
      expect(await written(), 'nothing written').toEqual(before);
      return;
    }
    await run();
    const after = await written();
    if (operation === 'comments.list') {
      expect(after, 'a list writes nothing').toEqual(before);
      return;
    }
    // A change writes its comment row and one audit row of the comment.
    const audits = after.audit.filter((a) => !before.audit.some((b) => b.id === a.id));
    const action = {
      'comments.create': 'comment.created',
      'comments.edit own': 'comment.edited',
      'comments.remove own': 'comment.deleted',
    }[operation];
    expect(audits.map((a) => a.action)).toEqual([action]);
    expect(after.outbox.length).toBeGreaterThan(before.outbox.length);
    if (operation === 'comments.create') {
      expect(after.comments.length).toBe(before.comments.length + 1);
    } else {
      const row = after.comments.find((c) => c.id === own?.id);
      expect(audits[0]?.object_id).toBe(own?.id);
      if (operation === 'comments.edit own') {
        expect(row).toMatchObject({ body: 'my words, again', deleted_at: null });
        expect(row?.edited_at).not.toBeNull();
      } else {
        expect(row).toMatchObject({ body: '', mentions: [] });
        expect(row?.deleted_at).not.toBeNull();
      }
    }
  });
});
