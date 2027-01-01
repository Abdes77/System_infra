// The archive of a workspace goes to the customer, whose admin does not get the rows about what a
// colleague made of the app for themselves (autobuild/SPEC.md Q47.14; TUP5S09): the archive holds
// neither the table that says who has a personal layer, nor a page somebody made (TUP3S02), nor the
// audit rows the log hides (`hiddenFromTenant`), nor the events `personal.*`, in the plain and in
// the dated log tables. What the log shows of the part (an admin's reset, a row without a procedure, the setting) stays. A
// restore's row and its event are in the archive as the log shows the row: without what they count
// of the members' own things.
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { commitChange, getTenantDb, personalUser } from '@erp/db';
import { newId } from '@erp/db/id';
import { seedTenant } from '@erp/server/testing';
import { afterAll, beforeAll, expect, it, vi } from 'vitest';
import { writeLayout } from '../../../server/src/personal/layouts.ts';
import { removeOwnPage } from '../../../server/src/personal/pages.ts';
import { asMigrator } from '../../../server/test/settings-module/fixtures.ts';
import { createOperation } from '../../src/lifecycle/operations.ts';
import { APPLIED_ACTION, RUN_OBJECT } from '../../src/restore/swap.ts';
import { exportFile, tableLines, untar } from './archive.ts';

/** A workspace of its own. */
const workspace = () =>
  seedTenant({
    subdomain: `xp${newId().replaceAll('-', '').slice(-12)}`,
    plan: 'standard',
    users: [`owner-${newId()}@example.test`],
  });

let ws: Awaited<ReturnType<typeof workspace>>;
/** A member with a layer of their own; nothing of the archive may name them for it. */
const member = newId();

beforeAll(async () => {
  vi.stubEnv('FILES_S3_BUCKET', '');
  vi.stubEnv('FILES_DIR', mkdtempSync(join(tmpdir(), 'erp-personal-export-')));
  vi.stubEnv('OPS_S3_BUCKET', '');
  vi.stubEnv('OPS_DIR', mkdtempSync(join(tmpdir(), 'erp-personal-ops-')));
  ws = await workspace();
}, 180_000);
afterAll(() => {
  vi.unstubAllEnvs();
});

interface Logged {
  id: string;
  action: string;
  kind: string;
  detail: Record<string, unknown>;
}
const row = (action: string, kind: string, detail: Record<string, unknown>): Logged => ({
  id: newId(),
  action,
  kind,
  detail,
});

/** One row of each of `rows` in an audit table, one event of each of `events` in an outbox table. */
async function write(
  tables: { audit: string; outbox: string },
  rows: readonly Logged[],
  events: readonly { id: string; topic: string; payload: Record<string, unknown> }[],
): Promise<void> {
  for (const r of rows) {
    await asMigrator(
      ws.tenantId,
      `insert into tenant.${tables.audit} (tenant_id, id, action, object_kind, object_id, detail)
       values ($1::uuid, $2::uuid, $3, $4, 'x', $5::jsonb)`,
      [ws.tenantId, r.id, r.action, r.kind, JSON.stringify(r.detail)],
    );
  }
  for (const e of events) {
    await asMigrator(
      ws.tenantId,
      `insert into tenant.${tables.outbox} (tenant_id, id, topic, payload, processed_at)
       values ($1::uuid, $2::uuid, $3, $4::jsonb, now())`,
      [ws.tenantId, e.id, e.topic, JSON.stringify(e.payload)],
    );
  }
}

