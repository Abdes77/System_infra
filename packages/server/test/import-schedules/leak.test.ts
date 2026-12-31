// F9-06 (T09FS09, docs/design/part-09.md sections 2.43 and 5): what a scheduled import leaves behind.
// A planted secret (the connection's token) and a planted cell go through `create`, `preview`,
// `runNow`, a firing that succeeds, one whose outside system answers an error page that echoes both,
// one that fails with an error nobody expected, and `list`. The secret is in no sink at all. The cell
// is where the person sees it (the preview they asked for), in the chunks of the import until it
// ends, and in the record with what the store keeps of every record; never in an audit row, an event
// or a run of the schedule, the import or the connection, in a log line, a report or `last_code`.
//
// Every table of the tenant is read, so a table added later is searched too. A canary shows for each
// sink that it is read.
import { format } from 'node:util';
import { OUTBOX_SOURCE } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { resetReportThrottle } from '@erp/jobs/testing';
import { createRoleCache } from '@erp/permissions/server';
import { afterAll, beforeAll, beforeEach, expect, it, vi } from 'vitest';
import { egress, setEgressForTests } from '../../src/adapters/egress.ts';
import { RECORDS_IMPORT_JOB } from '../../src/jobs/records-import.ts';
import { testApp } from '../../src/testing.ts';
import { formsOf, foundIn } from '../connectors/needles.ts';
import { HOST } from '../datasources/support.ts';
import { onRows } from '../datasources/workspace.ts';
import { F, type FireWorld, fireWorld, THING, tag } from './fire-support.ts';

vi.setConfig({ testTimeout: 120_000 });

const word = tag();
const SECRET = `planted-token-${word}/+=&?`;
const CELL = `planted-cell-${word}`;
const CANARY = `planted-canary-${word}`;
const SECRET_NEEDLES = [
  ...formsOf('secret', SECRET),
  { label: 'secret (core)', value: `planted-token-${word}` },
];
const CELL_NEEDLES = formsOf('cell', CELL);

interface Sink {
  where: string;
  text: string;
}
/** What was logged, printed, reported or answered, as it came. */
const sinks: Sink[] = [];
const of = (where: string) => sinks.filter((s) => s.where === where);
const found = (list: readonly Sink[], needles: Parameters<typeof foundIn>[1]) =>
  list.flatMap((s) => foundIn(s.text, needles).map((label) => `${s.where}: ${label}`));

let x: FireWorld;
beforeAll(async () => {
  x = await fireWorld();
  for (const method of ['log', 'info', 'warn', 'error', 'debug', 'trace'] as const) {
    vi.spyOn(console, method).mockImplementation((...args: unknown[]) => {
      sinks.push({ where: 'log', text: format(...args) });
    });
  }
  for (const stream of [process.stdout, process.stderr]) {
    const write = stream.write.bind(stream) as (...args: unknown[]) => boolean;
    vi.spyOn(stream, 'write').mockImplementation(((chunk: unknown, ...rest: unknown[]) => {
      const line = typeof chunk === 'string' ? chunk : Buffer.from(chunk as Uint8Array).toString();
      sinks.push({ where: 'stream', text: line });
      return line.includes(CANARY) ? true : write(chunk, ...rest);
    }) as never);
  }
  vi.stubEnv('SENTRY_DSN', 'https://key@sentry.example.test/1');
  vi.stubGlobal('fetch', async (_url: string, init: { body: string }) => {
    sinks.push({ where: 'report', text: init.body });
    return new Response();
  });
  resetReportThrottle();
}, 180_000);
beforeEach(() => x.reset());
afterAll(async () => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
  await x?.close();
}, 60_000);

/** Calls a procedure as anna; its body and headers are a sink of the procedure's name. */
async function call(procedure: string, input?: unknown): Promise<{ status: number; data: never }> {
  const { host } = x.w.ws;
  const res = await testApp({ roles: createRoleCache({ ttlMs: 0 }) }).fetch(
    new Request(`https://${host}/api/rpc/${procedure.replace('.', '/')}`, {
      method: 'POST',
      headers: {
        origin: `https://${host}`,
        cookie: x.anna.session.cookie,
        'content-type': 'application/json',
      },
      body: JSON.stringify(input === undefined ? {} : { json: input }),
    }),
  );
  const text = await res.text();
  const headers = [...res.headers].map(([n, v]) => `${n}: ${v}`).join('\n');
  sinks.push({ where: procedure, text: `${headers}\n${text}` });
  return { status: res.status, data: (JSON.parse(text) as { json: never }).json };
}

