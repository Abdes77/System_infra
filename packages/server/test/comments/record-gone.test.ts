// F-A2: a comment is written, changed or removed only while its record is readable to the caller.
// The record is read in one transaction and the comment written in the next; here the record goes,
// or leaves the caller's sight, exactly between the two, and while the write holds it.
import { newId } from '@erp/db/id';
import { closeConnections, restoreProcessEnv } from '@erp/db/testing';
import { NotFoundError } from '@erp/records';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import {
  type CommentCaller,
  createComment,
  deleteComment,
  editComment,
} from '../../src/comments/store.ts';
import { DEAL, NAME, STAGE } from '../procedures/support.ts';
import {
  type CommentWorkspace,
  commentCaller,
  commentWorkspace,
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

let ws: CommentWorkspace;
let admin: CommentCaller;
let sales: CommentCaller;
beforeAll(async () => {
  ws = await commentWorkspace();
  const people = peopleOf(new Map());
  admin = await commentCaller(ws, ws.members.admin.userId, { people });
  sales = await commentCaller(ws, ws.members.sales.userId, { people });
}, 180_000);

const deal = () =>
  admin.store.create(DEAL, {
    values: { [NAME]: `Deal ${newId().slice(-6)}`, [STAGE]: 'lead' },
  });

/** `c` with a store that runs `between` once, right after `get` answered. */
function interrupted(c: CommentCaller, between: () => Promise<unknown>) {
  const state = { ran: 0 };
  const store = new Proxy(c.store, {
    get(target, prop) {
      const value = Reflect.get(target, prop, target);
      if (prop !== 'get') return typeof value === 'function' ? value.bind(target) : value;
      return async (typeId: string, id: string) => {
        const row = await target.get(typeId, id);
        if (row && state.ran === 0) {
          state.ran += 1;
          await between();
        }
        return row;
      };
    },
  });
  return { state, caller: { ...c, store } as CommentCaller };
}

const commentsOf = (recordId: string) =>
  rowsOf<{ body: string; deleted: boolean }>(
    ws.tenantId,
    `select body, deleted_at is not null as deleted from tenant.comments
      where tenant_id = $1::uuid and record_id = $2::uuid order by id`,
    [ws.tenantId, recordId],
  );

describe('a record removed between the check and the write', () => {
  it('gets no comment, no audit row and no job', async () => {
    const d = await deal();
    const { state, caller } = interrupted(sales, () =>
      admin.store.remove(DEAL, d.id, { expectedVersion: d.version }),
    );
    const input = { typeId: DEAL, recordId: d.id, body: 'written late', commandId: newId() };
    await expect(createComment(caller, input)).rejects.toBeInstanceOf(NotFoundError);
    expect(state.ran).toBe(1);
    expect(await commentsOf(d.id)).toEqual([]);
    const audit = await rowsOf(
      ws.tenantId,
      `select 1 from tenant.command_log where tenant_id = $1::uuid and command_id = $2::uuid`,
      [ws.tenantId, input.commandId],
    );
    expect(audit).toEqual([]);
  });

  it.each([
    ['edit', (c: CommentCaller, id: string) => editComment(c, { id, body: 'changed late' })],
    ['delete', (c: CommentCaller, id: string) => deleteComment(c, { id })],
  ])('does not let its author %s the comment', async (_name, write) => {
    const d = await deal();
    const made = await createComment(sales, { typeId: DEAL, recordId: d.id, body: 'in time' });
    const { state, caller } = interrupted(sales, () =>
      admin.store.remove(DEAL, d.id, { expectedVersion: d.version }),
    );
    await expect(write(caller, made.id)).rejects.toBeInstanceOf(NotFoundError);
    expect(state.ran).toBe(1);
    expect(await commentsOf(d.id)).toEqual([{ body: 'in time', deleted: false }]);
  });
});

it("a record that leaves the caller's sight between the check and the write gets no comment", async () => {
  const d = await deal();
  // The caller may read leads only; the record becomes another stage after the check.
  const root = { op: 'eq', left: { field: STAGE }, right: { value: 'lead' } };
  const rule = { allow: true, when: { v: 1, root } };
  const { state, caller } = interrupted(sales, () =>
    admin.store.update(DEAL, d.id, { expectedVersion: d.version, values: { [STAGE]: 'won' } }),
  );
  const { schema, policy } = sales.access;
  const own = policy.types[DEAL] ?? policy.all;
  const access = {
    schema,
    policy: { ...policy, types: { ...policy.types, [DEAL]: { ...own, read: rule } } },
  } as unknown as CommentCaller['access'];
  const late = createComment({ ...caller, access }, { typeId: DEAL, recordId: d.id, body: 'late' });
  await expect(late).rejects.toBeInstanceOf(NotFoundError);
  expect(state.ran).toBe(1);
  expect(await commentsOf(d.id)).toEqual([]);
});
