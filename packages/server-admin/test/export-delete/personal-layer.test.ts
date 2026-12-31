// The archive of a workspace goes to the customer, whose admin does not get the rows about what a
// colleague made of the app for themselves (autobuild/SPEC.md Q47.14; TUP5S09): the archive holds
// neither the table that says who has a personal layer, nor the audit rows the log hides
// (`hiddenFromTenant`), nor the events `personal.*`, in the plain and in the dated log tables, nor
// the rows of the change feed for that one user. What the log shows of the part (an admin's reset, a
// row without a procedure, the setting) stays. A restore's row and its event are in the archive as
// the log shows the row: without what they count of the members' own things.
// The own fields and what people wrote in them are in it, all of them, with the id of whose they are
// (Q47.208, TUP2S02; the owner's default, docs/OPEN_QUESTIONS.md C47-4): the cases `full export`.
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { newId } from '@erp/db/id';
import { seedTenant } from '@erp/server/testing';
import { afterAll, beforeAll, describe, expect, it, vi } from 'vitest';
import { asMigrator } from '../../../server/test/settings-module/fixtures.ts';
import { createOperation } from '../../src/lifecycle/operations.ts';
import { APPLIED_ACTION, RUN_OBJECT } from '../../src/restore/swap.ts';
import { exportFile, lines, tableLines, untar } from './archive.ts';

let ws: Awaited<ReturnType<typeof seedTenant>>;
/** A member with a layer of their own; nothing of the archive may name them for it. */
const member = newId();
/** The addresses of two members of the workspace, each with own fields (`full export`). */
const OWNER = `owner-${newId()}@example.test`;
const COLLEAGUE = `colleague-${newId()}@example.test`;