it('holds neither who has a personal layer nor a row or an event the log hides, and the rows it shows', async () => {
  await asMigrator(
    ws.tenantId,
    `insert into tenant.personal_users (tenant_id, user_id, has_layout, has_fields)
     values ($1::uuid, $2::uuid, true, true)`,
    [ws.tenantId, member],
  );
  const sets = [
    { audit: 'audit_log', outbox: 'outbox' },
    { audit: 'audit_log_v2', outbox: 'outbox_v2' },
  ];
  for (const tables of sets) {
    const hidden = [
      // The sweep and an erasure, and from TUP1 on a member's own change.
      row('personal.changed', 'personal', { did: 'mark' }),
      // As the assistant writes it (TAS1): another action, the procedure in the detail.
      row('ai.action_confirm', 'ai_proposal', { procedure: 'personal.fields.create' }),
    ];
    const shown = [
      row('personal.reset', 'personal', { procedure: 'personal.admin.reset' }),
      row('ai.action_confirm', 'ai_proposal', { procedure: 'records.update' }),
      row('note.kept', 'note', {}),
    ];
    const events = {
      hidden: [{ id: newId(), topic: 'personal.swept', payload: {} }],
      shown: [
        { id: newId(), topic: 'note.kept', payload: {} },
        {
          id: newId(),
          topic: 'settings.module.changed',
          payload: { module: 'personal', key: 'layout', version: 1 },
        },
      ],
    };
    await write(tables, [...hidden, ...shown], [...events.hidden, ...events.shown]);

    const operation = await createOperation(ws.tenantId, 'export', { notBefore: new Date() });
    const archive = untar(await exportFile(operation.id));
    const text = [...archive].map(([name, e]) => `${name}\n${e.toString('latin1')}`).join('\n');

    // Who has a layer: no entry of the table, no column of it, not the member.
    expect([...archive.keys()].filter((name) => name.includes('personal_users'))).toEqual([]);
    for (const word of ['has_layout', 'has_fields', 'gone_since', member]) {
      expect(text, word).not.toContain(word);
    }
    // The rows and events the log hides are in no entry, by id and by what they say.
    for (const { id } of [...hidden, ...events.hidden]) expect(text, id).not.toContain(id);
    for (const word of ['personal.changed', 'personal.swept', 'personal.fields.create']) {
      expect(text, word).not.toContain(word);
    }
    // The control: the table is in the archive with every row the log shows.
    const held = (table: string) => tableLines(archive, table).map((r) => r.id);
    for (const { id } of shown) expect(held(tables.audit), tables.audit).toContain(id);
    for (const { id } of events.shown) expect(held(tables.outbox), tables.outbox).toContain(id);
  }
}, 120_000);

it("export feed 1: nothing of a member's own change is in the archive, and the feed's row of a setting is", async () => {
  const db = getTenantDb(ws.tenantId);
  const [mine, page] = [newId(), newId()];
  const change = (action: string, feed: { subject: string; userId?: string }, by: string | null) =>
    commitChange(db, {
      actor: { userId: null, staffId: null, requestId: 'export-feed' },
      action,
      object: { kind: 'personal', id: by ?? 'setting' },
      authorize: async () => {},
      validate: async () => {},
      apply: async (tx) => {
        if (by === null) return;
        const who = personalUser(ws.tenantId, by);
        await writeLayout(tx, who, page, { root: { order: [page], hidden: [] } });
      },
      audit: () => ({}),
      events: () => {
        if (by === null) return [{ topic: 'settings.module.changed', payload: {}, feed }];
        return [{ topic: 'personal.changed', payload: { userId: by }, feed }];
      },
    });
  await change('personal.changed', { subject: 'personal', userId: mine }, mine);
  await change('settings.module.set', { subject: 'personal' }, null);
  // The feed holds both: what is not in the archive was left out of it.
  const feed = await asMigrator<{ id: string; user: string | null }>(
    ws.tenantId,
    `select id::text, user_id::text as "user" from tenant.change_log
      where tenant_id = $1::uuid and subject = 'personal'`,
    [ws.tenantId],
  );
  const [ours, setting] = [feed.filter((r) => r.user === mine), feed.filter((r) => !r.user)];
  expect([ours.length, setting.length]).toEqual([1, 1]);

  const operation = await createOperation(ws.tenantId, 'export', { notBefore: new Date() });
  const archive = untar(await exportFile(operation.id));
  const text = [...archive].map(([name, e]) => `${name}\n${e.toString('latin1')}`).join('\n');
  const words = { mine, page, row: String(ours[0]?.id), action: 'personal.changed' };
  const told = Object.entries(words).filter(([, word]) => text.includes(word));
  expect(told.map(([name]) => name)).toEqual([]);
  expect([...archive.keys()].filter((name) => name.includes('personal_layouts'))).toEqual([]);
  const kept = tableLines(archive, 'change_log').filter((r) => r.subject === 'personal');
  expect(kept.map((r) => [r.id, r.user_id ?? null])).toEqual([[setting[0]?.id, null]]);
}, 120_000);

