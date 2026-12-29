// T07CS04: the notifications of a comment (docs/design/part-07.md 4.5 and 5, T07C; autobuild/SPEC.md
// Q7.46). `commentRecipients` picks the mentioned members, the parent's author and the record's
// owner in that order of preference, each once, never the author, and only those whose own store
// answers `get` for the record. The job `comments.notify`, queued by `createComment`, learns the
// owner through the author's store and calls `commitNotify` once per kind with the dedupe key
// `comment:<id>`, so a second run creates nothing; without `notifications.inbox`, and for a deleted
// comment, nothing is written. The email of a `comment.mention` holds the record's label for its
// reader and never the comment's text (fake inbox). Runs go through `runJobsUntilIdle`.
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { resetLoaderCaches } from '@erp/config/server';
import { ForbiddenError } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, restoreProcessEnv, withConn } from '@erp/db/testing';
import { enqueueJob } from '@erp/jobs';
import { closeJobsHarness, type RanJob, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import { setUserRoles } from '@erp/permissions/server';
import type { RecordStore } from '@erp/records';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { readFakeInbox } from '../../src/adapters/email.ts';
import { COMMENTS_NOTIFY_JOB } from '../../src/comments/jobs.ts';
import { commentRecipients } from '../../src/comments/recipients.ts';
import { createComment, deleteComment, editComment } from '../../src/comments/store.ts';
import { registerServerJobs } from '../../src/index.ts';
import { getKind } from '../../src/notifications/kinds.ts';
import { notificationText } from '../../src/notifications/text.ts';
import { testApp } from '../../src/testing.ts';
import { answer, DEAL, type Member, NAME, ROLE_IDS, STAGE } from '../procedures/support.ts';
import {
  type CommentWorkspace,
  commentCaller,
  commentWorkspace,
  inChange,
  NONE_ROLE,
  peopleOf,
  rowsOf,
} from './support.ts';

// This file shares its worker: it starts and ends with fresh modules (vitest.config.ts).
const envBefore = vi.hoisted(() => {
  vi.resetModules();
  return { ...process.env };
});
afterAll(async () => {
  restoreProcessEnv(envBefore);
  await closeConnections();
  vi.resetModules();
});

process.env.FAKE_INBOX_DIR = mkdtempSync(join(tmpdir(), 'inbox-comments-notify-'));
delete process.env.RESEND_API_KEY;

const FEATURES = ['records.comments', 'notifications.inbox', 'notifications.email'];
const seedActor = { userId: null, staffId: null, requestId: 'comments-notify-test' };
const app = testApp();
let ws: CommentWorkspace;
let admin: Member;
let sales: Member;
let viewer: Member;
let limited: Member;
let mover: Member;
const names = new Map<string, string>();
/** A deal owned by `sales`. */
let deal: { id: string; name: string };

/** Switches features on or off for the tenant, by its override row. */
async function setFeatures(keys: readonly string[], on: boolean): Promise<void> {
  const value = Object.fromEntries(keys.map((k) => [k, on]));
  await withConn('migrator', 'platform', async (c) => {
    for (const key of keys) {
      await c.query('insert into platform.features (key) values ($1) on conflict do nothing', [
        key,
      ]);
    }
    await c.query(
      `insert into platform.tenant_overrides (tenant_id, features)
       values ($1, $2::text::jsonb)
       on conflict (tenant_id) do update
         set features = coalesce(platform.tenant_overrides.features, '{}'::jsonb) || excluded.features`,
      [ws.tenantId, JSON.stringify(value)],
    );
  });
}

const as = (m: Member) => commentCaller(ws, m.userId, { people: peopleOf(names) });

const run = () => runJobsUntilIdle({ tenantIds: [ws.tenantId] });
const notifyRuns = (ran: RanJob[]) =>
  ran.filter((r) => r.job === COMMENTS_NOTIFY_JOB).map((r) => r.outcome);

interface NotificationRow {
  id: string;
  user_id: string;
  kind: string;
  actor: string | null;
  type_id: string | null;
  record_id: string | null;
  subject: unknown;
  text: unknown;
  dedupe_key: string | null;
  email_state: string;
  push_state: string;
}

/** The notifications of comment `commentId`, by user id. */
const notificationsOf = (commentId: string) =>
  rowsOf<NotificationRow>(
    ws.tenantId,
    `select id::text as id, user_id::text as user_id, kind, actor_user_id::text as actor, type_id::text as type_id,
            record_id::text as record_id, subject, text, dedupe_key, email_state, push_state
       from tenant.notifications where subject->>'commentId' = $1 order by user_id`,
    [commentId],
  );
const kindsOf = async (commentId: string) =>
  Object.fromEntries((await notificationsOf(commentId)).map((n) => [n.user_id, n.kind]));
const countAll = async () =>
  Number(
    (
      await rowsOf<{ n: number }>(
        ws.tenantId,
        'select count(*)::int as n from tenant.notifications',
      )
    )[0]?.n,
  );

const makeDeal = async (m: Member, name: string) => {
  const res = await answer<{ id: string }>(
    app.as(m.session, ws.host).call('records.create', {
      typeId: DEAL,
      values: { [NAME]: name, [STAGE]: 'lead' },
    }),
  );
  expect(res.status, JSON.stringify(res.data)).toBe(200);
  return { id: res.data.id, name };
};

const post = async (m: Member, body: string, parentId?: string, recordId = deal.id) =>
  createComment(await as(m), {
    typeId: DEAL,
    recordId,
    body,
    ...(parentId ? { parentId } : {}),
  });

beforeAll(async () => {
  resetJobs();
  registerServerJobs();
  ws = await commentWorkspace();
  ({ admin, sales, viewer, limited } = ws.members);
  mover = ws.mover;
  await setFeatures(FEATURES, true);
  names.set(admin.userId, 'Ada Admin');
  names.set(sales.userId, 'Sam Sales');
  names.set(viewer.userId, 'Vic Viewer');
  names.set(limited.userId, 'Lee Limited');
  names.set(mover.userId, 'Mo Mover');
  deal = await makeDeal(sales, `Deal ${newId().slice(-6)}`);
  // The pending jobs of the setup run before the cases count runs.
  await run();
}, 120_000);

afterAll(async () => {
  await closeJobsHarness();
  await withConn('dispatch', 'tenant', async (c) => {
    await c.query('delete from jobs.failures where tenant_id = $1::uuid', [ws.tenantId]);
    await c.query('delete from jobs.due where tenant_id = $1::uuid', [ws.tenantId]);
  });
  resetJobs();
}, 30_000);

// ---------- commentRecipients, with stores given by the test ----------

const TYPE = newId();
const RECORD = newId();
const [A, B, C, D, E] = Array.from({ length: 5 }, () => newId());

/** A store that answers `get` for the record with `answer`. */
const storeAnswering = (answer: 'row' | 'null' | 'forbidden'): RecordStore =>
  ({
    get: async (typeId: string, id: string) => {
      if (answer === 'forbidden') throw new ForbiddenError('no read');
      if (answer === 'null' || typeId !== TYPE || id !== RECORD) return null;
      return { id, typeId, ownerId: null, values: {} };
    },
  }) as unknown as RecordStore;

/** `storeOf` over a map of answers (a user missing from it is no member: null); it logs calls. */
const storesOf = (answers: Record<string, 'row' | 'null' | 'forbidden'>) => {
  const calls: string[] = [];
  const fn = async (userId: string) => {
    calls.push(userId);
    const a = answers[userId];
    return a ? storeAnswering(a) : null;
  };
  return Object.assign(fn, { calls });
};

describe('commentRecipients', () => {
  it('gives each person the first kind that names them, in the order mention, reply, owner', async () => {
    const storeOf = storesOf({ [A]: 'row', [B]: 'row', [C]: 'row', [D]: 'row' });
    expect(
      await commentRecipients(
        {
          authorId: E,
          mentions: [A, B],
          parentAuthorId: C,
          ownerId: D,
          typeId: TYPE,
          recordId: RECORD,
        },
        storeOf,
      ),
    ).toEqual([
      { userId: A, kind: 'comment.mention' },
      { userId: B, kind: 'comment.mention' },
      { userId: C, kind: 'comment.reply' },
      { userId: D, kind: 'comment.on_owned' },
    ]);
    // A mentioned person who is also the parent's author and the owner: one mention only.
    expect(
      await commentRecipients(
        {
          authorId: E,
          mentions: [A],
          parentAuthorId: A,
          ownerId: A,
          typeId: TYPE,
          recordId: RECORD,
        },
        storesOf({ [A]: 'row' }),
      ),
    ).toEqual([{ userId: A, kind: 'comment.mention' }]);
    // The parent's author who also owns the record: one reply.
    expect(
      await commentRecipients(
        {
          authorId: E,
          mentions: [],
          parentAuthorId: C,
          ownerId: C,
          typeId: TYPE,
          recordId: RECORD,
        },
        storesOf({ [C]: 'row' }),
      ),
    ).toEqual([{ userId: C, kind: 'comment.reply' }]);
  });

  it('never names the author, names each person once and asks each store once', async () => {
    const storeOf = storesOf({ [A]: 'row', [E]: 'row' });
    const got = await commentRecipients(
      {
        authorId: E.toUpperCase(),
        mentions: [E, A, A.toUpperCase(), A],
        parentAuthorId: E,
        ownerId: E,
        typeId: TYPE,
        recordId: RECORD,
      },
      storeOf,
    );
    expect(got).toEqual([{ userId: A, kind: 'comment.mention' }]);
    expect(storeOf.calls).toEqual([A]);
  });

  it('keeps only people whose own store answers get for the record now', async () => {
    const storeOf = storesOf({ [A]: 'null', [B]: 'forbidden', [D]: 'row' });
    expect(
      await commentRecipients(
        // C has no store (no member), A's store finds nothing, B's refuses the type.
        {
          authorId: E,
          mentions: [A, B, 'not-an-id'],
          parentAuthorId: C,
          ownerId: D,
          typeId: TYPE,
          recordId: RECORD,
        },
        storeOf,
      ),
    ).toEqual([{ userId: D, kind: 'comment.on_owned' }]);
    expect(storeOf.calls).toEqual([A, B, C, D]);
    // Nobody at all.
    expect(
      await commentRecipients(
        {
          authorId: E,
          mentions: [],
          parentAuthorId: null,
          ownerId: null,
          typeId: TYPE,
          recordId: RECORD,
        },
        storeOf,
      ),
    ).toEqual([]);
  });

  it('lets an error of a store other than a refusal through', async () => {
    const broken = {
      get: async () => {
        throw new Error('the database is gone');
      },
    } as unknown as RecordStore;
    await expect(
      commentRecipients(
        {
          authorId: E,
          mentions: [A],
          parentAuthorId: null,
          ownerId: null,
          typeId: TYPE,
          recordId: RECORD,
        },
        async () => broken,
      ),
    ).rejects.toThrow('the database is gone');
  });
});

// ---------- the kinds ----------

describe('the comment kinds', () => {
  it('are defined with the feature records.comments, their defaults and texts without the comment', () => {
    expect(getKind('comment.mention')).toMatchObject({
      feature: 'records.comments',
      defaults: { inbox: true, email: 'instant', push: true },
      titleKey: 'comment.mention.title',
    });
    expect(getKind('comment.reply')).toMatchObject({
      feature: 'records.comments',
      defaults: { inbox: true, email: 'digest', push: false },
      titleKey: 'comment.reply.title',
    });
    expect(getKind('comment.on_owned')).toMatchObject({
      feature: 'records.comments',
      defaults: { inbox: true, email: 'digest', push: false },
      titleKey: 'comment.on_owned.title',
    });
    for (const key of ['comment.mention', 'comment.reply', 'comment.on_owned']) {
      const kind = getKind(key);
      expect(kind?.link, key).toBeUndefined();
      expect(kind?.authorText, key).toBeUndefined();
      expect(kind?.bodyKey, key).toBeUndefined();
    }
    expect(notificationText('comment.mention.title')).toBe('{actor} mentioned you on {record}');
    expect(notificationText('comment.reply.title')).toBe(
      '{actor} replied to your comment on {record}',
    );
    expect(notificationText('comment.on_owned.title')).toBe('{actor} commented on {record}');
    for (const key of ['comment.mention', 'comment.reply', 'comment.on_owned']) {
      expect(notificationText(`${key}.title.noRecord`)).not.toContain('{record}');
    }
    expect(notificationText('comment.mention.label')).toBe('Mentions in comments');
    expect(notificationText('comment.reply.label')).toBe('Replies to my comments');
    expect(notificationText('comment.on_owned.label')).toBe('Comments on records I own');
  });
});

// ---------- the job ----------

describe('comments.notify', () => {
  it('notifies the mentioned member, the parent author and the owner with one kind each, never the author, and stores no text', async () => {
    const parent = await post(viewer, 'Has anyone called them?');
    await run();
    // The viewer's comment on the sales member's deal: the owner hears of it.
    expect(await kindsOf(parent.id)).toEqual({ [sales.userId]: 'comment.on_owned' });

    const secret = `secret words ${newId()}`;
    const reply = await post(
      admin,
      `${secret} @[${limited.userId}] @[${admin.userId}] @[${mover.userId}]`,
      parent.id,
    );
    expect(reply.mentions.map((m) => m.id)).toEqual([limited.userId, admin.userId, mover.userId]);
    const ran = await run();
    expect(notifyRuns(ran)).toEqual(['done']);
    // The author (also mentioned) never; the mover's role reads no deal, so no mention for them.
    expect(await kindsOf(reply.id)).toEqual({
      [limited.userId]: 'comment.mention',
      [viewer.userId]: 'comment.reply',
      [sales.userId]: 'comment.on_owned',
    });
    const rows = await notificationsOf(reply.id);
    for (const row of rows) {
      expect(row).toMatchObject({
        actor: admin.userId,
        type_id: DEAL,
        record_id: deal.id,
        subject: { commentId: reply.id },
        text: null,
        dedupe_key: `comment:${reply.id}`,
      });
    }
    const byKind = Object.fromEntries(rows.map((r) => [r.kind, r]));
    expect(byKind['comment.mention']?.email_state).toBe('sent');
    expect(byKind['comment.reply']).toMatchObject({ email_state: 'digest', push_state: 'none' });
    expect(byKind['comment.on_owned']).toMatchObject({ email_state: 'digest', push_state: 'none' });
    expect(JSON.stringify(rows)).not.toContain(secret);
    // The audit rows and events of the job hold the kind and a count only.
    const audit = await rowsOf<{ detail: unknown }>(
      ws.tenantId,
      `select detail from tenant.audit_log where action = 'notification.created'`,
    );
    expect(JSON.stringify(audit)).not.toContain(secret);
  });

  it('gives a mention, not a reply or an owner notification, to the parent author who owns the record and is mentioned', async () => {
    const parent = await post(sales, 'My own deal, my own comment.');
    await run();
    expect(await kindsOf(parent.id)).toEqual({});
    const reply = await post(admin, `@[${sales.userId}] please look`, parent.id);
    await run();
    expect(await kindsOf(reply.id)).toEqual({ [sales.userId]: 'comment.mention' });
    expect(await notificationsOf(reply.id)).toHaveLength(1);
  });

  it("learns the record's owner through the author's store: an author who can no longer read the record tells no owner", async () => {
    await setUserRoles(ws.db, seedActor, mover.userId, [ROLE_IDS.viewer]);
    resetLoaderCaches();
    const comment = await post(mover, `a word for @[${admin.userId}]`);
    // Before the job runs, the author loses the right to read deals.
    await setUserRoles(ws.db, seedActor, mover.userId, [NONE_ROLE]);
    resetLoaderCaches();
    expect(notifyRuns(await run())).toEqual(['done']);
    // The mentioned admin still reads the deal and is told; the owner is not learned.
    expect(await kindsOf(comment.id)).toEqual({ [admin.userId]: 'comment.mention' });

    // Control: while the author reads the deal, the owner is told.
    await setUserRoles(ws.db, seedActor, mover.userId, [ROLE_IDS.viewer]);
    resetLoaderCaches();
    const again = await post(mover, 'now I can read it');
    await run();
    expect(await kindsOf(again.id)).toEqual({ [sales.userId]: 'comment.on_owned' });
    await setUserRoles(ws.db, seedActor, mover.userId, [NONE_ROLE]);
    resetLoaderCaches();
  });

  it('creates nothing on a second run of the same job', async () => {
    const comment = await post(viewer, `@[${admin.userId}] and @[${limited.userId}]`);
    await run();
    const first = await notificationsOf(comment.id);
    expect(first.map((n) => n.kind).sort()).toEqual([
      'comment.mention',
      'comment.mention',
      'comment.on_owned',
    ]);
    const before = await countAll();
    await inChange(ws.tenantId, (tx) => enqueueJob(tx, COMMENTS_NOTIFY_JOB, { id: comment.id }));
    expect(notifyRuns(await run())).toEqual(['done']);
    expect(await countAll()).toBe(before);
    expect(await notificationsOf(comment.id)).toEqual(first);
  });

  it('queues nothing on an edit: a mention added by editing tells nobody', async () => {
    const comment = await post(viewer, 'first words');
    await run();
    expect(await kindsOf(comment.id)).toEqual({ [sales.userId]: 'comment.on_owned' });
    const before = await countAll();
    const edited = await editComment(await as(viewer), {
      id: comment.id,
      body: `first words @[${admin.userId}]`,
    });
    expect(edited.mentions.map((m) => m.id)).toEqual([admin.userId]);
    expect(notifyRuns(await run())).toEqual([]);
    expect(await countAll()).toBe(before);
    expect(await kindsOf(comment.id)).toEqual({ [sales.userId]: 'comment.on_owned' });
  });

  it('writes nothing without notifications.inbox', async () => {
    await setFeatures(['notifications.inbox'], false);
    try {
      const before = await countAll();
      const comment = await post(viewer, `@[${admin.userId}] without an inbox`);
      expect(notifyRuns(await run())).toEqual(['done']);
      expect(await notificationsOf(comment.id)).toEqual([]);
      expect(await countAll()).toBe(before);
    } finally {
      await setFeatures(['notifications.inbox'], true);
    }
  });

  it('notifies nobody of a deleted comment, nor of an id that is no comment', async () => {
    const before = await countAll();
    const comment = await post(viewer, `@[${admin.userId}] soon gone`);
    await deleteComment(await as(viewer), { id: comment.id });
    await inChange(ws.tenantId, async (tx) => {
      await enqueueJob(tx, COMMENTS_NOTIFY_JOB, { id: newId() });
      await enqueueJob(tx, COMMENTS_NOTIFY_JOB, { id: 'not-an-id' });
      await enqueueJob(tx, COMMENTS_NOTIFY_JOB, {});
    });
    expect(notifyRuns(await run())).toEqual(['done', 'done', 'done', 'done']);
    expect(await notificationsOf(comment.id)).toEqual([]);
    expect(await countAll()).toBe(before);
  });

  it("mails a mention with the record's label for its reader and never the comment's text", async () => {
    const secret = `confidential ${newId()}`;
    const comment = await post(sales, `${secret} @[${admin.userId}]`);
    await run();
    const [row] = await notificationsOf(comment.id);
    expect(row).toMatchObject({
      user_id: admin.userId,
      kind: 'comment.mention',
      email_state: 'sent',
    });
    const mail = (await readFakeInbox(admin.email)).filter((m) =>
      m.text.includes(`/inbox?n=${row?.id}`),
    );
    expect(mail).toHaveLength(1);
    const text = JSON.stringify(mail);
    expect(text).toContain(`mentioned you on ${deal.name}`);
    expect(text).not.toContain(secret);
    expect(text).not.toContain('@[');
  });
});