/** Every row of every table of the tenant, and what the queue's own tables hold of it. */
async function tables(): Promise<{ table: string; rows: string[] }[]> {
  const names = await onRows(
    x.tenantId,
    `select c.relname::text as name from pg_class c join pg_namespace n on n.oid = c.relnamespace
      where n.nspname = 'tenant' and c.relkind in ('r', 'p') and not c.relispartition
        and $1::uuid is not null order by 1`,
  );
  const out: { table: string; rows: string[] }[] = [];
  for (const { name } of names) {
    const rows = await onRows(
      x.tenantId,
      `select to_jsonb(t)::text as t from tenant."${String(name)}" t where t.tenant_id = $1::uuid`,
    );
    out.push({ table: String(name), rows: rows.map((r) => String(r.t)) });
  }
  const queued = await withConn('dispatch', 'tenant', (c) =>
    c.query<{ t: string }>(
      'select to_jsonb(f)::text as t from jobs.failures f where f.tenant_id = $1::uuid',
      [x.tenantId],
    ),
  );
  return [...out, { table: 'jobs.failures', rows: queued.map((r) => String(r.t)) }];
}
/** The tables in which the cell stands. */
const holdCell = (all: { table: string; rows: string[] }[]): string[] =>
  all.flatMap(({ table, rows }) =>
    foundIn(rows.join('\n'), CELL_NEEDLES).length > 0 ? [table] : [],
  );
async function expectNoSecret(): Promise<{ table: string; rows: string[] }[]> {
  const all = await tables();
  const text = all.map(({ table, rows }) => ({ where: table, text: rows.join('\n') }));
  expect(found([...text, ...sinks], SECRET_NEEDLES)).toEqual([]);
  return all;
}