it("holds a restore's row and its event cut as the log shows the row, and any other row whole", async () => {
  // What the swap writes, and what the workspace's log answers for it: the pairs of
  // `packages/server/test/personal/audit-quiet.test.ts` ("a restore's row …"), the same cut.
  const whole = {
    runId: newId(),
    tables: { notes: 4, personal_users: 3, personal_values: 9 },
    versions: { notes: 2, personal_values: 7 },
    outbox: {
      setAside: 9,
      byTopic: { 'mail.send': 5, 'personal.changed': 3, 'personal.swept': 1 },
      reopened: 2,
    },
  };
  const pairs: [Record<string, unknown>, Record<string, unknown>][] = [
    [
      whole,
      {
        runId: whole.runId,
        tables: { notes: 4 },
        versions: { notes: 2 },
        outbox: { setAside: 5, byTopic: { 'mail.send': 5 } },
      },
    ],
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
    [
      { outbox: { setAside: 5, byTopic: { 'mail.send': 5 }, reopened: 3 } },
      { outbox: { setAside: 5, byTopic: { 'mail.send': 5 } } },
    ],
    [
      { outbox: { setAside: 2, byTopic: { 'personal.swept': 2 }, reopened: 1 } },
      { outbox: { setAside: 0, byTopic: {} } },
    ],
  ];
  // No row of the workspace is a restore's by its detail alone: these stay as they are.
  const others = [
    row('note.kept', 'note', { tables: { notes: 2 }, outbox: { reopened: 3, setAside: 1 } }),
  ];
  const sets = [
    { audit: 'audit_log', outbox: 'outbox' },
    { audit: 'audit_log_v2', outbox: 'outbox_v2' },
  ];
  for (const tables of sets) {
    const rows = pairs.map(([detail]) => row(APPLIED_ACTION, RUN_OBJECT, detail));
    const events = pairs.map(([payload]) => ({ id: newId(), topic: APPLIED_ACTION, payload }));
    const otherEvents = others.map((o) => ({ id: newId(), topic: 'note.kept', payload: o.detail }));
    await write(tables, [...rows, ...others], [...events, ...otherEvents]);
    // A restore staff ran: their id is replaced and the row is cut, both.
    const staff = newId();
    const byStaff = newId();
    await asMigrator(
      ws.tenantId,
      `insert into tenant.${tables.audit}
         (tenant_id, id, action, object_kind, object_id, detail, actor_staff_id)
       values ($1::uuid, $2::uuid, $3, $4, 'x', $5::jsonb, $6::uuid)`,
      [
        ws.tenantId,
        byStaff,
        APPLIED_ACTION,
        RUN_OBJECT,
        JSON.stringify({ by: staff, tables: { notes: 1, personal_users: 2 } }),
        staff,
      ],
    );

    const operation = await createOperation(ws.tenantId, 'export', { notBefore: new Date() });
    const archive = untar(await exportFile(operation.id));
    const audit = new Map(tableLines(archive, tables.audit).map((r) => [r.id, r.detail]));
    const outbox = new Map(tableLines(archive, tables.outbox).map((r) => [r.id, r.payload]));
    pairs.forEach(([, want], i) => {
      expect(audit.get(rows[i]?.id), `${tables.audit} ${i}`).toEqual(want);
      expect(outbox.get(events[i]?.id), `${tables.outbox} ${i}`).toEqual(want);
    });
    expect(audit.get(byStaff)).toEqual({ by: 'staff', tables: { notes: 1 } });
    others.forEach((o, i) => {
      expect(audit.get(o.id)).toEqual(o.detail);
      expect(outbox.get(otherEvents[i]?.id)).toEqual(o.detail);
    });
    // And the manifest says that these values are not all as stored.
    const manifest = JSON.parse((archive.get('manifest.json') as Buffer).toString('utf8'));
    for (const table of [tables.audit, tables.outbox]) {
      const column = table.startsWith('audit') ? 'detail' : 'payload';
      expect(manifest.replaced).toContainEqual({ table: `tenant.${table}`, column });
    }
  }
}, 120_000);

