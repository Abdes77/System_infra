// The audit log keeps quiet (TUP5S06; autobuild/SPEC.md Q47.14, docs/design/part-47.md section 9,
// rows 3 and 17): an admin with every grant, and staff who act as one in a support session, learn
// from `audit.list` and its export neither that a colleague changed their own app, nor when or how
// often, and a restore's row does not count it. Everything goes over HTTP. Each case first shows
// through the staff reading that the rows it looks for are in the log.
import {
  AUDIT_LOG_SOURCE,
  commitChange,
  decodeAuditCursor,
  type Json,
  readAuditPage,
  uuid7Floor,
} from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { parseCsv } from '../../src/procedures/csv.ts';
import { AUDIT_EXPORT_PAGE } from '../../src/routes/audit-export.ts';
import { type TestApp, testApp } from '../../src/testing.ts';
import { removeSupportStaff } from '../support/staff-member.ts';
import { createPersonalWorld, type Person, type PersonalWorld } from './support.ts';

afterAll(removeSupportStaff);

const HOUR = 3_600_000;

interface Item {
  id: string;
  at: string;
  actorUserId: string | null;
  action: string;
  objectKind: string;
  objectId: string;
  detail: Json;
}
interface Page {
  items: Item[];
  nextCursor: string | null;
}
interface Seed {
  action: string;
  detail?: Json;
  user?: string;
  staff?: string;
  kind?: string;
  /** How long ago, in milliseconds; now when absent. */
  ago?: number;
  table?: 'tenant.audit_log' | 'tenant.audit_log_v2';
}

let w: PersonalWorld;
let app: TestApp;
beforeAll(async () => {
  w = await createPersonalWorld(['audit.log']);
  app = testApp();
}, 240_000);

/** Inserts rows into the owner's workspace, a millisecond apart, the first the newest; their ids. */
async function seed(rows: readonly Seed[]): Promise<string[]> {
  const now = Date.now();
  return withConn('migrator', 'tenant', async (c) => {
    await c.query('begin');
    await c.query(`select set_config('app.tenant_id', $1, true)`, [w.owner.tenantId]);
    const ids: string[] = [];
    for (const [i, r] of rows.entries()) {
      const at = now - (r.ago ?? 0) - i;
      const id = `${uuid7Floor(at).slice(0, 14)}${newId().slice(14)}`;
      await c.query(
        `insert into ${r.table ?? 'tenant.audit_log_v2'} (tenant_id, id, at, actor_user_id,
           actor_staff_id, action, object_kind, object_id, detail, request_id)
         values ($1::uuid, $2::uuid, $3::timestamptz, $4::uuid, $5::uuid, $6, $7, $2, $8::jsonb,
           'quiet')`,
        [
          w.owner.tenantId,
          id,
          new Date(at).toISOString(),
          r.user ?? w.colleague.userId,
          r.staff ?? null,
          r.action,
          r.kind ?? 'personal',
          JSON.stringify(r.detail ?? {}),
        ],
      );
      ids.push(id);
    }
    await c.query('commit');
    return ids;
  });
}

const list = async (input: Record<string, unknown>, who: Person = w.owner): Promise<Page> => {
  const res = await w.call(who, 'audit.list', input);
  expect(res.status, JSON.stringify(res.data)).toBe(200);
  return res.data as Page;
};

/** Every row `audit.list` answers, `limit` a page; each page but the last is whole. */
async function walk(
  filter: Record<string, unknown> = {},
  limit = 100,
  who: Person = w.owner,
): Promise<Item[]> {
  const seen: Item[] = [];
  let cursor: string | null = null;
  do {
    const page: Page = await list({ ...filter, limit, ...(cursor ? { cursor } : {}) }, who);
    if (page.nextCursor !== null) expect(page.items).toHaveLength(limit);
    seen.push(...page.items);
    cursor = page.nextCursor;
  } while (cursor !== null);
  return seen;
}
const idsOf = (items: readonly { id: string }[]) => items.map((i) => i.id);

/** The ids of every row of the workspace, as the staff reader has them. */
async function staffIds(): Promise<string[]> {
  const seen: string[] = [];
  let cursor: string | null = null;
  do {
    const after = cursor === null ? null : decodeAuditCursor(cursor);
    const page = await w.a.db.read((tx) => readAuditPage(tx, {}, after, 500, { reader: 'staff' }));
    seen.push(...idsOf(page.rows));
    cursor = page.nextCursor;
  } while (cursor !== null);
  return seen;
}

