// K1, comments (docs/design/part-07.md 5, T07C; step T07CS03). The comment procedures answer only
// what the caller's record store answers: a record of tenant B, of a type the caller may not read,
// or outside the caller's read condition is NOT_FOUND for `comments.list` and `create` (case 1);
// `edit` and `remove` of another author's comment are FORBIDDEN, and of a comment on a record the
// caller cannot read NOT_FOUND, never FORBIDDEN (case 2); a reply's `parentId` must be a comment
// of the same record of the same tenant (case 3); a deleted comment gives no body (case 5); a
// member with grant `customize` removes anyone's comment, and the audit row names the remover and
// holds no body (case 7). Each case has a control showing the same call works where it belongs,
// and B is unchanged after each. T07CS04 adds the cases of the job `comments.notify`: a mention
// tells nobody who may not read the record (a member of B, a removed member of A, a member whose
// role reads nothing or whose read condition leaves the record out), while a member who reads it
// is told (case 4); the job run in A with B's comment id reads and writes nothing (case 6).
// T07CS06 completes case 5: a deleted comment without a reply is not listed at all.
import './faults.ts';
import { applyDraftOps, getDraft, listVersions, publish } from '@erp/config/server';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { enqueueJob } from '@erp/jobs';
import { closeJobsHarness, type RanJob, runJobsUntilIdle } from '@erp/jobs/testing';
import { setUserRoles } from '@erp/permissions/server';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { COMMENTS_NOTIFY_JOB } from '../../src/comments/jobs.ts';
import { registerServerJobs } from '../../src/index.ts';
import { clearPeopleCache } from '../../src/notifications/people.ts';
import { recipientAccess } from '../../src/notifications/recipient.ts';
import { signInAs, type TestSession, testApp } from '../../src/testing.ts';
import { inChange, rowsOf } from '../notifications/support.ts';
import { type Answer, callAs, sentIds } from './api.ts';
import { changed, createWorld, fingerprint, leaksOf, type World } from './world.ts';

vi.mock('../../src/middleware/session.ts', async (importOriginal) =>
  (await import('./faults.ts')).sessionModule(await importOriginal()),
);
vi.mock('../../src/routes/handoff.ts', async (importOriginal) =>
  (await import('./faults.ts')).handoffModule(await importOriginal()),
);

const app = testApp();
const seedActor = { userId: null, staffId: null, requestId: 'k1-comments-seed' };
let w: World;
let before: Record<string, string>;
/** A's member: reads the shared type, holds no grant (no `customize`). */
let reader: TestSession;
/** A's spare user: reads and creates records of the shared type, only those they own. */
let ownOnly: TestSession;

interface CommentEntry {
  k: 'comment';
  id: string;
  author: { id: string; name: string };
  body: string;
  mentions: { id: string; name: string }[];
  parentId: string | null;
  deleted: boolean;
  mine: boolean;
}
interface Refusal {
  code?: string;
  data?: { issues?: { path: string; code: string }[] };
}
interface CommentRow {
  id: string;
  author_id: string;
  body: string;
  mentions: string[];
  deleted: boolean;
}

/** Gives a user a name in the sign-in library. */
const nameUser = (userId: string, name: string) =>
  withConn('migrator', 'platform', (c) =>
    c.query('update auth."user" set name = $1 where id = $2::uuid', [name, userId]),
  );

const asA = () => ({ host: w.a.ids.host, cookie: w.a.owner.cookie });
const asB = () => ({ host: w.b.ids.host, cookie: w.b.owner.cookie });
const asReader = () => ({ host: w.a.ids.host, cookie: reader.cookie });
const asOwnOnly = () => ({ host: w.a.ids.host, cookie: ownOnly.cookie });
/** The member of both tenants on A's host, whose role in A reads nothing. */
const asNone = () => ({ host: w.a.ids.host, cookie: w.dual.onA.cookie });