it('F9-06 a planted secret and a planted cell through create, preview, runNow, firings and list', async () => {
  // The outside system echoes the secret beside the cell; what is an error page comes later.
  let status = 200;
  x.out.answer((req) => {
    const sent = String(req.headers.authorization);
    const body = {
      items: [
        { code: `${CELL}-a`, note: `${CELL} ${sent}` },
        // A row the import refuses: no value to match by.
        { code: null, note: `${CELL} ${sent}` },
      ],
      sent,
    };
    return {
      status,
      headers: { 'content-type': 'application/json', 'x-echo': encodeURIComponent(sent) },
      body:
        status === 200 ? JSON.stringify(body) : `<h1>${CELL}</h1> ${sent} ${body.items[0]?.note}`,
    };
  });
  const connectionId = await x.w.connect({ key: `c_${tag()}`, secrets: { token: SECRET } });
  const asked = {
    connectionId,
    operation: 'request',
    input: { method: 'GET', path: `/items-${CANARY}` },
    rows: { format: 'json', pointer: '/items' },
    mapping: [
      { from: '/code', fieldId: F.code },
      { from: '/note', fieldId: F.note },
    ],
    typeId: THING,
    matchFieldId: F.code,
  };
  const id = newId();
  const schedule = { every: 'day', hour: 2, minute: 30, timeZone: 'UTC' };
  expect(
    (await call('importSchedules.create', { ...asked, id, name: 'Nightly', schedule })).status,
  ).toBe(200);
  const shown = await call('importSchedules.preview', asked);
  expect((shown.data as { rows: string[][] }).rows).toEqual([
    [`${CELL}-a`, `${CELL} Bearer [secret]`],
    ['', `${CELL} Bearer [secret]`],
  ]);
  expect(holdCell(await expectNoSecret()), 'a preview stores nothing').toEqual([]);

  // A firing: until the import ends the cell is in its chunks, and nowhere else.
  expect((await call('importSchedules.runNow', { id })).status).toBe(200);
  const { outboxId } = await x.row(id);
  expect(outboxId).not.toBeNull();
  const [manual] = (
    await onRows(
      x.tenantId,
      `select o.id::text as id from ${OUTBOX_SOURCE} o where o.tenant_id = $1::uuid
          and o.payload->>'scheduleId' = $2 and o.payload->>'manual' = 'true'`,
      [id],
    )
  ).map((r) => String(r.id));
  expect(await x.run(String(manual))).toBe('done');
  expect(await x.imports(id)).toMatchObject([{ status: 'queued', chunks: 1 }]);
  expect(holdCell(await expectNoSecret())).toEqual(['import_chunks']);

  expect(await x.work(RECORDS_IMPORT_JOB)).toEqual(['done']);
  expect(await x.imports(id)).toMatchObject([
    { status: 'done', created: 1, failed: 1, chunks: 0, errors: [{ message: 'match_missing' }] },
  ]);
  const things = await x.things(CELL);
  expect(things.map((t) => t.data[F.note])).toEqual([`${CELL} Bearer [secret]`]);

  // What the store keeps of a record: its row, its versions and indexes, its own audit row and events.
  const isOfRecord = (row: string) => row.includes(String(things[0]?.id));
  const afterwards = async () => {
    const all = await expectNoSecret();
    for (const { table, rows } of all) {
      const strange = rows.filter((r) => foundIn(r, CELL_NEEDLES).length > 0 && !isOfRecord(r));
      expect(strange, `the cell in ${table}, in a row that is not of the record`).toEqual([]);
    }
    const [records, chunks, imports] = ['audit_log', 'import_chunks', 'imports'].map(
      (name) => all.find((t) => t.table === name)?.rows ?? [],
    ) as [string[], string[], string[]];
    // Of the audit rows only the one of the record itself, never one of the import that wrote it.
    for (const row of records.filter((r) => foundIn(r, CELL_NEEDLES).length > 0)) {
      expect(JSON.parse(row).action).toMatch(/^record\./);
    }
    expect(chunks).toEqual([]);
    expect(imports.join()).toContain('match_missing');
    return all;
  };
  await afterwards();

  // Firings that fail: an error page that echoes both, to the last attempt; then an error nobody
  // expected, thrown with the secret in its text.
  status = 500;
  expect((await call('importSchedules.runNow', { id })).status).toBe(200);
  const ran = await x.work();
  expect(ran.at(-1)).toBe('done');
  expect(ran.slice(0, -1).every((o) => o === 'failed') && ran.length > 1).toBe(true);
  expect((await x.row(id)).lastCode).toBe('upstream_status');
  status = 404;
  await x.fire(id);
  expect((await x.row(id)).lastCode).toBe('upstream_status');
  const gate = egress();
  setEgressForTests({
    check: (url, policy) => gate.check(url, policy),
    request: async (req) => {
      const text = JSON.stringify(req.secrets);
      expect(text).toContain(`planted-token-${word}`);
      throw new Error(`${CELL} ${text}`);
    },
  });
  try {
    expect(await x.fire(id)).toBe('failed');
    expect(await x.fire(id, { last: true })).toBe('done');
  } finally {
    setEgressForTests(gate);
  }
  expect((await x.row(id)).lastCode).toBe('failed');
  sinks.push({ where: 'queue', text: JSON.stringify(x.failures) });
  const list = await call('importSchedules.list');
  const [item] = (list.data as { items: { lastCode: string; runs: unknown[] }[] }).items;
  expect(item).toMatchObject({ lastCode: 'failed', runs: [{ status: 'done', failed: 1 }] });

  console.error(CANARY);
  process.stdout.write(`${CANARY}\n`);
  const all = await afterwards();

  // Nothing but the preview the person asked for shows a cell.
  expect(
    found(
      sinks.filter((s) => s.where !== 'importSchedules.preview'),
      CELL_NEEDLES,
    ),
  ).toEqual([]);
  // Each sink holds what must be in it, so it was read; and the search finds what it looks for.
  const live: Record<string, string> = {
    log: CANARY,
    stream: CANARY,
    report: 'import_schedules.fire',
    queue: '"code"',
    'importSchedules.create': id,
    'importSchedules.preview': CELL,
    'importSchedules.runNow': 'x-request-id',
    'importSchedules.list': id,
  };
  for (const [where, mark] of Object.entries(live)) {
    expect(
      of(where).some((s) => s.text.includes(mark)),
      `${where} is read`,
    ).toBe(true);
  }
  const rowsOf = (name: string) => all.find((t) => t.table === name)?.rows.join('\n') ?? '';
  for (const [name, mark] of [
    ['audit_log', 'import_schedule.fire'],
    ['outbox', 'import_schedule.fire'],
    ['connector_calls', CANARY],
    ['import_schedules', CANARY],
    ['integration_connections', HOST],
  ] as const) {
    expect(rowsOf(name).includes(mark), `${name} is read`).toBe(true);
  }
  expect(x.out.requests.map((r) => r.headers.authorization)).toContain(`Bearer ${SECRET}`);
  for (const form of [
    SECRET,
    encodeURIComponent(SECRET),
    Buffer.from(`x${SECRET}`).toString('hex'),
  ]) {
    expect(found([{ where: 'x', text: `<${form}>` }], SECRET_NEEDLES).join()).toContain('secret');
  }
});
