// T07CS02b: the comment store (docs/design/part-07.md 4.5 and 5; autobuild/SPEC.md Q7.42, Q7.45).
// Every function answers only when the caller's record store answers `get` for the record; the
// refusals come in the order not found, forbidden, invalid; a staff actor writes nothing; the
// timeline is one statement over comments and activity entries, newest first, keyset on
// `(at, id)`; audit rows and events hold identifiers only. The callers are members of a CRM
// tenant with their record store from `accessFor`; `people` is given by the test.
import { ForbiddenError, getTenantDb, ValidationError } from '@erp/db';
import { newId } from '@erp/db/id';
import { closeConnections, restoreProcessEnv } from '@erp/db/testing';
import { NotFoundError } from '@erp/records';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { defineActivityKind } from '../../src/activity/log.ts';
import {
  COMMENT_BODY_MAX,
  type CommentCaller,
  type CommentEntry,
  createComment,
  deleteComment,
  editComment,
  listTimeline,
  TIMELINE_LIMIT_DEFAULT,
  TIMELINE_LIMIT_MAX,
  type TimelineEntry,
} from '../../src/comments/store.ts';
import { accessFor } from '../../src/context.ts';
import { DEAL, type Member, NAME, STAGE } from '../procedures/support.ts';
import {
  type CallerOptions,
  type CommentWorkspace,
  commentCaller,
  commentsTenant,
  commentWorkspace,
  inChange,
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

const NOTED = defineActivityKind({
  key: 'storetest.noted',
  feature: 'records.comments',
  textKey: 'actor.unknown',
});
/** A kind whose feature the callers of the paging case do not have. */
const ELSEWHERE = defineActivityKind({
  key: 'storetest.elsewhere',
  feature: 'notifications.inbox',
  textKey: 'actor.unknown',
});

let ws: CommentWorkspace;
let admin: Member;
let sales: Member;
let viewer: Member;
let mover: Member;
/** Members by id and name, and 25 more people who are "members" only for `people`. */
const names = new Map<string, string>();
const others = Array.from({ length: 25 }, () => newId());

beforeAll(async () => {
  ws = await commentWorkspace();
  ({ admin, sales, viewer } = ws.members);
  mover = ws.mover;
  names.set(admin.userId, 'Ada Admin');
  names.set(sales.userId, 'Sam Sales');
  names.set(viewer.userId, 'Vic Viewer');
  names.set(ws.members.limited.userId, 'Lee Limited');
  names.set(mover.userId, 'Mo Mover');
  others.forEach((id, i) => {
    names.set(id, `Person ${i}`);
  });
}, 180_000);

/** The caller of member `m`; `people` names the members of `names` unless given. */
const as = (m: Member, options: Partial<CallerOptions> = {}): Promise<CommentCaller> =>
  commentCaller(ws, m.userId, { people: peopleOf(names), ...options });

/** A new deal, created by the admin. */
async function newDeal(name = 'Deal'): Promise<string> {
  const c = await as(admin);
  const row = await c.store.create(DEAL, {
    values: { [NAME]: `${name} ${newId().slice(-6)}`, [STAGE]: 'lead' },
  });
  return row.id;
}

/** The `path:code` of each issue of the `ValidationError` `p` rejects with. */
async function issuesOf(p: Promise<unknown>): Promise<string[]> {
  try {
    await p;
  } catch (error) {
    if (error instanceof ValidationError) return error.issues.map((i) => `${i.path}:${i.code}`);
    throw error;
  }
  throw new Error('expected a ValidationError');
}

const commentRows = (recordId: string) =>
  rowsOf<{ id: string; body: string; mentions: string[]; deleted: boolean; parent_id: string }>(
    ws.tenantId,
    `select id::text as id, body, to_jsonb(mentions) as mentions, deleted_at is not null as deleted,
            parent_id::text as parent_id
       from tenant.comments where record_id = $1::uuid order by created_at, id`,
    [recordId],
  );

const topicsOf = async (commentId: string): Promise<string[]> =>
  (
    await rowsOf<{ topic: string }>(
      ws.tenantId,
      `select topic from tenant.outbox where payload->>'commentId' = $1 order by created_at, id`,
      [commentId],
    )
  ).map((r) => r.topic);

const post = (c: CommentCaller, recordId: string, body: string, parentId?: string) =>
  createComment(c, { typeId: DEAL, recordId, body, ...(parentId ? { parentId } : {}) });

const list = (c: CommentCaller, recordId: string, more: { cursor?: string; limit?: number } = {}) =>
  listTimeline(c, { typeId: DEAL, recordId, ...more });

const commentsOf = (entries: TimelineEntry[]): CommentEntry[] =>
  entries.filter((e): e is CommentEntry => e.k === 'comment');

describe('the comment store', () => {
  it('store: not found for all four', async () => {
    const deal = await newDeal();
    const c = await as(admin);
    const own = await post(c, deal, 'on a readable deal');

    // A record no store answers, a type that does not exist, ids that are not ids.
    for (const [typeId, recordId] of [
      [DEAL, newId()],
      [newId(), deal],
      [DEAL, 'not-an-id'],
    ] as const) {
      await expect(listTimeline(c, { typeId, recordId })).rejects.toBeInstanceOf(NotFoundError);
      await expect(createComment(c, { typeId, recordId, body: 'x' })).rejects.toBeInstanceOf(
        NotFoundError,
      );
    }
    for (const id of [newId(), 'not-an-id']) {
      await expect(editComment(c, { id, body: 'x' })).rejects.toBeInstanceOf(NotFoundError);
      await expect(deleteComment(c, { id })).rejects.toBeInstanceOf(NotFoundError);
    }

    // A member whose store reads no deal: all four are not found, even for a comment that exists.
    const m = await as(mover, { canRemoveAny: true });
    await expect(list(m, deal)).rejects.toBeInstanceOf(NotFoundError);
    await expect(post(m, deal, 'x')).rejects.toBeInstanceOf(NotFoundError);
    await expect(editComment(m, { id: own.id, body: 'x' })).rejects.toBeInstanceOf(NotFoundError);
    await expect(deleteComment(m, { id: own.id })).rejects.toBeInstanceOf(NotFoundError);

    // Another tenant: its own store answers nothing of this one, its database holds no comment.
    const other = await commentsTenant();
    const actor = { userId: other.ownerId, staffId: null, requestId: newId() };
    const db = getTenantDb(other.tenantId);
    const { store } = await accessFor({
      tenantId: other.tenantId,
      user: { id: other.ownerId },
      features: ['records.comments'],
      db,
      actor,
    });
    const b: CommentCaller = {
      db,
      store,
      actor,
      features: ['records.comments'],
      lang: 'en',
      canRemoveAny: true,
      people: peopleOf(new Map([[other.ownerId, 'Owner']])),
    };
    await expect(list(b, deal)).rejects.toBeInstanceOf(NotFoundError);
    await expect(post(b, deal, 'x')).rejects.toBeInstanceOf(NotFoundError);
    await expect(editComment(b, { id: own.id, body: 'x' })).rejects.toBeInstanceOf(NotFoundError);
    await expect(deleteComment(b, { id: own.id })).rejects.toBeInstanceOf(NotFoundError);

    // A deleted comment is not found for edit and delete.
    const gone = await post(c, deal, 'to delete');
    await deleteComment(c, { id: gone.id });
    await expect(editComment(c, { id: gone.id, body: 'x' })).rejects.toBeInstanceOf(NotFoundError);
    await expect(deleteComment(c, { id: gone.id })).rejects.toBeInstanceOf(NotFoundError);

    const rows = await commentRows(deal);
    expect(rows.map((r) => [r.id, r.body])).toEqual([
      [own.id, 'on a readable deal'],
      [gone.id, ''],
    ]);
  });

  it('store: staff forbidden', async () => {
    const deal = await newDeal();
    const own = await post(await as(admin), deal, 'written by the member');
    const staff = await as(admin, { staff: true, canRemoveAny: true });
    await expect(post(staff, deal, 'from support')).rejects.toBeInstanceOf(ForbiddenError);
    await expect(editComment(staff, { id: own.id, body: 'changed' })).rejects.toBeInstanceOf(
      ForbiddenError,
    );
    await expect(deleteComment(staff, { id: own.id })).rejects.toBeInstanceOf(ForbiddenError);
    // Reading answers as the store does.
    const page = await list(staff, deal);
    expect(page.entries.map((e) => e.id)).toEqual([own.id]);
    // Not found comes before forbidden.
    const staffMover = await as(mover, { staff: true });
    await expect(post(staffMover, deal, 'x')).rejects.toBeInstanceOf(NotFoundError);
    await expect(deleteComment(staffMover, { id: own.id })).rejects.toBeInstanceOf(NotFoundError);

    const rows = await commentRows(deal);
    expect(rows).toEqual([
      { id: own.id, body: 'written by the member', mentions: [], deleted: false, parent_id: null },
    ]);
  });

  it('store: 20 mentions', async () => {
    const deal = await newDeal();
    const c = await as(sales);
    const twenty = others.slice(0, 20);
    const strangers = [newId(), newId(), newId()];
    const body = [
      'Please look:',
      ...twenty.map((id) => `@[${id}]`),
      `again @[${twenty[0]?.toUpperCase()}]`,
      ...strangers.map((id) => `@[${id}]`),
    ].join(' ');
    const entry = await post(c, deal, body);
    expect(entry.mentions).toEqual(twenty.map((id) => ({ id, name: names.get(id) })));
    expect(entry.body).toBe(body);
    expect(entry.author).toEqual({ id: sales.userId, name: 'Sam Sales' });
    expect(entry.mine).toBe(true);
    const [row] = await commentRows(deal);
    expect(row?.mentions).toEqual(twenty);
    // The tokens of people who are not members stay in the body as text, and are not stored.
    for (const id of strangers) {
      expect(row?.body).toContain(`@[${id}]`);
      expect(row?.mentions).not.toContain(id);
    }

    // 21 members is one too many; nothing is written.
    const many = others.slice(0, 21).map((id) => `@[${id}]`);
    expect(await issuesOf(post(c, deal, many.join(' ')))).toEqual(['body:too_many_mentions']);
    expect(await commentRows(deal)).toHaveLength(1);

    // Someone who left is named '' in the list.
    const left = new Map(names);
    left.delete(twenty[0] as string);
    const page = await list(await as(viewer, { people: peopleOf(left) }), deal);
    const [shown] = commentsOf(page.entries);
    expect(shown?.mentions[0]).toEqual({ id: twenty[0], name: '' });
    expect(shown?.mentions[1]).toEqual({ id: twenty[1], name: names.get(twenty[1] as string) });
    expect(shown?.mine).toBe(false);
  });

  it('store: reply rules', async () => {
    const deal = await newDeal();
    const elsewhere = await newDeal('Other');
    const c = await as(viewer);
    const top = await post(c, deal, 'a question');
    const reply = await post(c, deal, 'an answer', top.id);
    expect(reply.parentId).toBe(top.id);
    const upper = await post(c, deal, 'another answer', top.id.toUpperCase());
    expect(upper.parentId).toBe(top.id);

    // A reply to a reply, a comment of another record, a deleted comment, no comment at all.
    const foreign = await post(c, elsewhere, 'on another deal');
    const gone = await post(c, deal, 'soon deleted');
    await deleteComment(c, { id: gone.id });
    for (const parentId of [reply.id, foreign.id, gone.id, newId(), 'not-an-id']) {
      expect(await issuesOf(post(c, deal, 'a reply', parentId)), parentId).toEqual([
        'parentId:invalid_parent',
      ]);
    }
    expect(
      await issuesOf(createComment(c, { typeId: DEAL, recordId: deal, body: 'x', parentId: '' })),
    ).toEqual(['parentId:invalid_parent']);
    expect((await commentRows(deal)).map((r) => r.id)).toEqual([
      top.id,
      reply.id,
      upper.id,
      gone.id,
    ]);
    // The audit row of a reply names its parent.
    const [audit] = await rowsOf<{ detail: unknown }>(
      ws.tenantId,
      `select detail from tenant.audit_log
        where action = 'comment.created' and object_kind = 'comment' and object_id::text = $1`,
      [reply.id],
    );
    expect(audit?.detail).toEqual({
      typeId: DEAL,
      recordId: deal,
      commentId: reply.id,
      parentId: top.id,
    });
  });

  it('store: edit and delete by the author', async () => {
    const deal = await newDeal();
    const author = await as(sales);
    const reader = await as(viewer);
    const first = await post(author, deal, `for @[${viewer.userId}]`);
    expect(first.editedAt).toBeNull();

    const edited = await editComment(author, { id: first.id, body: `for @[${admin.userId}] now` });
    expect(edited.body).toBe(`for @[${admin.userId}] now`);
    expect(edited.mentions).toEqual([{ id: admin.userId, name: 'Ada Admin' }]);
    expect(edited.editedAt).toMatch(/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}\.\d{3}Z$/);
    expect(edited.at).toBe(first.at);
    expect(edited.mine).toBe(true);

    // Someone else may neither edit nor delete it.
    await expect(editComment(reader, { id: first.id, body: 'mine now' })).rejects.toBeInstanceOf(
      ForbiddenError,
    );
    await expect(deleteComment(reader, { id: first.id })).rejects.toBeInstanceOf(ForbiddenError);

    const seen = commentsOf((await list(reader, deal)).entries);
    expect(seen).toEqual([{ ...edited, mine: false }]);
    expect(commentsOf((await list(author, deal)).entries)).toEqual([edited]);

    expect(await deleteComment(author, { id: first.id })).toEqual({ ok: true });
    const [row] = await commentRows(deal);
    expect(row).toEqual({
      id: first.id,
      body: '',
      mentions: [],
      deleted: true,
      parent_id: null,
    });
    expect((await list(reader, deal)).entries).toEqual([]);
    await expect(editComment(author, { id: first.id, body: 'back' })).rejects.toBeInstanceOf(
      NotFoundError,
    );
    const topics = await topicsOf(first.id);
    expect(topics).toContain('comment.created');
    expect(topics).toContain('comment.edited');
    expect(topics).toContain('comment.deleted');
    const [payload] = await rowsOf<{ payload: unknown }>(
      ws.tenantId,
      `select payload from tenant.outbox where topic = 'comment.deleted' and payload->>'commentId' = $1`,
      [first.id],
    );
    expect(payload?.payload).toEqual({ typeId: DEAL, recordId: deal, commentId: first.id });
  });

  it('store: remove with customize', async () => {
    const deal = await newDeal();
    const written = await post(await as(viewer), deal, 'by the viewer');
    const plain = await as(sales, { canRemoveAny: false });
    await expect(deleteComment(plain, { id: written.id })).rejects.toBeInstanceOf(ForbiddenError);
    const customizer = await as(admin, { canRemoveAny: true });
    // `customize` removes, it does not edit.
    await expect(
      editComment(customizer, { id: written.id, body: 'rewritten' }),
    ).rejects.toBeInstanceOf(ForbiddenError);
    expect(await deleteComment(customizer, { id: written.id })).toEqual({ ok: true });
    const [row] = await commentRows(deal);
    expect(row?.deleted).toBe(true);
    const audit = await rowsOf<{ action: string; actor: string; detail: unknown }>(
      ws.tenantId,
      `select action, actor_user_id::text as actor, detail from tenant.audit_log
        where object_kind = 'comment' and object_id::text = $1 order by at, id`,
      [written.id],
    );
    expect(audit).toEqual([
      {
        action: 'comment.created',
        actor: viewer.userId,
        detail: { typeId: DEAL, recordId: deal, commentId: written.id },
      },
      {
        action: 'comment.deleted',
        actor: admin.userId,
        detail: { typeId: DEAL, recordId: deal, commentId: written.id },
      },
    ]);
  });

  it('store: deleted with replies', async () => {
    const deal = await newDeal();
    const c = await as(admin);
    const top = await post(c, deal, `ask @[${viewer.userId}]`);
    const r1 = await post(c, deal, 'one', top.id);
    const r2 = await post(c, deal, 'two', top.id);
    await deleteComment(c, { id: top.id });

    const shown = commentsOf((await list(c, deal)).entries);
    expect(shown.map((e) => e.id)).toEqual([r2.id, r1.id, top.id]);
    const parent = shown.find((e) => e.id === top.id);
    expect(parent).toEqual({
      ...top,
      body: '',
      mentions: [],
      deleted: true,
    });
    // Still shown while one reply is left.
    await deleteComment(c, { id: r1.id });
    expect(commentsOf((await list(c, deal)).entries).map((e) => [e.id, e.deleted])).toEqual([
      [r2.id, false],
      [top.id, true],
    ]);
    await deleteComment(c, { id: r2.id });
    expect((await list(c, deal)).entries).toEqual([]);
  });

  it('store: deleted without replies is gone', async () => {
    const deal = await newDeal();
    const c = await as(sales);
    const kept = await post(c, deal, 'kept');
    const alone = await post(c, deal, 'alone');
    await deleteComment(c, { id: alone.id });
    const top = await post(c, deal, 'with a reply that goes');
    const reply = await post(c, deal, 'a reply', top.id);
    await deleteComment(c, { id: reply.id });
    // A deleted reply is never shown; its parent is not deleted.
    expect(commentsOf((await list(c, deal)).entries).map((e) => e.id)).toEqual([top.id, kept.id]);
    await deleteComment(c, { id: top.id });
    expect((await list(c, deal)).entries.map((e) => e.id)).toEqual([kept.id]);
  });

  it('store: paging 60 entries', async () => {
    const deal = await newDeal();
    // Six moments, two of them a microsecond apart; ten entries at each, five in each table.
    const moments = [
      '2026-03-01T09:00:00.000000Z',
      '2026-03-01T09:00:00.123456Z',
      '2026-03-01T09:00:00.123457Z',
      '2026-03-01T09:00:01.500000Z',
      '2026-03-01T09:00:02.000001Z',
      '2026-03-01T09:00:03.999999Z',
    ];
    const expected: { at: string; id: string; k: 'comment' | 'event' }[] = [];
    await inChange(ws.tenantId, async (tx) => {
      for (const at of moments) {
        for (let i = 0; i < 5; i++) {
          const comment = newId();
          await tx.query(
            `insert into tenant.comments
               (tenant_id, id, type_id, record_id, author_id, body, created_at)
             values ($1::uuid, $2::uuid, $3::uuid, $4::uuid, $5::uuid, $6, $7::timestamptz)`,
            [tx.tenantId, comment, DEAL, deal, admin.userId, `comment ${at} ${i}`, at],
          );
          expected.push({ at, id: comment, k: 'comment' });
          const event = newId();
          await tx.query(
            `insert into tenant.activity
               (tenant_id, id, type_id, record_id, kind, actor_user_id, at, data)
             values ($1::uuid, $2::uuid, $3::uuid, $4::uuid, $5, $6::uuid, $7::timestamptz,
                     $8::jsonb)`,
            [
              tx.tenantId,
              event,
              DEAL,
              deal,
              NOTED.key,
              i % 2 === 0 ? viewer.userId : null,
              at,
              JSON.stringify({ count: i }),
            ],
          );
          expected.push({ at, id: event, k: 'event' });
        }
        // Not shown: a kind whose feature the caller lacks, and a kind defined nowhere.
        for (const kind of [ELSEWHERE.key, 'storetest.undefined']) {
          await tx.query(
            `insert into tenant.activity (tenant_id, id, type_id, record_id, kind, at)
             values ($1::uuid, $2::uuid, $3::uuid, $4::uuid, $5, $6::timestamptz)`,
            [tx.tenantId, newId(), DEAL, deal, kind, at],
          );
        }
      }
    });
    expected.sort((a, b) =>
      a.at === b.at ? (a.id < b.id ? 1 : a.id > b.id ? -1 : 0) : a.at < b.at ? 1 : -1,
    );
    expect(expected).toHaveLength(60);

    for (const limit of [25, 7]) {
      const people = peopleOf(names);
      const c = await as(viewer, { people, features: ['records.comments'] });
      const seen: TimelineEntry[] = [];
      const sizes: number[] = [];
      let cursor: string | undefined;
      let pages = 0;
      for (;;) {
        const page = await list(c, deal, { limit, ...(cursor ? { cursor } : {}) });
        pages += 1;
        sizes.push(page.entries.length);
        seen.push(...page.entries);
        if (page.nextCursor === null) break;
        expect(page.entries).toHaveLength(limit);
        cursor = page.nextCursor;
        expect(cursor).toMatch(/^[A-Za-z0-9_-]+$/);
      }
      // No gap, no repeat, in the order (at, id) descending.
      expect(seen.map((e) => e.id)).toEqual(expected.map((e) => e.id));
      expect(sizes).toEqual(limit === 25 ? [25, 25, 10] : [7, 7, 7, 7, 7, 7, 7, 7, 4]);
      // One `people` call per page.
      expect(people.calls).toBe(pages);
      for (const [i, entry] of seen.entries()) {
        const want = expected[i];
        expect(entry.k).toBe(want?.k);
        expect(entry.at).toBe(`${want?.at.slice(0, 23)}Z`);
      }
    }

    // The default page is 25; the entries of an event.
    const c = await as(admin, { features: ['records.comments'] });
    const first = await list(c, deal);
    expect(first.entries).toHaveLength(TIMELINE_LIMIT_DEFAULT);
    const events = first.entries.filter((e) => e.k === 'event');
    expect(events.length).toBeGreaterThan(0);
    for (const e of events) {
      expect(e.kind).toBe(NOTED.key);
      expect(e.text).toBe('Someone');
      if (e.actor) expect(e.actor).toEqual({ id: viewer.userId, name: 'Vic Viewer' });
    }
    expect(events.some((e) => e.actor === null)).toBe(true);
    const comments = commentsOf(first.entries);
    expect(comments[0]?.author).toEqual({ id: admin.userId, name: 'Ada Admin' });
    expect(comments[0]?.mine).toBe(true);
    // With the feature of the other kind, its entries join the timeline.
    const wider = await as(admin, { features: ['records.comments', 'notifications.inbox'] });
    const head = await list(wider, deal, { limit: TIMELINE_LIMIT_MAX });
    expect(head.entries).toHaveLength(TIMELINE_LIMIT_MAX);
    const tail = await list(wider, deal, {
      limit: TIMELINE_LIMIT_MAX,
      cursor: head.nextCursor as string,
    });
    expect(tail.nextCursor).toBeNull();
    const all = [...head.entries, ...tail.entries];
    expect(all).toHaveLength(66);
    expect(all.filter((e) => e.k === 'event' && e.kind === ELSEWHERE.key)).toHaveLength(6);
  });

  it('store: commandId replay', async () => {
    const deal = await newDeal();
    const c = await as(sales);
    const commandId = newId();
    const input = { typeId: DEAL, recordId: deal, body: 'only once', commandId };
    const first = await createComment(c, input);
    const again = await createComment(c, input);
    expect(again).toEqual(first);
    expect(await commentRows(deal)).toHaveLength(1);
    expect(await topicsOf(first.id)).toEqual(['comment.created']);

    // The replay answers the comment as it is now.
    const edited = await editComment(c, { id: first.id, body: 'changed since' });
    expect(await createComment(c, input)).toEqual(edited);
    expect(await commentRows(deal)).toHaveLength(1);

    // The same id for another record is refused, and so is an id that is not a lower-case UUID.
    const other = await newDeal();
    expect(await issuesOf(createComment(c, { ...input, recordId: other }))).toEqual([
      'commandId:key_reused',
    ]);
    for (const bad of ['not-an-id', newId().toUpperCase()]) {
      expect(await issuesOf(createComment(c, { ...input, commandId: bad }))).toEqual([
        'commandId:invalid_format',
      ]);
    }
    expect(await commentRows(other)).toHaveLength(0);
    expect(await commentRows(deal)).toHaveLength(1);
  });

  it('store: audit holds no body', async () => {
    const deal = await newDeal();
    const c = await as(viewer);
    const top = await post(c, deal, `SECRET-PLANET for @[${sales.userId}]`);
    const reply = await post(c, deal, `SECRET-COMET to @[${admin.userId}]`, top.id);
    await editComment(c, { id: top.id, body: `SECRET-MOON @[${admin.userId}]` });
    await editComment(c, { id: reply.id, body: 'SECRET-STAR' });
    await deleteComment(c, { id: reply.id });
    await deleteComment(c, { id: top.id });
    const ids = [top.id, reply.id];

    const audit = await rowsOf<{ action: string; detail: unknown }>(
      ws.tenantId,
      `select action, detail from tenant.audit_log
        where object_kind = 'comment'
          and object_id::text in (select jsonb_array_elements_text($1::jsonb))
        order by at, id`,
      [JSON.stringify(ids)],
    );
    expect(audit.map((a) => a.action).sort()).toEqual([
      'comment.created',
      'comment.created',
      'comment.deleted',
      'comment.deleted',
      'comment.edited',
      'comment.edited',
    ]);
    const outbox = await rowsOf<{ topic: string; payload: unknown }>(
      ws.tenantId,
      `select topic, payload from tenant.outbox
        where payload->>'commentId' in (select jsonb_array_elements_text($1::jsonb))`,
      [JSON.stringify(ids)],
    );
    for (const topic of ['comment.created', 'comment.edited', 'comment.deleted']) {
      expect(outbox.filter((o) => o.topic === topic)).toHaveLength(2);
    }
    for (const text of [...audit.map((a) => a.detail), ...outbox.map((o) => o.payload)]) {
      const json = JSON.stringify(text);
      expect(json).not.toMatch(/SECRET/);
      expect(json).not.toContain('@[');
      expect(json).not.toContain(sales.userId);
      expect(json).not.toContain(admin.userId);
      expect(Object.keys(text as object).sort()).toEqual(
        expect.arrayContaining(['commentId', 'recordId', 'typeId']),
      );
      expect(
        Object.keys(text as object).every((k) =>
          ['commentId', 'recordId', 'typeId', 'parentId'].includes(k),
        ),
      ).toBe(true);
    }
  });

  it('store: refusal codes', async () => {
    const deal = await newDeal();
    const c = await as(sales);
    const create = (body: unknown, more: Record<string, unknown> = {}) =>
      issuesOf(createComment(c, { typeId: DEAL, recordId: deal, body: body as string, ...more }));

    expect(await create('')).toEqual(['body:empty']);
    expect(await create('  \n\t ')).toEqual(['body:empty']);
    expect(await create(undefined)).toEqual(['body:empty']);
    expect(await create('x'.repeat(COMMENT_BODY_MAX + 1))).toEqual(['body:too_long']);
    expect(await create('😀'.repeat(COMMENT_BODY_MAX + 1))).toEqual(['body:too_long']);
    expect(await create(others.map((id) => `@[${id}]`).join(' '))).toEqual([
      'body:too_many_mentions',
    ]);
    expect(await create('fine', { parentId: newId() })).toEqual(['parentId:invalid_parent']);
    expect(await create('', { parentId: newId() })).toEqual([
      'body:empty',
      'parentId:invalid_parent',
    ]);
    expect(await create('fine', { commandId: 'nope' })).toEqual(['commandId:invalid_format']);
    // The longest body, counted in characters (an emoji is one, two UTF-16 units).
    const longest = await post(c, deal, '😀'.repeat(COMMENT_BODY_MAX));
    expect([...longest.body]).toHaveLength(COMMENT_BODY_MAX);

    expect(await issuesOf(editComment(c, { id: longest.id, body: ' ' }))).toEqual(['body:empty']);
    expect(
      await issuesOf(editComment(c, { id: longest.id, body: 'y'.repeat(COMMENT_BODY_MAX + 1) })),
    ).toEqual(['body:too_long']);

    // A cursor of another record's timeline is not a cursor of this one.
    const otherDeal = await newDeal();
    await post(c, otherDeal, 'one');
    await post(c, otherDeal, 'two');
    const otherCursor = (await list(c, otherDeal, { limit: 1 })).nextCursor as string;
    expect(otherCursor).toEqual(expect.any(String));
    const garbage = Buffer.from(JSON.stringify({ v: 1, f: deal, at: 'x', id: 'y' })).toString(
      'base64url',
    );
    const late = Buffer.from(
      JSON.stringify({ v: 1, f: deal, at: '2026-02-30T00:00:00.000000Z', id: newId() }),
    ).toString('base64url');
    for (const cursor of ['!!', 'abc', garbage, late, otherCursor]) {
      expect(await issuesOf(list(c, deal, { cursor })), cursor).toEqual(['cursor:invalid_cursor']);
    }
    for (const limit of [0, 51, 2.5, -1]) {
      expect(await issuesOf(list(c, deal, { limit })), String(limit)).toEqual([
        'limit:invalid_limit',
      ]);
    }
    expect(await issuesOf(list(c, deal, { limit: 0, cursor: '!!' }))).toEqual([
      'limit:invalid_limit',
      'cursor:invalid_cursor',
    ]);
    expect((await list(c, deal, { limit: 50 })).entries).toHaveLength(1);
    expect((await list(c, deal, { limit: 1 })).entries).toHaveLength(1);

    // Not found, then forbidden, then invalid.
    const m = await as(mover);
    await expect(post(m, deal, '')).rejects.toBeInstanceOf(NotFoundError);
    await expect(list(m, deal, { limit: 0 })).rejects.toBeInstanceOf(NotFoundError);
    await expect(editComment(m, { id: longest.id, body: '' })).rejects.toBeInstanceOf(
      NotFoundError,
    );
    const staff = await as(sales, { staff: true });
    await expect(post(staff, deal, '')).rejects.toBeInstanceOf(ForbiddenError);
    await expect(editComment(staff, { id: longest.id, body: '' })).rejects.toBeInstanceOf(
      ForbiddenError,
    );
    const reader = await as(viewer);
    await expect(editComment(reader, { id: longest.id, body: '' })).rejects.toBeInstanceOf(
      ForbiddenError,
    );
    expect((await commentRows(deal)).map((r) => r.id)).toEqual([longest.id]);
  });
});