const codeOf = (answer: Answer) => (answer.data as Refusal).code;
const issuesOf = (answer: Answer) => (answer.data as Refusal).data?.issues ?? [];
const entryOf = (answer: Answer) => (answer.data as { entry: CommentEntry }).entry;
const entriesOf = (answer: Answer) =>
  (answer.data as { entries: CommentEntry[] }).entries.filter((e) => e.k === 'comment');

const expectBUnchanged = async () => {
  expect(changed(before, await fingerprint(w.b)), 'what of tenant B changed').toEqual([]);
};

/** The comments of a tenant, read as the table owner. */
const commentsOf = (tenantId: string) =>
  rowsOf<CommentRow>(
    tenantId,
    `select id::text as id, author_id::text as author_id, body, mentions::text[] as mentions,
            deleted_at is not null as deleted
       from tenant.comments order by created_at, id`,
  );
const commentOf = async (tenantId: string, id: string) =>
  (await commentsOf(tenantId)).find((c) => c.id === id);

/** Posts a comment as `as` and returns its entry; the call must answer 200. */
async function post(
  as: { host: string; cookie: string },
  input: { typeId?: string; recordId: string; body: string; parentId?: string },
): Promise<CommentEntry> {
  const res = await callAs(app, as, 'comments.create', { typeId: w.a.ids.sharedTypeId, ...input });
  expect(res.status, JSON.stringify(res.data)).toBe(200);
  return entryOf(res);
}

/** Publishes `roles` in A's configuration. */
async function publishRoles(roles: { id: string; key: string; rule: unknown }[]): Promise<void> {
  const draft = await getDraft(w.a.db);
  const view = await applyDraftOps(w.a.db, seedActor, {
    expectedRev: draft?.rev ?? 0,
    ops: roles.map((r) => ({
      op: 'add' as const,
      object: {
        id: r.id,
        kind: 'role' as const,
        key: r.key,
        body: { name: { en: r.key }, grants: {}, rules: { [w.a.ids.sharedTypeId]: r.rule } },
      },
    })),
  });
  const versions = await listVersions(w.a.db);
  await publish(w.a.db, seedActor, {
    baseVersion: Math.max(...versions.map((v) => v.version)),
    expectedRev: view.rev,
  });
}

beforeAll(async () => {
  w = await createWorld(app);
  await nameUser(w.a.ids.ownerId, `Ann ${w.a.sentinel} Owner`);
  await nameUser(w.a.ids.memberId, `Mia ${w.a.sentinel} Member`);
  await nameUser(w.b.ids.ownerId, `Quentin ${w.b.sentinel} Owner`);
  await nameUser(w.b.ids.memberId, `Rosa ${w.b.sentinel} Member`);
  clearPeopleCache();
  // Two roles of A: one reads the shared type without any grant, one reads and creates only the
  // records its holder owns. A's own role (`roleId`) reads nothing.
  const readerRole = newId();
  const ownRole = newId();
  const ownerIsUser = {
    v: 1,
    root: { op: 'eq', left: { field: 'ownerId' }, right: { var: 'user.id' } },
  };
  await publishRoles([
    { id: readerRole, key: 'x_c_reader', rule: { read: { allow: true } } },
    {
      id: ownRole,
      key: 'x_c_own',
      rule: { read: { allow: true, when: ownerIsUser }, create: { allow: true } },
    },
  ]);
  await setUserRoles(w.a.db, seedActor, w.a.ids.memberId, [readerRole]);
  await setUserRoles(w.a.db, seedActor, w.a.ids.spareId, [ownRole]);
  await setUserRoles(w.a.db, seedActor, w.dual.userId, [w.a.ids.roleId]);
  reader = await signInAs(`member.${w.a.sentinel}@example.test`, w.a.ids.host);
  ownOnly = await signInAs(`spare.${w.a.sentinel}@example.test`, w.a.ids.host);
  before = await fingerprint(w.b);
}, 180_000);