beforeAll(async () => {
  vi.stubEnv('FILES_S3_BUCKET', '');
  vi.stubEnv('FILES_DIR', mkdtempSync(join(tmpdir(), 'erp-personal-export-')));
  vi.stubEnv('OPS_S3_BUCKET', '');
  vi.stubEnv('OPS_DIR', mkdtempSync(join(tmpdir(), 'erp-personal-ops-')));
  const subdomain = `xp${newId().replaceAll('-', '').slice(-12)}`;
  ws = await seedTenant({
    subdomain,
    plan: 'standard',
    users: [OWNER, COLLEAGUE],
  });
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

describe('own fields and own values', () => {
  const SENTINEL = `sentinel-${newId()}`;
  const [typeId, recordId] = [newId(), newId()];
  /** Somebody who left the workspace: their rows are there, a member row is not. */
  const left = newId();
  const removedAt = '2026-12-01T10:00:00+00:00';
  const lostSince = '2026-12-02T10:00:00+00:00';
  const createdAt = '2026-11-01T10:00:00+00:00';
  let fields: Record<string, unknown>[];
  let values: Record<string, unknown>[];
  let archive: Map<string, Buffer>;
  let text: string;
  const hidden: { audit: string[]; outbox: string[]; feed: string[] } = {
    audit: [],
    outbox: [],
    feed: [],
  };
  const shown = { setting: newId(), otherSubject: newId(), record: newId() };

  const feedRow = (id: string, over: Record<string, unknown>) =>
    asMigrator(
      ws.tenantId,
      `insert into tenant.change_log (tenant_id, id, kind, type_id, record_id, subject, user_id)
       values ($1::uuid, $2::uuid, $3, $4::uuid, $5::uuid, $6, $7::uuid)`,
      [
        ws.tenantId,
        id,
        over.kind ?? 'subject',
        over.type_id ?? null,
        over.record_id ?? null,
        over.subject ?? null,
        over.user_id ?? null,
      ],
    );
  /** Times as one text, whatever form the line has. */
  const byTime = (row: Record<string, unknown>) =>
    Object.fromEntries(
      Object.entries(row).map(([key, value]) => [
        key,
        /(_at|_since)$/.test(key) && value !== null ? new Date(String(value)).toISOString() : value,
      ]),
    );
  const sorted = (rows: Record<string, unknown>[], key: string) =>
    rows.map(byTime).sort((x, y) => String(x[key]).localeCompare(String(y[key])));

  beforeAll(async () => {
    const people = [ws.users[OWNER] as string, ws.users[COLLEAGUE] as string, left];
    fields = people.map((user, i) => ({
      tenant_id: ws.tenantId,
      id: newId(),
      user_id: user,
      type_id: typeId,
      label: `${SENTINEL} label ${i}`,
      field_type: 'choice',
      options: [{ id: newId(), label: `${SENTINEL} option ${i}` }],
      position: i,
      removed_at: i === 1 ? removedAt : null,
      command_id: newId(),
      created_at: createdAt,
    }));
    values = people.map((user, i) => ({
      tenant_id: ws.tenantId,
      type_id: typeId,
      record_id: recordId,
      user_id: user,
      data: { [String(fields[i]?.id)]: `${SENTINEL} value ${i}` },
      lost_since: i === 1 ? lostSince : null,
      updated_at: createdAt,
    }));
    for (const [table, rows] of [
      ['personal_fields', fields],
      ['personal_values', values],
    ] as const) {
      await asMigrator(
        ws.tenantId,
        `insert into tenant.${table}
         select * from jsonb_populate_recordset(null::tenant.${table}, $1::jsonb)`,
        [JSON.stringify(rows)],
      );
    }
    await asMigrator(
      ws.tenantId,
      `insert into tenant.personal_users (tenant_id, user_id, has_fields)
       values ($1::uuid, $2::uuid, true) on conflict do nothing`,
      [ws.tenantId, ws.users[OWNER]],
    );
    for (const tables of [
      { audit: 'audit_log', outbox: 'outbox' },
      { audit: 'audit_log_v2', outbox: 'outbox_v2' },
    ]) {
      // What a member's own change leaves behind, and the assistant's row about one.
      const rows = [
        row('personal.changed', 'personal', {}),
        row('ai.action_confirm', 'ai_proposal', { procedure: 'personal.values.set' }),
      ];
      const event = {
        id: newId(),
        topic: 'personal.changed',
        payload: { userId: ws.users[OWNER] },
      };
      await write(tables, rows, [event]);
      hidden.audit.push(...rows.map((r) => r.id));
      hidden.outbox.push(event.id);
    }
    for (const user of people) {
      const id = newId();
      await feedRow(id, { subject: 'personal', user_id: user });
      hidden.feed.push(id);
    }
    await feedRow(shown.setting, { subject: 'personal' });
    await feedRow(shown.otherSubject, { subject: 'notifications', user_id: ws.users[OWNER] });
    await feedRow(shown.record, { kind: 'updated', type_id: typeId, record_id: recordId });

    const operation = await createOperation(ws.tenantId, 'export', { notBefore: new Date() });
    archive = untar(await exportFile(operation.id));
    text = [...archive].map(([name, e]) => `${name}\n${e.toString('latin1')}`).join('\n');
  }, 120_000);

  it('full export 1: every own field is in it with every column, a removed one too', () => {
    expect(sorted(tableLines(archive, 'personal_fields'), 'id')).toEqual(sorted(fields, 'id'));
    for (const i of [0, 1, 2]) expect(text).toContain(`${SENTINEL} label ${i}`);
  });

  it('full export 2: every own value is in it with every column, one out of reach too', () => {
    expect(sorted(tableLines(archive, 'personal_values'), 'user_id')).toEqual(
      sorted(values, 'user_id'),
    );
    for (const i of [0, 1, 2]) expect(text).toContain(`${SENTINEL} value ${i}`);
  });

  it('full export 3: whose field it is, the member rows of the archive tell by user_id', () => {
    const members = new Map(
      lines(archive.get('auth/members.jsonl')).map((m) => [m.user_id, m] as const),
    );
    const owners = (table: string) =>
      Object.fromEntries(
        tableLines(archive, table)
          .filter((r) => members.has(r.user_id))
          .map((r) => [r.label ?? Object.values(r.data as object)[0], members.get(r.user_id)]),
      );
    expect(owners('personal_fields')).toEqual({
      [`${SENTINEL} label 0`]: expect.objectContaining({ user_email: OWNER }),
      [`${SENTINEL} label 1`]: expect.objectContaining({ user_email: COLLEAGUE }),
    });
    expect(owners('personal_values')).toEqual({
      [`${SENTINEL} value 0`]: expect.objectContaining({ user_email: OWNER }),
      [`${SENTINEL} value 1`]: expect.objectContaining({ user_email: COLLEAGUE }),
    });
    for (const m of members.values()) expect(m).toHaveProperty('user_name');
  });

  it('full export 4: of somebody who left it holds the id alone', () => {
    expect(tableLines(archive, 'personal_fields').map((r) => r.user_id)).toContain(left);
    const naming = [...archive].filter(([, e]) => e.includes(left)).map(([name]) => name);
    expect(naming.sort()).toEqual([
      'tenant/personal_fields/00001.jsonl',
      'tenant/personal_values/00001.jsonl',
    ]);
  });

  it('full export 5: who has a layer is still in no entry, and the manifest names that table alone', () => {
    const manifest = JSON.parse((archive.get('manifest.json') as Buffer).toString('utf8'));
    const personal = (manifest.leftOut as { table: string }[]).filter((x) =>
      x.table.startsWith('tenant.personal_'),
    );
    expect(personal).toEqual([{ table: 'tenant.personal_users', column: null }]);
    expect(manifest.counts).toMatchObject({
      'tenant.personal_fields': 3,
      'tenant.personal_values': 3,
    });
    expect(manifest.counts).not.toHaveProperty(['tenant.personal_users']);
    expect([...archive.keys()].filter((name) => name.includes('personal_users'))).toEqual([]);
    expect(text).not.toContain('has_fields');
  });

  it('full export 6: no audit row the log hides, no event personal.*, no feed row of a member', () => {
    for (const id of [...hidden.audit, ...hidden.outbox]) expect(text, id).not.toContain(id);
    for (const word of ['personal.changed', 'personal.values.set']) {
      expect(text, word).not.toContain(word);
    }
    const feed = tableLines(archive, 'change_log');
    expect(feed.filter((r) => r.subject === 'personal' && r.user_id !== null)).toEqual([]);
    for (const id of hidden.feed) expect(text, id).not.toContain(id);
  });

  it('full export 7: the feed row of a setting stays in, and every other row of the feed', () => {
    const feed = new Map(tableLines(archive, 'change_log').map((r) => [r.id, r] as const));
    expect(feed.get(shown.setting)).toMatchObject({ subject: 'personal', user_id: null });
    expect(feed.get(shown.otherSubject)).toMatchObject({
      subject: 'notifications',
      user_id: ws.users[OWNER],
    });
    expect(feed.get(shown.record)).toMatchObject({ subject: null, record_id: recordId });
  });
});