it('holds no page a member made for themselves, and says the same of it for every workspace', async () => {
  const exported = async () => {
    const operation = await createOperation(ws.tenantId, 'export', { notBefore: new Date() });
    const archive = untar(await exportFile(operation.id));
    const { leftOut, counts } = JSON.parse(
      (archive.get('manifest.json') as Buffer).toString('utf8'),
    ) as { leftOut: { table: string; column: string | null }[]; counts: Record<string, number> };
    return { archive, leftOut, counts };
  };
  const without = await exported();
  const [pageId, commandId, owner] = [newId(), newId(), newId()];
  const sentinel = `own-${newId()}`;
  await asMigrator(
    ws.tenantId,
    `insert into tenant.personal_pages (tenant_id, id, user_id, title, screen, position, command_id)
     values ($1::uuid, $2::uuid, $3::uuid, $4, $5::jsonb, 0, $6::uuid)`,
    [
      ws.tenantId,
      pageId,
      owner,
      `${sentinel} title`,
      JSON.stringify({ text: `${sentinel} text` }),
      commandId,
    ],
  );
  const { archive, leftOut, counts } = await exported();

  // Named as left out, whole, once; and exactly so before there was a page.
  expect(leftOut.filter(({ table }) => table === 'tenant.personal_pages')).toEqual([
    { table: 'tenant.personal_pages', column: null },
  ]);
  expect(leftOut).toEqual(without.leftOut);
  expect(Object.keys(counts)).toEqual(Object.keys(without.counts));
  expect([...archive.keys()].filter((name) => name.includes('personal_pages'))).toEqual([]);
  const text = [...archive].map(([name, e]) => `${name}\n${e.toString('latin1')}`).join('\n');
  for (const word of [sentinel, pageId, commandId, owner]) expect(text, word).not.toContain(word);
}, 120_000);

it("holds nothing of a member's own change: not its audit row, its event or its row of the change feed", async () => {
  // Its own workspace: the setting's row of the feed of `export feed 1` is not in it.
  const { tenantId } = await workspace();
  const [pageId, owner, setting] = [newId(), newId(), newId()];
  await asMigrator(
    tenantId,
    `insert into tenant.personal_pages (tenant_id, id, user_id, title, screen, position, command_id)
     values ($1::uuid, $2::uuid, $3::uuid, 'own', '{}', 0, $4::uuid)`,
    [tenantId, pageId, owner, newId()],
  );
  await removeOwnPage(
    getTenantDb(tenantId),
    { userId: owner, staffId: null, requestId: 'export-tests' },
    personalUser(tenantId, owner),
    pageId,
  );
  // The control: the workspace's own setting of the part tells every member, and names nobody.
  await asMigrator(
    tenantId,
    `insert into tenant.change_log (tenant_id, id, subject, kind)
     values ($1::uuid, $2::uuid, 'personal', 'subject')`,
    [tenantId, setting],
  );
  const operation = await createOperation(tenantId, 'export', { notBefore: new Date() });
  const archive = untar(await exportFile(operation.id));
  const own = tableLines(archive, 'change_log').filter((r) => r.subject === 'personal');
  expect(own.map((r) => [r.id, r.user_id])).toEqual([[setting, null]]);
  const text = [...archive].map(([name, e]) => `${name}\n${e.toString('latin1')}`).join('\n');
  for (const word of [owner, pageId]) expect(text, word).not.toContain(word);
}, 120_000);