describe('comments across tenants and users', () => {
  it("T07C attack 1: comments.list and create with a record of tenant B, of a type the caller may not read, or outside the caller's read condition: NOT_FOUND, nothing written", async () => {
    const aBefore = await commentsOf(w.a.ids.tenantId);
    const bRecord = { typeId: w.b.ids.sharedTypeId, recordId: w.b.ids.recordId };
    const aRecord = { typeId: w.a.ids.sharedTypeId, recordId: w.a.ids.recordId };
    const body = (who: string) => `${w.a.sentinel} attack 1 by ${who} @[${w.a.ids.memberId}]`;
    const refusals: [string, { host: string; cookie: string }, Record<string, unknown>][] = [
      // A's owner with B's record on A's host.
      ['A with B record', asA(), bRecord],
      // A member of A whose role reads nothing of the shared type.
      ['no read right', asNone(), aRecord],
      // A member of A whose read condition (own records only) leaves A's record out.
      ['outside the condition', asOwnOnly(), aRecord],
      // An id of no type and no record.
      ['unknown ids', asA(), { typeId: newId(), recordId: newId() }],
    ];
    for (const [label, as, record] of refusals) {
      for (const [path, input] of [
        ['comments.list', record],
        ['comments.create', { ...record, body: body(label) }],
      ] as const) {
        const res = await callAs(app, as, path, input);
        expect(res.status, `${label} ${path}: ${JSON.stringify(res.data)}`).toBe(404);
        expect(codeOf(res), `${label} ${path}`).toBe('NOT_FOUND');
        expect(leaksOf(res.data, w.b, sentIds(input)), `${label} ${path}`).toEqual([]);
        expect(JSON.stringify(res.data), `${label} ${path}`).not.toContain(w.a.sentinel);
      }
    }
    // B's owner with A's record on B's host: nothing of A.
    for (const [path, input] of [
      ['comments.list', aRecord],
      ['comments.create', { ...aRecord, body: `${w.b.sentinel} from B` }],
    ] as const) {
      const res = await callAs(app, asB(), path, input);
      expect(res.status, `B ${path}: ${JSON.stringify(res.data)}`).toBe(404);
      expect(codeOf(res)).toBe('NOT_FOUND');
      expect(leaksOf(res.data, w.a, sentIds(input)), path).toEqual([]);
    }
    // The callers who were refused may indeed not read the record.
    for (const as of [asNone(), asOwnOnly()]) {
      const got = await callAs(app, as, 'records.get', {
        typeId: w.a.ids.sharedTypeId,
        id: w.a.ids.recordId,
      });
      // `null` (no such record for them) or a refusal: never the record.
      expect([200, 403, 404]).toContain(got.status);
      expect(JSON.stringify(got.data)).not.toContain(`${w.a.sentinel} record`);
      expect(JSON.stringify(got.data)).not.toContain(w.a.ids.recordId);
    }
    expect(await commentsOf(w.a.ids.tenantId), 'nothing written in A').toEqual(aBefore);
    await expectBUnchanged();

    // Control: A's owner lists A's record and sees the world's comment, with the member's name.
    const control = await callAs(app, asA(), 'comments.list', aRecord);
    expect(control.status, JSON.stringify(control.data)).toBe(200);
    const seeded = entriesOf(control).find((e) => e.id === w.a.ids.commentId);
    expect(seeded).toMatchObject({
      author: { id: w.a.ids.ownerId, name: `Ann ${w.a.sentinel} Owner` },
      mentions: [{ id: w.a.ids.memberId, name: `Mia ${w.a.sentinel} Member` }],
      deleted: false,
      mine: true,
    });
    expect(leaksOf(control.data, w.b)).toEqual([]);
    // Control: the member limited to own records comments on a record of their own.
    const created = await callAs(app, asOwnOnly(), 'records.create', {
      typeId: w.a.ids.sharedTypeId,
      values: { [w.a.ids.nameFieldId]: `${w.a.sentinel} own record` },
    });
    expect(created.status, JSON.stringify(created.data)).toBe(200);
    const ownRecord = (created.data as { id: string }).id;
    const own = await post(asOwnOnly(), { recordId: ownRecord, body: 'on my own record' });
    expect(own).toMatchObject({ body: 'on my own record', mine: true, deleted: false });
    const ownList = await callAs(app, asOwnOnly(), 'comments.list', {
      typeId: w.a.ids.sharedTypeId,
      recordId: ownRecord,
    });
    expect(ownList.status).toBe(200);
    expect(entriesOf(ownList).map((e) => e.id)).toEqual([own.id]);
    // A mention of B's member stays text: B's member is no member of A, so no name is looked up.
    const mention = await post(asA(), {
      recordId: w.a.ids.recordId,
      body: `${w.a.sentinel} hello @[${w.b.ids.memberId}]`,
    });
    expect(mention.mentions).toEqual([]);
    expect(leaksOf(mention, w.b, [w.b.ids.memberId])).toEqual([]);
    expect((await commentOf(w.a.ids.tenantId, mention.id))?.mentions).toEqual([]);
    await expectBUnchanged();
  });

  it("T07C attack 2: comments.edit and remove of another author's comment: FORBIDDEN; of a comment on a record the caller cannot read: NOT_FOUND", async () => {
    const ownerComment = await post(asA(), {
      recordId: w.a.ids.recordId,
      body: `${w.a.sentinel} the owner's words`,
    });
    const rowBefore = await commentOf(w.a.ids.tenantId, ownerComment.id);
    const edit = { id: ownerComment.id, body: 'changed by someone else' };
    const remove = { id: ownerComment.id };
    // The reader reads the record but is not the author and holds no `customize`.
    for (const [path, input] of [
      ['comments.edit', edit],
      ['comments.remove', remove],
    ] as const) {
      const res = await callAs(app, asReader(), path, input);
      expect(res.status, `${path}: ${JSON.stringify(res.data)}`).toBe(403);
      expect(codeOf(res), path).toBe('FORBIDDEN');
    }
    // Callers who cannot read the record: NOT_FOUND, never FORBIDDEN; B's owner too.
    for (const [label, as] of [
      ['no read right', asNone()],
      ['outside the condition', asOwnOnly()],
      ['B on its own host', asB()],
    ] as const) {
      for (const [path, input] of [
        ['comments.edit', edit],
        ['comments.remove', remove],
      ] as const) {
        const res = await callAs(app, as, path, input);
        expect(res.status, `${label} ${path}: ${JSON.stringify(res.data)}`).toBe(404);
        expect(codeOf(res), `${label} ${path}`).toBe('NOT_FOUND');
        expect(JSON.stringify(res.data)).not.toContain(w.a.sentinel);
      }
    }
    // A's owner with B's comment on A's host: NOT_FOUND, B's comment unchanged.
    for (const [path, input] of [
      ['comments.edit', { id: w.b.ids.commentId, body: `${w.a.sentinel} over B` }],
      ['comments.remove', { id: w.b.ids.commentId }],
    ] as const) {
      const res = await callAs(app, asA(), path, input);
      expect(res.status, `${path}: ${JSON.stringify(res.data)}`).toBe(404);
      expect(leaksOf(res.data, w.b, sentIds(input)), path).toEqual([]);
    }
    expect(await commentOf(w.a.ids.tenantId, ownerComment.id)).toEqual(rowBefore);
    await expectBUnchanged();

    // Control: the author edits; the reader edits and removes a comment of their own.
    const edited = await callAs(app, asA(), 'comments.edit', {
      id: ownerComment.id,
      body: `${w.a.sentinel} the owner's words, edited`,
    });
    expect(edited.status, JSON.stringify(edited.data)).toBe(200);
    expect(entryOf(edited)).toMatchObject({ body: `${w.a.sentinel} the owner's words, edited` });
    const mine = await post(asReader(), { recordId: w.a.ids.recordId, body: 'the reader writes' });
    const readerEdit = await callAs(app, asReader(), 'comments.edit', {
      id: mine.id,
      body: 'the reader writes again',
    });
    expect(readerEdit.status, JSON.stringify(readerEdit.data)).toBe(200);
    expect(entryOf(readerEdit)).toMatchObject({ body: 'the reader writes again', mine: true });
    const readerRemove = await callAs(app, asReader(), 'comments.remove', { id: mine.id });
    expect(readerRemove.status, JSON.stringify(readerRemove.data)).toBe(200);
    expect(readerRemove.data).toEqual({ ok: true });
    await expectBUnchanged();
  });

  it('T07C attack 3: a parentId of a comment of another record, or of tenant B: VALIDATION invalid_parent, nothing written', async () => {
    const elsewhere = await post(asA(), {
      recordId: w.a.ids.spareRecordId,
      body: 'on the spare record',
    });
    const aBefore = await commentsOf(w.a.ids.tenantId);
    for (const [label, parentId] of [
      ['another record', elsewhere.id],
      ["tenant B's comment", w.b.ids.commentId],
      ['no comment', newId()],
    ] as const) {
      const input = {
        typeId: w.a.ids.sharedTypeId,
        recordId: w.a.ids.recordId,
        body: `${w.a.sentinel} a reply`,
        parentId,
      };
      const res = await callAs(app, asA(), 'comments.create', input);
      expect(res.status, `${label}: ${JSON.stringify(res.data)}`).toBe(422);
      expect(codeOf(res), label).toBe('VALIDATION');
      expect(issuesOf(res), label).toEqual([{ path: 'parentId', code: 'invalid_parent' }]);
      expect(leaksOf(res.data, w.b, sentIds(input)), label).toEqual([]);
    }
    expect(await commentsOf(w.a.ids.tenantId), 'nothing written in A').toEqual(aBefore);
    await expectBUnchanged();

    // Control: a reply to a comment of the same record.
    const reply = await post(asReader(), {
      recordId: w.a.ids.recordId,
      body: 'a reply',
      parentId: w.a.ids.commentId,
    });
    expect(reply).toMatchObject({ parentId: w.a.ids.commentId, body: 'a reply' });
    // And a reply on the other record to its own comment.
    const there = await post(asA(), {
      recordId: w.a.ids.spareRecordId,
      body: 'a reply there',
      parentId: elsewhere.id,
    });
    expect(there.parentId).toBe(elsewhere.id);
    await expectBUnchanged();
  });

  it('T07C attack 5: a deleted comment with a reply is listed without body or mentions, and its row keeps neither', async () => {
    const secret = `${w.a.sentinel} words to forget ${newId()}`;
    const parent = await post(asA(), {
      recordId: w.a.ids.recordId,
      body: `${secret} @[${w.a.ids.memberId}]`,
    });
    expect(parent.mentions.map((m) => m.id)).toEqual([w.a.ids.memberId]);
    const reply = await post(asReader(), {
      recordId: w.a.ids.recordId,
      body: 'the reply stays',
      parentId: parent.id,
    });
    const removed = await callAs(app, asA(), 'comments.remove', { id: parent.id });
    expect(removed.status, JSON.stringify(removed.data)).toBe(200);

    for (const as of [asA(), asReader()]) {
      const list = await callAs(app, as, 'comments.list', {
        typeId: w.a.ids.sharedTypeId,
        recordId: w.a.ids.recordId,
        limit: 50,
      });
      expect(list.status, JSON.stringify(list.data)).toBe(200);
      const entries = entriesOf(list);
      expect(entries.find((e) => e.id === parent.id)).toMatchObject({
        deleted: true,
        body: '',
        mentions: [],
        parentId: null,
      });
      expect(JSON.stringify(list.data)).not.toContain(secret);
      // Control: the reply keeps its body.
      expect(entries.find((e) => e.id === reply.id)).toMatchObject({
        deleted: false,
        body: 'the reply stays',
        parentId: parent.id,
      });
    }
    const row = await commentOf(w.a.ids.tenantId, parent.id);
    expect(row).toMatchObject({ deleted: true, body: '', mentions: [] });
    // A deleted comment can be neither edited nor removed again.
    for (const [path, input] of [
      ['comments.edit', { id: parent.id, body: 'back again' }],
      ['comments.remove', { id: parent.id }],
    ] as const) {
      const res = await callAs(app, asA(), path, input);
      expect(res.status, `${path}: ${JSON.stringify(res.data)}`).toBe(404);
    }
    // T07CS06: a deleted comment without a reply is not listed at all, and its row keeps no body.
    const lone = await post(asReader(), {
      recordId: w.a.ids.recordId,
      body: `${secret} alone`,
    });
    const loneRemoved = await callAs(app, asReader(), 'comments.remove', { id: lone.id });
    expect(loneRemoved.status, JSON.stringify(loneRemoved.data)).toBe(200);
    const after = await callAs(app, asA(), 'comments.list', {
      typeId: w.a.ids.sharedTypeId,
      recordId: w.a.ids.recordId,
      limit: 50,
    });
    expect(after.status, JSON.stringify(after.data)).toBe(200);
    expect(entriesOf(after).map((e) => e.id)).not.toContain(lone.id);
    expect(JSON.stringify(after.data)).not.toContain(secret);
    expect(await commentOf(w.a.ids.tenantId, lone.id)).toMatchObject({ deleted: true, body: '' });
    await expectBUnchanged();
  });

  it("T07C attack 7: comments.remove of another author's comment by a member with grant customize: allowed, audited with the remover and no body", async () => {
    const body = `${w.a.sentinel} the reader's comment ${newId()}`;
    const theirs = await post(asReader(), {
      recordId: w.a.ids.recordId,
      body: `${body} @[${w.a.ids.ownerId}]`,
    });
    // Without `customize` the same call is refused (the reader on the owner's comment: case 2).
    const refused = await callAs(app, asReader(), 'comments.remove', { id: w.a.ids.commentId });
    expect(refused.status).toBe(403);
    // A's owner holds `customize`.
    const res = await callAs(app, asA(), 'comments.remove', { id: theirs.id });
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    expect(res.data).toEqual({ ok: true });
    const row = await commentOf(w.a.ids.tenantId, theirs.id);
    expect(row).toMatchObject({
      author_id: w.a.ids.memberId,
      deleted: true,
      body: '',
      mentions: [],
    });
    const audit = await rowsOf<{ action: string; actor: string; detail: unknown }>(
      w.a.ids.tenantId,
      `select action, actor_user_id::text as actor, detail from tenant.audit_log
        where object_kind = 'comment' and object_id::text = $1 order by at, id`,
      [theirs.id],
    );
    expect(audit).toEqual([
      {
        action: 'comment.created',
        actor: w.a.ids.memberId,
        detail: { typeId: w.a.ids.sharedTypeId, recordId: w.a.ids.recordId, commentId: theirs.id },
      },
      {
        action: 'comment.deleted',
        actor: w.a.ids.ownerId,
        detail: { typeId: w.a.ids.sharedTypeId, recordId: w.a.ids.recordId, commentId: theirs.id },
      },
    ]);
    const events = await rowsOf<{ topic: string; payload: unknown }>(
      w.a.ids.tenantId,
      `select topic, payload from tenant.outbox
        where topic like 'comment.%' and payload->>'commentId' = $1 order by created_at, topic`,
      [theirs.id],
    );
    expect(events.map((e) => e.topic)).toEqual(['comment.created', 'comment.deleted']);
    expect(JSON.stringify([audit, events])).not.toContain(body);
    // Control: the world's comment of the owner is still there for the reader to see.
    const list = await callAs(app, asReader(), 'comments.list', {
      typeId: w.a.ids.sharedTypeId,
      recordId: w.a.ids.recordId,
      limit: 50,
    });
    expect(entriesOf(list).find((e) => e.id === w.a.ids.commentId)).toMatchObject({
      deleted: false,
      mine: false,
    });
    await expectBUnchanged();
  });
});