/** The tenant's reader has all of `kept` and none of `hidden`, which are in the log. */
async function expectQuiet(
  seen: readonly { id: string }[],
  { hidden, kept }: { hidden: readonly string[]; kept: readonly string[] },
): Promise<void> {
  expect(hidden.length).toBeGreaterThan(0);
  expect(await staffIds()).toEqual(expect.arrayContaining([...hidden, ...kept]));
  const ids = idsOf(seen);
  expect(ids).toEqual(expect.arrayContaining([...kept]));
  expect(ids.filter((id) => hidden.includes(id))).toEqual([]);
}

/** What a colleague's work on their own app leaves in the log, and the rows of another part. */
const CHANGED: Seed = { action: 'personal.changed' };
const CONFIRMED: Seed = {
  action: 'ai.action_confirm',
  kind: 'ai_action',
  detail: { procedure: 'personal.fields.create' },
};
const AUTO: Seed = {
  action: 'ai.action_auto',
  kind: 'ai_action',
  detail: { procedure: 'personal.layout.change' },
};

/** The file of the export for `who`: its lines as rows. */
async function exported(
  format: 'csv' | 'jsonl',
  filter: Record<string, string> = {},
  who: Person = w.owner,
): Promise<Item[]> {
  const query = new URLSearchParams({
    from: new Date(Date.now() - 24 * HOUR).toISOString(),
    to: new Date(Date.now() + HOUR).toISOString(),
    format,
    ...filter,
  });
  const res = await app.as(who, who.host).get(`/api/audit/export?${query}`);
  expect(res.status).toBe(200);
  const text = await res.text();
  if (format === 'jsonl') {
    return text
      .split('\n')
      .filter(Boolean)
      .map((line) => JSON.parse(line) as Item);
  }
  const [header = [], ...rows] = parseCsv(text);
  return rows.map((row) => {
    const item = Object.fromEntries(header.map((key, i) => [key, row[i]]));
    return { ...item, detail: JSON.parse(String(item.detail)) } as unknown as Item;
  });
}

/** The row a restore of the workspace writes, `personal` with what the members' own things add. */
const restored = (personal: boolean) => ({
  runId: newId(),
  tables: {
    records: { deleted: 5, inserted: 9 },
    users: { deleted: 1, inserted: 1 },
    ...(personal
      ? {
          personal_users: { deleted: 3, inserted: 4 },
          personal_values: { deleted: 30, inserted: 41 },
        }
      : {}),
  },
  outbox: {
    setAside: personal ? 25 : 7,
    byTopic: {
      'mail.send': 4,
      'personalised.mail': 3,
      ...(personal ? { 'personal.changed': 16, 'personal.swept': 2 } : {}),
    },
  },
  undoAt: '2026-12-01T00:00:00.000Z',
  ms: 12,
  replays: ['config.republish'],
  imports: { stopped: 1 },
  totals: { marked: 2 },
  versions: { records: 12, ...(personal ? { personal_values: 9 } : {}) },
});
/** What every reader of the tenant gets of the row with the members' own things. */
const restoredAsSeen = (row: ReturnType<typeof restored>) => ({
  ...restored(false),
  runId: row.runId,
});
const sumOf = (counts: Record<string, number>) => Object.values(counts).reduce((a, b) => a + b, 0);

