// T07CS06: the review list of docs/design/part-07.md section 5 (T07C), checked by tests.
// - `logActivity` data holds identifiers and counts only (autobuild/archive/T07C/SPEC.md Q7.43): a
//   number that is not a whole number from 0 (a price, a balance, a measure) is refused, so no
//   field value enters the timeline as a "count".
// - The timeline's change entries come only from `records.history`: `comments.list` reads
//   `tenant.comments` and `tenant.activity` only, so field changes and their values never appear
//   in it, while `records.history` holds them.
// - Every SQL statement of the comment code filters on the tenant: a scan of the statements of
//   `comments/`, `activity/` and `jobs/comments-notify.ts` (the list of the step report).
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { newId } from '@erp/db/id';
import { closeConnections, restoreProcessEnv } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { defineActivityKind, logActivity } from '../../src/activity/log.ts';
import { createComment, listTimeline } from '../../src/comments/store.ts';
import { DEAL, NAME, STAGE } from '../procedures/support.ts';
import {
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

const here = dirname(fileURLToPath(import.meta.url));
const src = join(here, '../../src');

describe('activity data: identifiers and counts only', () => {
  it('a fraction, a negative number or an unsafe integer is refused; a count is written', async () => {
    defineActivityKind({
      key: 'hardening.counts',
      feature: 'records.comments',
      textKey: 'actor.unknown',
    });
    const t = await commentsTenant();
    const log = (data: Record<string, unknown>) =>
      inChange(t.tenantId, (tx) =>
        logActivity(tx, {
          typeId: newId(),
          recordId: newId(),
          kind: 'hardening.counts',
          data: data as never,
        }),
      );
    for (const value of [12.5, -1, -0.5, 2 ** 53, Number.NaN]) {
      await expect(log({ amount: value }), String(value)).rejects.toThrow(/amount/);
    }
    expect(await rowsOf(t.tenantId, 'select 1 from tenant.activity')).toHaveLength(0);
    await log({ count: 0, total: 12, ok: true, ids: [newId()] });
    const rows = await rowsOf<{ data: unknown }>(t.tenantId, 'select data from tenant.activity');
    expect(rows).toHaveLength(1);
    expect(rows[0]?.data).toMatchObject({ count: 0, total: 12, ok: true });
  });
});

describe('the timeline holds no field change', () => {
  let ws: CommentWorkspace;
  beforeAll(async () => {
    ws = await commentWorkspace();
  }, 180_000);

  it('a record changed twice lists its comment only; its history holds the changes', async () => {
    const names = new Map([[ws.members.admin.userId, 'Ada Admin']]);
    const c = await commentCaller(ws, ws.members.admin.userId, { people: peopleOf(names) });
    const secret = `value-${newId()}`;
    const made = await c.store.create(DEAL, { values: { [NAME]: 'Deal one', [STAGE]: 'lead' } });
    const changed = await c.store.update(DEAL, made.id, {
      expectedVersion: made.version,
      values: { [NAME]: `${secret} first` },
    });
    await c.store.update(DEAL, made.id, {
      expectedVersion: changed.version,
      values: { [NAME]: `${secret} second` },
    });
    const history = await c.store.history(DEAL, made.id);
    expect(JSON.stringify(history)).toContain(secret);

    const comment = await createComment(c, { typeId: DEAL, recordId: made.id, body: 'noted' });
    const page = await listTimeline(c, { typeId: DEAL, recordId: made.id, limit: 50 });
    expect(page.entries.map((e) => [e.k, e.id])).toEqual([['comment', comment.id]]);
    expect(JSON.stringify(page)).not.toContain(secret);
  }, 60_000);
});

/** The SQL text of the template literals of `file`, comments left out. */
function statementsOf(file: string): string[] {
  const text = readFileSync(join(src, file), 'utf8')
    .split('\n')
    .filter((line) => !/^\s*(\/\/|\/\*\*?|\*)/.test(line))
    .join('\n');
  return [...text.matchAll(/`([^`]*)`/g)]
    .map((m) => m[1] ?? '')
    .filter((s) => /\b(select|insert|update|delete)\b/i.test(s) && /\btenant\.\w+/.test(s));
}

const NOT_ALIAS = new Set(['where', 'set', 'for', 'order', 'limit', 'on', 'left', 'union']);

/** The tables a statement names, each with whether it is filtered on the tenant. */
function tablesOf(sql: string): { table: string; filtered: boolean }[] {
  const out: { table: string; filtered: boolean }[] = [];
  for (const m of sql.matchAll(/\b(from|join|update|into)\s+tenant\.(\w+)(?:\s+([a-z]\w*))?/gi)) {
    const [, verb = '', table = '', word = ''] = m;
    if (verb.toLowerCase() === 'into') {
      // An insert names `tenant_id` first and gives it `$1` (the transaction's tenant).
      const filtered =
        /^\s*\(\s*tenant_id\s*,/.test(sql.slice((m.index ?? 0) + m[0].length - word.length)) &&
        /values\s*\(\s*\$1::uuid/.test(sql);
      out.push({ table, filtered });
      continue;
    }
    const alias = word && !NOT_ALIAS.has(word.toLowerCase()) ? `${word}.` : '';
    const prefix = alias.replace('.', '\\.');
    const filtered = new RegExp(
      `(^|[^\\w.])${prefix}tenant_id\\s*=\\s*(\\$1::uuid|\\w+\\.tenant_id)`,
    ).test(sql);
    out.push({ table: `${table}${alias ? ` ${word}` : ''}`, filtered });
  }
  return out;
}

describe('every statement filters on the tenant', () => {
  it.each([
    ['comments/store.ts', 8],
    ['activity/log.ts', 1],
    ['jobs/comments-notify.ts', 2],
  ])('%s: each of its %i table references is filtered on tenant_id', (file, count) => {
    const tables = statementsOf(file).flatMap(tablesOf);
    expect(tables).toHaveLength(count);
    expect(tables.filter((t) => !t.filtered)).toEqual([]);
  });

  it('the scan finds an unfiltered statement', () => {
    expect(tablesOf('select id from tenant.comments c where c.id = $2::uuid')).toEqual([
      { table: 'comments c', filtered: false },
    ]);
    expect(tablesOf('update tenant.comments set body = $2 where id = $1::uuid')).toEqual([
      { table: 'comments', filtered: false },
    ]);
    expect(tablesOf('insert into tenant.comments (id, tenant_id) values ($1::uuid, $2)')).toEqual([
      { table: 'comments', filtered: false },
    ]);
  });
});