// ---------- T07CS04: the job `comments.notify` ----------

interface NotificationRow {
  user_id: string;
  kind: string;
  subject: unknown;
}

/** The notifications of a tenant about comment `commentId`, read as the table owner. */
const notificationsAbout = (tenantId: string, commentId: string) =>
  rowsOf<NotificationRow>(
    tenantId,
    `select user_id::text as user_id, kind, subject from tenant.notifications
      where subject->>'commentId' = $1 or dedupe_key = $2 order by user_id`,
    [commentId, `comment:${commentId}`],
  );
/** All notifications of a tenant, read as the table owner. */
const allNotifications = (tenantId: string) =>
  rowsOf<Record<string, unknown>>(
    tenantId,
    `select id::text as id, user_id::text as user_id, kind, type_id::text as type_id,
            record_id::text as record_id, subject, text, dedupe_key
       from tenant.notifications order by id`,
  );

/** Runs A's jobs; every run is A's and every run of `comments.notify` ends `done`. */
async function runJobsOfA(): Promise<RanJob[]> {
  const ran = await runJobsUntilIdle({ tenantIds: [w.a.ids.tenantId] });
  expect(
    ran.filter((r) => r.tenantId !== w.a.ids.tenantId).map((r) => `${r.job} ${r.tenantId}`),
  ).toEqual([]);
  const notified = ran.filter((r) => r.job === COMMENTS_NOTIFY_JOB).map((r) => r.outcome);
  expect(notified.filter((o) => o !== 'done')).toEqual([]);
  return ran;
}