describe('audit.list', () => {
  it('quiet list: without a filter no change of the own app shows, in either log table', async () => {
    const tables = ['tenant.audit_log', 'tenant.audit_log_v2'] as const;
    const hidden = await seed(
      tables.flatMap((table) => [CHANGED, CONFIRMED, AUTO].map((r) => ({ ...r, table }))),
    );
    const kept = await seed(
      tables.flatMap((table) =>
        ['personal.reset', 'personal.shared', 'personal.unshared', 'record.update'].map(
          (action) => ({ action, table }),
        ),
      ),
    );
    await expectQuiet(await walk(), { hidden, kept });
  });

  it('quiet list: by person, a colleague who changed only their own app has no rows at all', async () => {
    const quiet = newId();
    const busy = newId();
    const hidden = await seed([CHANGED, CONFIRMED, CHANGED].map((r) => ({ ...r, user: quiet })));
    const [mine = '', ...kept] = await seed([
      { ...CHANGED, user: busy },
      { action: 'record.update', user: busy },
    ]);
    const page = await list({ actorUserId: quiet });
    // The answer about somebody who never did anything, whole.
    expect(page).toEqual({ items: [], nextCursor: null });
    expect(page).toEqual(await list({ actorUserId: newId() }));
    const seen = await walk({ actorUserId: busy });
    expect(idsOf(seen)).toEqual(kept);
    await expectQuiet(seen, { hidden: [...hidden, mine], kept });
  });

  it('quiet list: by action, personal.changed typed into the filter gives an empty page', async () => {
    const hidden = await seed([CHANGED, CHANGED]);
    const page = await list({ action: 'personal.changed' });
    expect(page).toEqual({ items: [], nextCursor: null });
    await expectQuiet(page.items, { hidden, kept: [] });
  });

  it('quiet list: by object kind, only what is no secret', async () => {
    const hidden = await seed([CHANGED, { ...CONFIRMED, kind: 'personal' }]);
    const kept = await seed([{ action: 'personal.reset' }]);
    const seen = await walk({ objectKind: 'personal' });
    expect(seen.map((i) => i.action)).not.toContain('personal.changed');
    await expectQuiet(seen, { hidden, kept });
  });

  it('quiet list: by dates, inside the window and at its edges, with every other filter beside them', async () => {
    const user = newId();
    const staff = newId();
    const ago = 48 * HOUR;
    const rows = [CHANGED, { action: 'record.update' }, CONFIRMED, { action: 'x.y' }, AUTO];
    const ids = await seed(rows.map((r) => ({ ...r, user, staff, ago })));
    const hidden = [ids[0], ids[2], ids[4]] as string[];
    const kept = [ids[1], ids[3]] as string[];
    const from = new Date(Date.now() - ago - HOUR).toISOString();
    const to = new Date(Date.now() - ago + HOUR).toISOString();
    for (const window of [{ from, to }, { from }, { to }]) {
      const seen = await walk({ ...window, actorUserId: user });
      expect(idsOf(seen)).toEqual(kept);
      await expectQuiet(seen, { hidden, kept });
      const byStaff = await walk({ ...window, actorUserId: user, staffOnly: true });
      expect(idsOf(byStaff)).toEqual(kept);
      const one = { ...window, actorUserId: user, action: 'ai.action_confirm' };
      expect(await list(one)).toEqual({ items: [], nextCursor: null });
    }
  });

  it('quiet list: a page of 50 with hidden rows between is 50 long', async () => {
    const user = newId();
    const rows = Array.from({ length: 60 }, (_, i) => [
      { action: 'record.update', user, detail: { i } },
      { ...CHANGED, user },
      { ...CONFIRMED, user },
    ]).flat();
    const ids = await seed(rows);
    const kept = ids.filter((_, i) => i % 3 === 0);
    // The limit nobody names is 50 too.
    for (const limit of [{ limit: 50 }, {}]) {
      const page = await list({ actorUserId: user, ...limit });
      expect(idsOf(page.items)).toEqual(kept.slice(0, 50));
      expect(page.nextCursor).not.toBeNull();
      const rest = await list({ actorUserId: user, cursor: page.nextCursor });
      expect(idsOf(rest.items)).toEqual(kept.slice(50));
      expect(rest.nextCursor).toBeNull();
    }
    expect((await list({ limit: 50 })).items).toHaveLength(50);
  });

  it('quiet list: the cursor walks over them and names none, also past the last row', async () => {
    const user = newId();
    // Hidden rows first, in long runs, and last: neither may leave an empty or a further page.
    const run = (n: number) => Array.from({ length: n }, () => ({ ...CHANGED, user }));
    const one = { action: 'record.update', user };
    const rows = [...run(7), one, one, ...run(9), one, one, one, one, ...run(5)];
    const ids = await seed(rows);
    const kept = ids.filter((_, i) => rows[i]?.action === 'record.update');
    const staff = await staffIds();
    expect(staff).toEqual(expect.arrayContaining(ids));
    for (const limit of [1, 2, 3, 6]) {
      const seen: string[] = [];
      let cursor: string | null = null;
      let pages = 0;
      do {
        const page: Page = await list({
          actorUserId: user,
          limit,
          ...(cursor ? { cursor } : {}),
        });
        seen.push(...idsOf(page.items));
        cursor = page.nextCursor;
        pages += 1;
        // The position is the last row the reader was given, never one they were not.
        if (cursor) expect(decodeAuditCursor(cursor)?.id).toBe(page.items.at(-1)?.id);
      } while (cursor !== null);
      expect(seen, `${limit}`).toEqual(kept);
      expect(pages, `${limit}`).toBe(kept.length / limit);
    }
  });

  it('quiet list: a row as the assistant writes it, by the procedure it names', async () => {
    const row = (action: string, procedure: string): Seed => ({
      action,
      kind: 'ai_action',
      detail: { procedure, conversationId: newId() },
    });
    const hidden = await seed([
      row('ai.action_confirm', 'personal.fields.create'),
      row('ai.action_auto', 'personal.pages.create'),
      row('ai.action_failed', 'personal.layout.change'),
    ]);
    const kept = await seed([
      row('ai.action_confirm', 'records.update'),
      row('ai.action_confirm', 'personal.admin.reset'),
      row('ai.action_auto', 'personal.pages.share'),
      row('ai.action_auto', 'personal.pages.unshare'),
      { action: 'ai.action_confirm', kind: 'ai_action', detail: {} },
    ]);
    const seen = await walk({ objectKind: 'ai_action' });
    await expectQuiet(seen, { hidden, kept });
    expect(seen.find((i) => i.id === kept[1])?.detail).toMatchObject({
      procedure: 'personal.admin.reset',
    });
  });

  it('quiet list: the rows of the daily sweep and of an erasure, as commitChange writes them', async () => {
    const write = (id: string, did: string) =>
      commitChange(w.a.db, {
        actor: { userId: null, staffId: null, requestId: 'quiet-sweep' },
        action: 'personal.changed',
        object: { kind: 'personal', id },
        authorize: async () => {},
        validate: async () => {},
        apply: async () => null,
        audit: () => ({ did }),
        events: () => [{ topic: 'personal.swept', payload: {} }],
      });
    for (const did of ['mark', 'delete', 'forget', 'stamp']) await write('sweep', did);
    await write('erasure', 'forget');
    const written = await w.a.db.read((tx) =>
      tx.query<{ id: string }>(
        `select a.id::text as id from ${AUDIT_LOG_SOURCE} a
          where a.tenant_id = $1::uuid and a.request_id = 'quiet-sweep'`,
        [tx.tenantId],
      ),
    );
    expect(written).toHaveLength(5);
    const seen = await walk();
    await expectQuiet(seen, { hidden: idsOf(written), kept: [] });
    expect(seen.map((i) => i.objectId)).not.toEqual(expect.arrayContaining(['sweep']));
    expect(seen.map((i) => i.objectId)).not.toEqual(expect.arrayContaining(['erasure']));
  });

  it('quiet list: staff in a support session read as the member they act as', async () => {
    const hidden = await seed([CHANGED, CONFIRMED, { ...CHANGED, user: w.owner.userId }]);
    const kept = await seed([{ action: 'record.update' }]);
    const seen = await walk({}, 100, w.support);
    await expectQuiet(seen, { hidden, kept });
    expect(await list({ action: 'personal.changed' }, w.support)).toEqual({
      items: [],
      nextCursor: null,
    });
    // Nor does the owner of the app see their own rows there: the log is not their history.
    await expectQuiet(await walk(), { hidden, kept });
  });

  it("quiet list: a restore's row does not count the members' own things, its total neither", async () => {
    const [withOwn, plain] = [restored(true), restored(false)];
    const action = 'tenant.restore.applied';
    const ids = await seed(
      [withOwn, plain].map((detail) => ({ action, kind: 'tenant_restore_run', detail })),
    );
    const seen = await walk({ action });
    const detailOf = (id: string | undefined) => seen.find((i) => i.id === id)?.detail;
    const cut = detailOf(ids[0]) as ReturnType<typeof restored>;
    expect(cut).toEqual(restoredAsSeen(withOwn));
    expect(JSON.stringify(cut)).not.toMatch(/personal[_.]/);
    expect(cut.outbox.setAside).toBe(sumOf(cut.outbox.byTopic));
    // A row without them is answered as it stands.
    expect(detailOf(ids[1])).toEqual(plain);
    const bySupport = await walk({ action }, 100, w.support);
    expect(bySupport.find((i) => i.id === ids[0])?.detail).toEqual(cut);
  });

  it("quiet list: a restore's row of another shape is answered without an error", async () => {
    const action = 'tenant.restore.quiet_shapes';
    const details: [Json, Json][] = [
      [{}, {}],
      [
        { tables: 3, outbox: 4 },
        { tables: 3, outbox: 4 },
      ],
      [{ tables: { personal_users: 1 } }, { tables: {} }],
      [{ versions: { personal_values: 7 } }, { versions: {} }],
      [{ outbox: { byTopic: { 'personal.changed': 2 } } }, { outbox: { byTopic: {} } }],
      [
        { outbox: { setAside: 2, byTopic: { 'personal.changed': 2 } } },
        { outbox: { setAside: 0, byTopic: {} } },
      ],
      [
        { outbox: { setAside: 5, byTopic: { 'mail.send': 5 } } },
        { outbox: { setAside: 5, byTopic: { 'mail.send': 5 } } },
      ],
      // The events an undo sends after all, a total without topics, are left out whole.
      [
        { outbox: { setAside: 5, byTopic: { 'mail.send': 5 }, reopened: 3 } },
        { outbox: { setAside: 5, byTopic: { 'mail.send': 5 } } },
      ],
      [
        { outbox: { setAside: 2, byTopic: { 'personal.swept': 2 }, reopened: 1 } },
        { outbox: { setAside: 0, byTopic: {} } },
      ],
    ];
    await seed(details.map(([detail]) => ({ action, kind: 'tenant_restore_run', detail })));
    expect((await walk({ action })).map((i) => i.detail)).toEqual(details.map(([, want]) => want));
  });
});

