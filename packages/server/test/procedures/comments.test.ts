// `comments.list`, `create`, `edit` and `remove` (step T07CS03, docs/design/part-07.md 4.5): the
// comment store over the tenant API, on a tenant of the CRM template with `records.comments` given
// by an override. Every role that reads deals posts, replies, edits, removes and lists; a mention
// token comes back with the member's name; a repeated `commandId` answers the first comment and
// writes one row; a support session writes nothing; a record the caller cannot read is NOT_FOUND;
// a tenant without the feature answers NOT_FOUND to all four.
import {
  COMMENT_BODY_MAX as CONTRACT_BODY_MAX,
  TIMELINE_LIMIT_DEFAULT as CONTRACT_LIMIT_DEFAULT,
  TIMELINE_LIMIT_MAX as CONTRACT_LIMIT_MAX,
  contract,
} from '@erp/api-contract';
import { newId } from '@erp/db/id';
import { closeConnections, restoreProcessEnv, withConn } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import type { z } from 'zod';
import { createSupportSession } from '../../src/auth/index.ts';
import {
  COMMENT_BODY_MAX,
  TIMELINE_LIMIT_DEFAULT,
  TIMELINE_LIMIT_MAX,
} from '../../src/comments/store.ts';
import { clearPeopleCache } from '../../src/notifications/people.ts';
import { testApp } from '../../src/testing.ts';
import { type CommentWorkspace, commentWorkspace } from '../comments/support.ts';
import { redeemedSupportHandoff, rowsOf } from '../notifications/support.ts';
import {
  AMOUNT,
  answer,
  crmWorkspace,
  DEAL,
  type Member,
  NAME,
  ROLE_NAMES,
  STAGE,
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

interface CommentEntry {
  k: 'comment';
  id: string;
  at: string;
  author: { id: string; name: string };
  body: string;
  mentions: { id: string; name: string }[];
  parentId: string | null;
  editedAt: string | null;
  deleted: boolean;
  mine: boolean;
}
interface Refusal {
  code?: string;
  data?: { issues?: { path: string; code: string }[] };
}

const app = testApp();
let ws: CommentWorkspace;
let deal: string;

const call = <T = unknown>(
  m: Member | { session: { cookie: string } },
  path: string,
  input?: unknown,
) => answer<T>(app.as(m.session, ws.host).call(path, input));
const codeOf = (data: unknown) => (data as Refusal).code;
const entryOf = (data: unknown) => (data as { entry: CommentEntry }).entry;
const commentsIn = (data: unknown) =>
  (data as { entries: CommentEntry[] }).entries.filter((e) => e.k === 'comment');

/** Switches features on for a tenant by an override row, before any request reads it. */
async function switchOn(tenantId: string, features: string[]): Promise<void> {
  await withConn('migrator', 'platform', async (c) => {
    for (const key of features) {
      await c.query('insert into platform.features (key) values ($1) on conflict do nothing', [
        key,
      ]);
    }
    await c.query(
      `insert into platform.tenant_overrides (tenant_id, features) values ($1, $2::text::jsonb)
       on conflict (tenant_id) do update
         set features = coalesce(platform.tenant_overrides.features, '{}'::jsonb) || excluded.features`,
      [tenantId, JSON.stringify(Object.fromEntries(features.map((k) => [k, true])))],
    );
  });
}

/** Gives a user a name in the sign-in library. */
const nameUser = (userId: string, name: string) =>
  withConn('migrator', 'platform', (c) =>
    c.query('update auth."user" set name = $1 where id = $2::uuid', [name, userId]),
  );

/** The comment rows of the workspace, read as the table owner. */
const rowsWhere = (where: string, params: unknown[]) =>
  rowsOf<{ id: string; body: string; author_id: string }>(
    ws.tenantId,
    `select id::text as id, body, author_id::text as author_id from tenant.comments
      where ${where} order by created_at, id`,
    params,
  );

beforeAll(async () => {
  ws = await commentWorkspace();
  await switchOn(ws.tenantId, ['records.comments']);
  for (const role of ROLE_NAMES) {
    await nameUser(ws.members[role].userId, `${role[0]?.toUpperCase()}${role.slice(1)} Person`);
  }
  clearPeopleCache();
  const created = await call<{ id: string }>(ws.members.admin, 'records.create', {
    typeId: DEAL,
    values: {
      [NAME]: 'Comment deal',
      [STAGE]: 'lead',
      [AMOUNT]: { amount: 1000, currency: 'EUR' },
    },
  });
  expect(created.status, JSON.stringify(created.data)).toBe(200);
  deal = created.data.id;
}, 120_000);

describe('comments procedures', () => {
  it('create, reply, edit, remove and list as each role of the workspace', async () => {
    const top = await call(ws.members.admin, 'comments.create', {
      typeId: DEAL,
      recordId: deal,
      body: 'The first word',
    });
    expect(top.status, JSON.stringify(top.data)).toBe(200);
    const parent = entryOf(top.data);
    for (const role of ROLE_NAMES) {
      const m = ws.members[role];
      const posted = await call(m, 'comments.create', {
        typeId: DEAL,
        recordId: deal,
        body: `${role} says hello`,
      });
      expect(posted.status, `${role}: ${JSON.stringify(posted.data)}`).toBe(200);
      const own = entryOf(posted.data);
      expect(own).toMatchObject({
        k: 'comment',
        author: { id: m.userId, name: `${role[0]?.toUpperCase()}${role.slice(1)} Person` },
        body: `${role} says hello`,
        mentions: [],
        parentId: null,
        editedAt: null,
        deleted: false,
        mine: true,
      });
      const replied = await call(m, 'comments.create', {
        typeId: DEAL,
        recordId: deal,
        body: `${role} replies`,
        parentId: parent.id,
      });
      expect(replied.status, `${role}: ${JSON.stringify(replied.data)}`).toBe(200);
      const reply = entryOf(replied.data);
      expect(reply.parentId).toBe(parent.id);

      const edited = await call(m, 'comments.edit', { id: own.id, body: `${role} said hello` });
      expect(edited.status, `${role}: ${JSON.stringify(edited.data)}`).toBe(200);
      expect(entryOf(edited.data)).toMatchObject({ id: own.id, body: `${role} said hello` });
      expect(entryOf(edited.data).editedAt).not.toBeNull();

      const listed = await call(m, 'comments.list', { typeId: DEAL, recordId: deal, limit: 50 });
      expect(listed.status, `${role}: ${JSON.stringify(listed.data)}`).toBe(200);
      const entries = commentsIn(listed.data);
      expect(entries.find((e) => e.id === own.id)).toMatchObject({
        body: `${role} said hello`,
        mine: true,
      });
      expect(entries.find((e) => e.id === parent.id)).toMatchObject({
        body: 'The first word',
        mine: role === 'admin',
      });
      expect(entries.find((e) => e.id === reply.id)?.parentId).toBe(parent.id);

      const removed = await call(m, 'comments.remove', { id: own.id });
      expect(removed.status, `${role}: ${JSON.stringify(removed.data)}`).toBe(200);
      expect(removed.data).toEqual({ ok: true });
      const after = await call(m, 'comments.list', { typeId: DEAL, recordId: deal, limit: 50 });
      expect(commentsIn(after.data).map((e) => e.id)).not.toContain(own.id);
    }
  });

  it('edit is the author’s only; remove the author’s or customize’s', async () => {
    const posted = await call(ws.members.sales, 'comments.create', {
      typeId: DEAL,
      recordId: deal,
      body: 'Sales wrote this',
    });
    const id = entryOf(posted.data).id;
    for (const role of ['admin', 'viewer', 'limited'] as const) {
      const edit = await call(ws.members[role], 'comments.edit', { id, body: 'not yours' });
      expect(edit.status, role).toBe(403);
      expect(codeOf(edit.data), role).toBe('FORBIDDEN');
    }
    for (const role of ['viewer', 'limited'] as const) {
      const remove = await call(ws.members[role], 'comments.remove', { id });
      expect(remove.status, role).toBe(403);
    }
    expect((await rowsWhere('id = $1::uuid', [id]))[0]?.body).toBe('Sales wrote this');
    // The admin holds `customize`.
    const removed = await call(ws.members.admin, 'comments.remove', { id });
    expect(removed.status, JSON.stringify(removed.data)).toBe(200);
  });

  it('shows a mention token with the member’s name; a token of a non-member stays text', async () => {
    const viewer = ws.members.viewer;
    const outsider = newId();
    const res = await call(ws.members.sales, 'comments.create', {
      typeId: DEAL,
      recordId: deal,
      body: `Look @[${viewer.userId}] and @[${outsider}]`,
    });
    expect(res.status, JSON.stringify(res.data)).toBe(200);
    expect(entryOf(res.data).mentions).toEqual([{ id: viewer.userId, name: 'Viewer Person' }]);
    const listed = await call(ws.members.limited, 'comments.list', {
      typeId: DEAL,
      recordId: deal,
      limit: 50,
    });
    expect(commentsIn(listed.data).find((e) => e.id === entryOf(res.data).id)).toMatchObject({
      body: `Look @[${viewer.userId}] and @[${outsider}]`,
      mentions: [{ id: viewer.userId, name: 'Viewer Person' }],
    });
  });

  it('a repeated commandId returns the first entry and writes one row', async () => {
    const commandId = newId();
    const input = { typeId: DEAL, recordId: deal, body: `Once only ${commandId}`, commandId };
    const first = await call(ws.members.sales, 'comments.create', input);
    expect(first.status, JSON.stringify(first.data)).toBe(200);
    const again = await call(ws.members.sales, 'comments.create', input);
    expect(again.status, JSON.stringify(again.data)).toBe(200);
    expect(entryOf(again.data).id).toBe(entryOf(first.data).id);
    expect(await rowsWhere('body = $1', [input.body])).toHaveLength(1);
  });

  it('refuses the writes of a support session with FORBIDDEN; it still reads', async () => {
    const m = ws.members.sales;
    const posted = await call(m, 'comments.create', {
      typeId: DEAL,
      recordId: deal,
      body: 'Before the support session',
    });
    const id = entryOf(posted.data).id;
    const handoff = await redeemedSupportHandoff(m.userId, ws.tenantId);
    const support = await createSupportSession(m.userId, ws.tenantId, handoff.id, handoff.staffId);
    const as = { session: { cookie: support.setCookie.split(';')[0] as string } };
    for (const [path, input] of [
      ['comments.create', { typeId: DEAL, recordId: deal, body: 'From support' }],
      ['comments.edit', { id, body: 'Edited by support' }],
      ['comments.remove', { id }],
    ] as const) {
      const res = await call(as, path, input);
      expect(res.status, `${path}: ${JSON.stringify(res.data)}`).toBe(403);
      expect(codeOf(res.data), path).toBe('FORBIDDEN');
    }
    expect(await rowsWhere('body = $1', ['From support'])).toEqual([]);
    expect((await rowsWhere('id = $1::uuid', [id]))[0]?.body).toBe('Before the support session');
    const listed = await call(as, 'comments.list', { typeId: DEAL, recordId: deal, limit: 50 });
    expect(listed.status, JSON.stringify(listed.data)).toBe(200);
    expect(commentsIn(listed.data).map((e) => e.id)).toContain(id);
  });

  it('lists a readable record and answers NOT_FOUND for one the caller cannot read', async () => {
    const readable = await call(ws.members.viewer, 'comments.list', {
      typeId: DEAL,
      recordId: deal,
    });
    expect(readable.status, JSON.stringify(readable.data)).toBe(200);
    expect(readable.data).toMatchObject({ nextCursor: null });
    // `mover` holds a role that reads nothing.
    for (const [path, input] of [
      ['comments.list', { typeId: DEAL, recordId: deal }],
      ['comments.create', { typeId: DEAL, recordId: deal, body: 'Cannot see it' }],
    ] as const) {
      const res = await call(ws.mover, path, input);
      expect(res.status, `${path}: ${JSON.stringify(res.data)}`).toBe(404);
      expect(codeOf(res.data), path).toBe('NOT_FOUND');
    }
    expect(await rowsWhere('body = $1', ['Cannot see it'])).toEqual([]);
    // A record id that does not exist, and a limit beyond 50.
    const missing = await call(ws.members.viewer, 'comments.list', {
      typeId: DEAL,
      recordId: newId(),
    });
    expect(missing.status).toBe(404);
    const tooMany = await call(ws.members.viewer, 'comments.list', {
      typeId: DEAL,
      recordId: deal,
      limit: 51,
    });
    expect(tooMany.status, JSON.stringify(tooMany.data)).toBe(400);
  });

  it('pages the timeline with the cursor, newest first', async () => {
    const record = await call<{ id: string }>(ws.members.admin, 'records.create', {
      typeId: DEAL,
      values: { [NAME]: 'Paged deal', [STAGE]: 'lead', [AMOUNT]: { amount: 5, currency: 'EUR' } },
    });
    const bodies = ['one', 'two', 'three', 'four', 'five'];
    for (const body of bodies) {
      const res = await call(ws.members.sales, 'comments.create', {
        typeId: DEAL,
        recordId: record.data.id,
        body,
      });
      expect(res.status).toBe(200);
    }
    const seen: string[] = [];
    let cursor: string | undefined;
    for (let page = 0; page < 5; page += 1) {
      const res = await call<{ entries: CommentEntry[]; nextCursor: string | null }>(
        ws.members.viewer,
        'comments.list',
        { typeId: DEAL, recordId: record.data.id, limit: 2, ...(cursor ? { cursor } : {}) },
      );
      expect(res.status, JSON.stringify(res.data)).toBe(200);
      seen.push(...res.data.entries.map((e) => e.body));
      if (!res.data.nextCursor) break;
      cursor = res.data.nextCursor;
    }
    expect(seen).toEqual([...bodies].reverse());
  });
});

describe('the limits of the contract and of the store', () => {
  it('are the same numbers, and the contract refuses what the store would', () => {
    expect([CONTRACT_BODY_MAX, CONTRACT_LIMIT_DEFAULT, CONTRACT_LIMIT_MAX]).toEqual([
      COMMENT_BODY_MAX,
      TIMELINE_LIMIT_DEFAULT,
      TIMELINE_LIMIT_MAX,
    ]);
    const input = contract.comments.edit['~orpc'].inputSchema as z.ZodType;
    const valid = (text: string) => input.safeParse({ id: newId(), body: text }).success;
    // Counted in characters (code points) as the store and the column count them.
    expect(valid('x'.repeat(COMMENT_BODY_MAX))).toBe(true);
    expect(valid('x'.repeat(COMMENT_BODY_MAX + 1))).toBe(false);
    expect(valid('\u{1F600}'.repeat(COMMENT_BODY_MAX))).toBe(true);
    expect(valid('\u{1F600}'.repeat(COMMENT_BODY_MAX + 1))).toBe(false);
    expect(valid('')).toBe(false);
  });
});

describe('without the feature records.comments', () => {
  it('answers NOT_FOUND to all four procedures, even for a deal the member reads', async () => {
    const off = await crmWorkspace();
    const admin = app.as(off.members.admin.session, off.host);
    const created = await admin.call('records.create', {
      typeId: DEAL,
      values: { [NAME]: 'No comments', [STAGE]: 'lead', [AMOUNT]: { amount: 1, currency: 'EUR' } },
    });
    expect(created.status, JSON.stringify(created.data)).toBe(200);
    const recordId = (created.data as { id: string }).id;
    for (const [path, input] of [
      ['comments.list', { typeId: DEAL, recordId }],
      ['comments.create', { typeId: DEAL, recordId, body: 'x' }],
      ['comments.edit', { id: newId(), body: 'x' }],
      ['comments.remove', { id: newId() }],
    ] as const) {
      const res = await admin.call(path, input);
      expect(res.status, path).toBe(404);
      expect(codeOf(res.data), path).toBe('NOT_FOUND');
    }
    const rows = await rowsOf(off.tenantId, 'select id from tenant.comments');
    expect(rows).toEqual([]);
  }, 60_000);
});