describe('the notifications of comments across tenants and users', () => {
  beforeAll(async () => {
    registerServerJobs();
    // The jobs queued so far (the world's and the cases' comments) run before the cases count.
    await runJobsOfA();
  }, 120_000);

  afterAll(async () => {
    await closeJobsHarness();
    await withConn('dispatch', 'tenant', async (c) => {
      await c.query('delete from jobs.failures where tenant_id = $1::uuid', [w.a.ids.tenantId]);
      await c.query('delete from jobs.due where tenant_id = $1::uuid', [w.a.ids.tenantId]);
    });
  }, 30_000);

  it('T07C attack 4: a mention of a member of B, a removed member of A, a member whose role reads nothing or whose read condition leaves the record out: no notification; a member who reads the record is told', async () => {
    const bBefore = await allNotifications(w.b.ids.tenantId);
    // The spare member (own records only) owns a record of their own; A's owner comments on it.
    const created = await callAs(app, asOwnOnly(), 'records.create', {
      typeId: w.a.ids.sharedTypeId,
      values: { [w.a.ids.nameFieldId]: `${w.a.sentinel} spare's record` },
    });
    expect(created.status, JSON.stringify(created.data)).toBe(200);
    const sparesRecord = (created.data as { id: string }).id;
    // On A's record (owned by A's owner), the spare member is outside their read condition and
    // the dual member's role in A reads nothing; the reader reads it (the control).
    const outside = await post(asA(), {
      recordId: w.a.ids.recordId,
      body: `${w.a.sentinel} outside @[${w.a.ids.spareId}] @[${w.dual.userId}] @[${w.a.ids.memberId}]`,
    });
    expect(outside.mentions.map((m) => m.id)).toEqual([
      w.a.ids.spareId,
      w.dual.userId,
      w.a.ids.memberId,
    ]);
    await runJobsOfA();
    expect(await notificationsAbout(w.a.ids.tenantId, outside.id)).toEqual([
      { user_id: w.a.ids.memberId, kind: 'comment.mention', subject: { commentId: outside.id } },
    ]);

    // On the spare member's own record: a mention of B's member (stays text), of the spare member
    // (who owns the record and could read it, but is removed before the job runs), of the dual
    // member, and of the reader.
    const removed = await post(asA(), {
      recordId: sparesRecord,
      body: `${w.a.sentinel} @[${w.b.ids.memberId}] @[${w.a.ids.spareId}] @[${w.dual.userId}] @[${w.a.ids.memberId}]`,
    });
    expect(removed.mentions.map((m) => m.id)).toEqual([
      w.a.ids.spareId,
      w.dual.userId,
      w.a.ids.memberId,
    ]);
    await withConn('migrator', 'platform', (c) =>
      c.query('delete from auth.member where organization_id = $1::uuid and user_id = $2::uuid', [
        w.a.ids.tenantId,
        w.a.ids.spareId,
      ]),
    );
    clearPeopleCache();
    expect(
      await recipientAccess(w.a.db, w.a.ids.tenantId, w.a.ids.spareId, 'k1-comments'),
    ).toBeNull();
    expect(
      await recipientAccess(w.a.db, w.a.ids.tenantId, w.b.ids.memberId, 'k1-comments'),
    ).toBeNull();
    await runJobsOfA();
    // Neither as mentioned nor as the record's owner: only the reader is told.
    expect(await notificationsAbout(w.a.ids.tenantId, removed.id)).toEqual([
      { user_id: w.a.ids.memberId, kind: 'comment.mention', subject: { commentId: removed.id } },
    ]);
    for (const userId of [w.a.ids.spareId, w.dual.userId, w.b.ids.memberId]) {
      const theirs = await rowsOf<{ subject: unknown }>(
        w.a.ids.tenantId,
        `select subject from tenant.notifications
          where user_id = $1::uuid and subject->>'commentId' in ($2, $3)`,
        [userId, outside.id, removed.id],
      );
      expect(theirs, userId).toEqual([]);
    }
    // Nothing reached B: no notification of B's member, and B's rows unchanged.
    expect(await notificationsAbout(w.b.ids.tenantId, removed.id)).toEqual([]);
    expect(await allNotifications(w.b.ids.tenantId)).toEqual(bBefore);
    expect(JSON.stringify(await allNotifications(w.a.ids.tenantId))).not.toContain(
      `${w.a.sentinel} @[`,
    );
    await expectBUnchanged();
  }, 120_000);

  it("T07C attack 6: tenant job comments.notify run for A with B's comment id: nothing of B read into a notification, B's rows unchanged, no notification created in A or B", async () => {
    await runJobsOfA();
    const aBefore = await allNotifications(w.a.ids.tenantId);
    const bBefore = await allNotifications(w.b.ids.tenantId);
    // B's comment mentions B's member; its id, in A's job, finds nothing.
    await inChange(w.a.ids.tenantId, async (tx) => {
      await enqueueJob(tx, COMMENTS_NOTIFY_JOB, { id: w.b.ids.commentId });
      await enqueueJob(tx, COMMENTS_NOTIFY_JOB, { id: w.b.ids.commentId.toUpperCase() });
    });
    const ran = await runJobsOfA();
    expect(ran.filter((r) => r.job === COMMENTS_NOTIFY_JOB).map((r) => r.outcome)).toEqual([
      'done',
      'done',
    ]);
    const aAfter = await allNotifications(w.a.ids.tenantId);
    expect(aAfter, 'no notification created in A').toEqual(aBefore);
    expect(await allNotifications(w.b.ids.tenantId), 'no notification created in B').toEqual(
      bBefore,
    );
    expect(leaksOf(aAfter, w.b)).toEqual([]);
    expect(await notificationsAbout(w.a.ids.tenantId, w.b.ids.commentId)).toEqual([]);
    expect(await notificationsAbout(w.b.ids.tenantId, w.b.ids.commentId)).toEqual([]);
    await expectBUnchanged();

    // Control: a comment of A mentioning the reader, run the same way, tells the reader.
    const control = await post(asA(), {
      recordId: w.a.ids.recordId,
      body: `a word for @[${w.a.ids.memberId}]`,
    });
    await runJobsOfA();
    expect(await notificationsAbout(w.a.ids.tenantId, control.id)).toEqual([
      { user_id: w.a.ids.memberId, kind: 'comment.mention', subject: { commentId: control.id } },
    ]);
    expect((await allNotifications(w.a.ids.tenantId)).length).toBe(aBefore.length + 1);
    await expectBUnchanged();
  }, 120_000);
});