describe('GET /api/audit/export', () => {
  it('quiet export: both formats, over several pages, hold the rows of the list and no other', async () => {
    const user = newId();
    const rows = Array.from({ length: AUDIT_EXPORT_PAGE + 20 }, () => [
      { ...CHANGED, user },
      { action: 'record.update', user },
    ]).flat();
    const ids = await seed([...rows, { ...CONFIRMED, user }]);
    const kept = ids.filter((_, i) => rows[i]?.action === 'record.update');
    const hidden = ids.filter((id) => !kept.includes(id));
    for (const format of ['jsonl', 'csv'] as const) {
      const file = await exported(format);
      await expectQuiet(file, { hidden, kept });
      expect(file.map((i) => i.action)).not.toContain('personal.changed');
      expect(idsOf(file).filter((id) => kept.includes(id))).toEqual(kept);
    }
  }, 60_000);

  it('quiet export: with each filter, and for staff in a support session', async () => {
    const user = newId();
    const hidden = await seed([CHANGED, CONFIRMED, AUTO].map((r) => ({ ...r, user })));
    const kept = await seed([{ action: 'record.update', user }]);
    expect(await staffIds()).toEqual(expect.arrayContaining(hidden));
    for (const who of [w.owner, w.support]) {
      expect(idsOf(await exported('jsonl', { actorUserId: user }, who))).toEqual(kept);
      expect(await exported('jsonl', { action: 'personal.changed' }, who)).toEqual([]);
      const byKind = await exported('csv', { objectKind: 'personal' }, who);
      await expectQuiet(byKind, { hidden: hidden.slice(0, 1), kept });
      const byAction = await exported('csv', { action: 'ai.action_confirm' }, who);
      await expectQuiet(byAction, { hidden: hidden.slice(1, 2), kept: [] });
    }
  });

  it("quiet export: a restore's row is cut as in the list", async () => {
    const detail = restored(true);
    const [id] = await seed([
      { action: 'tenant.restore.applied', kind: 'tenant_restore_run', detail },
    ]);
    for (const format of ['jsonl', 'csv'] as const) {
      const row = (await exported(format, { action: 'tenant.restore.applied' })).find(
        (i) => i.id === id,
      );
      if (!row) throw new Error(`the ${format} file has no row of the restore`);
      expect(row.detail, format).toEqual(restoredAsSeen(detail));
      const { outbox } = row.detail as ReturnType<typeof restored>;
      expect(outbox.setAside, format).toBe(sumOf(outbox.byTopic));
    }
  });
});
