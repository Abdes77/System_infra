// The three guards of migration 1510 (docs/design/part-15.md 3.2, track T15D) on tables of their
// own in one scratch database: a document table, a line table and a dated table, made by the
// migrator with `protect` and the triggers. The shared test databases never get these tables:
// other tests read their catalog. Every case has its own tenant and is rolled back, but for the
// ones that need two connections or the owner functions of a purge and a restore.
import postgres from 'postgres';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import type { JsonObject, SqlRunner } from '../../src/contract.ts';
import { newId } from '../../src/id.ts';
import { newTenantId } from '../../src/testing.ts';
import { DENIED } from '../contract/support.ts';
import {
  SCRATCH_TIMEOUT_MS,
  type ScratchDb,
  type ScratchRole,
  scratchDatabases,
} from '../dated/scratch.ts';
import {
  codeOf,
  documentWrite,
  lockPeriod,
  must,
  newEntity,
  OK,
  outcome,
  put,
  putOutcome,
  setTenant,
} from './support.ts';

const dbs = scratchDatabases('erp_docguard_');

const TABLES = `
  create table tenant.g_doc (
    tenant_id uuid not null,
    id uuid not null,
    owner_id uuid,
    version integer not null default 1,
    updated_at timestamptz not null default now(),
    updated_by uuid,
    deleted_at timestamptz,
    status text not null default 'draft',
    number text,
    posted_at timestamptz,
    entity_id uuid,
    issue_date date,
    note text,
    quantity numeric,
    kind text not null default 'invoice',
    net numeric(12,2) default 0,
    booked_on date default now(),
    tags text[] not null default '{}',
    seller text,
    paid bigint,
    paid_currency text,
    label text generated always as (coalesce(note, '') || '/' || coalesce(paid::text, '')) stored,
    extra jsonb not null default '{}',
    ratio double precision default 0.1,
    share double precision default 0.1,
    primary key (tenant_id, id)
  );
  select tenant_fn.protect('tenant.g_doc');
  create trigger g_doc_guard before insert or update or delete on tenant.g_doc
    for each row execute function tenant_fn.document_guard('sales', 'issue_date', 'entity_id',
      'status,number,posted_at,kind,net,booked_on,tags,seller,paid,paid_currency,label,share',
      'status,paid,paid_currency');
  alter table tenant.g_doc add column later text default 'was';

  create table tenant.g_bad_name (like tenant.g_doc including defaults, primary key (tenant_id, id));
  select tenant_fn.protect('tenant.g_bad_name');
  create trigger g_bad_name_guard before insert or update or delete on tenant.g_bad_name
    for each row execute function tenant_fn.document_guard('sales', 'issue_date', 'entity_id',
      'status,number,posted_at,kindd', 'status');
  create table tenant.g_bad_list (like tenant.g_doc including defaults, primary key (tenant_id, id));
  select tenant_fn.protect('tenant.g_bad_list');
  create trigger g_bad_list_guard before insert or update or delete on tenant.g_bad_list
    for each row execute function tenant_fn.document_guard('sales', 'issue_date', 'entity_id',
      'status,number,posted_at', 'status,paid');

  create table tenant.g_line (
    tenant_id uuid not null,
    id uuid not null,
    deleted_at timestamptz,
    doc_id uuid,
    description text,
    net numeric(12,2) default 0,
    category text not null default 'S',
    rate numeric(7,4),
    share double precision default 0.1,
    primary key (tenant_id, id)
  );
  select tenant_fn.protect('tenant.g_line');
  create trigger g_line_guard before insert or update or delete on tenant.g_line
    for each row execute function tenant_fn.document_line_guard('g_doc', 'doc_id',
      'net,category,rate,share');

  create table tenant.g_dated (
    tenant_id uuid not null,
    id uuid not null,
    entity_id uuid,
    paid_on date,
    note text,
    primary key (tenant_id, id)
  );
  select tenant_fn.protect('tenant.g_dated');
  create trigger g_dated_guard before insert or update on tenant.g_dated
    for each row execute function tenant_fn.period_guard('sales', 'paid_on', 'entity_id');`;

let db: ScratchDb;
const conns = {} as Record<ScratchRole, SqlRunner>;
const open: postgres.Sql[] = [];

/** One connection of its own to the scratch database, its json parameters sent as they are. */
function runner(role: ScratchRole): SqlRunner {
  const url = db.env[`${role.toUpperCase()}_TENANT_DATABASE_URL`] as string;
  const text = (v: unknown) => (typeof v === 'string' ? v : JSON.stringify(v));
  const sql = postgres(url, {
    max: 1,
    max_lifetime: null,
    onnotice: () => {},
    types: {
      json: { to: 114, from: [114, 3802], serialize: text, parse: JSON.parse },
      jsonb: { to: 3802, from: [], serialize: text, parse: JSON.parse },
    },
  });
  open.push(sql);
  return {
    async query<R extends Record<string, unknown>>(
      statement: string,
      params: readonly unknown[] = [],
    ) {
      const rows = await sql.unsafe(statement, params as never[]);
      return rows.map((row) => ({ ...row })) as unknown as R[];
    },
  };
}
// Runs before the scratch helper drops the database.
afterAll(async () => {
  for (const sql of open.splice(0)) await sql.end({ timeout: 5 });
});

beforeAll(async () => {
  db = await dbs.createMigrated();
  for (const role of ['client', 'admin', 'migrator'] as const) conns[role] = runner(role);
  await db.connect('migrator').unsafe(TABLES);
}, SCRATCH_TIMEOUT_MS);

/** One transaction of `c` with the tenant set; rolled back unless `commit`. */
async function tx(
  c: SqlRunner,
  tenant: string,
  fn: () => Promise<void>,
  { commit = false, isolation = 'read committed' } = {},
): Promise<void> {
  await c.query(`begin isolation level ${isolation}`);
  let done = false;
  try {
    await setTenant(c, tenant);
    await fn();
    done = commit;
  } finally {
    await c.query(done ? 'commit' : 'rollback');
  }
}

interface World {
  c: SqlRunner;
  tenant: string;
  entity: string;
}

/** A case: a new tenant with one legal entity, as `role`, rolled back at the end. */
async function world(role: ScratchRole, fn: (w: World) => Promise<void>): Promise<void> {
  const tenant = newTenantId();
  const c = conns[role];
  await tx(c, tenant, async () => fn({ c, tenant, entity: await newEntity(c, tenant) }));
}

const DAY = '2026-03-15';

const docRow = (w: World, over: JsonObject = {}): JsonObject => ({
  tenant_id: w.tenant,
  id: newId(),
  entity_id: w.entity,
  issue_date: DAY,
  note: 'as written',
  ...over,
});
const lineRow = (w: World, doc: string | null, over: JsonObject = {}): JsonObject => ({
  tenant_id: w.tenant,
  id: newId(),
  doc_id: doc,
  description: 'a line',
  ...over,
});
const datedRow = (w: World, over: JsonObject = {}): JsonObject => ({
  tenant_id: w.tenant,
  id: newId(),
  entity_id: w.entity,
  paid_on: DAY,
  ...over,
});

async function draft(w: World, over: JsonObject = {}): Promise<string> {
  const row = docRow(w, over);
  await put(w.c, 'g_doc', row);
  return String(row.id);
}
async function line(w: World, doc: string): Promise<string> {
  const row = lineRow(w, doc);
  await put(w.c, 'g_line', row);
  return String(row.id);
}

const POST = `status = 'posted', number = 'F-1', posted_at = now()`;
const setDoc = (w: World, id: string, set: string) =>
  outcome(w.c, `update tenant.g_doc set ${set} where id = $1::uuid`, [id]);
const setLine = (w: World, id: string, set: string, params: unknown[] = []) =>
  outcome(w.c, `update tenant.g_line set ${set} where id = $1::uuid`, [id, ...params]);

/** Posts a draft as the system does and switches the setting off again. */
async function post(w: World, id: string): Promise<void> {
  await documentWrite(w.c, true);
  await must(w.c, `update tenant.g_doc set ${POST}, paid = 5 where id = $1::uuid`, [id]);
  await documentWrite(w.c, false);
}
async function posted(w: World, over: JsonObject = {}): Promise<string> {
  const id = await draft(w, over);
  await post(w, id);
  return id;
}

for (const role of ['client', 'admin'] as const) {
  describe(`the guards as erp_${role}`, () => {
    it('document guard: a row is never deleted (DOCUMENT_DELETE), a draft neither', () =>
      world(role, async (w) => {
        const [a, b] = [await draft(w), await posted(w)];
        for (const on of [false, true]) {
          await documentWrite(w.c, on);
          for (const id of [a, b]) {
            expect(
              await outcome(w.c, 'delete from tenant.g_doc where id = $1::uuid', [id]),
              `setting ${on}`,
            ).toBe('DOCUMENT_DELETE');
          }
        }
      }));

    it('document guard: an insert is a draft, with the setting too (DOCUMENT_TRANSITION)', () =>
      world(role, async (w) => {
        for (const on of [false, true]) {
          await documentWrite(w.c, on);
          for (const status of ['posted', 'reversed', 'other', null]) {
            expect(await putOutcome(w.c, 'g_doc', docRow(w, { status })), `${status}`).toBe(
              'DOCUMENT_TRANSITION',
            );
          }
          expect(await putOutcome(w.c, 'g_doc', docRow(w, { status: 'draft' }))).toBe(OK);
        }
      }));

    it('document guard: an insert may name a system column only with its default', () =>
      world(role, async (w) => {
        const today = await w.c.query<{ d: string }>('select now()::date::text as d');
        const same = {
          kind: 'invoice',
          net: '0.00',
          booked_on: String(today[0]?.d),
          tags: [],
          seller: null,
        };
        expect(await putOutcome(w.c, 'g_doc', docRow(w))).toBe(OK);
        expect(await putOutcome(w.c, 'g_doc', docRow(w, same))).toBe(OK);
        const other: JsonObject = {
          number: 'F-9',
          posted_at: '2026-03-15T00:00:00Z',
          kind: 'credit_note',
          net: '1',
          booked_on: '2020-01-01',
          tags: ['x'],
          seller: 'Us',
          paid: 1,
          paid_currency: 'SEK',
        };
        for (const [column, value] of Object.entries(other)) {
          expect(await putOutcome(w.c, 'g_doc', docRow(w, { [column]: value })), column).toBe(
            'DOCUMENT_SYSTEM_COLUMN',
          );
        }
        // A default that is not null cannot be left out as null either.
        for (const column of ['net', 'booked_on', 'kind', 'tags']) {
          expect(await putOutcome(w.c, 'g_doc', docRow(w, { [column]: null })), column).toBe(
            'DOCUMENT_SYSTEM_COLUMN',
          );
        }
        await documentWrite(w.c, true);
        expect(await putOutcome(w.c, 'g_doc', docRow(w, other))).toBe(OK);
      }));

    it('document guard: the user columns of a draft are free', () =>
      world(role, async (w) => {
        const id = await draft(w);
        const set = `note = 'new', quantity = 2, issue_date = null, entity_id = null, extra = '{"a":1}',
          version = 2, updated_at = now(), deleted_at = now()`;
        expect(await setDoc(w, id, set)).toBe(OK);
        expect(await setDoc(w, id, 'deleted_at = null')).toBe(OK);
      }));

    it('document guard: a system column of a draft needs the setting', () =>
      world(role, async (w) => {
        const id = await draft(w);
        const sets = [
          `number = 'F-1'`,
          'posted_at = now()',
          `kind = 'credit_note'`,
          'net = 1',
          `seller = 'Us'`,
          'paid = 1',
        ];
        for (const set of sets)
          expect(await setDoc(w, id, set), set).toBe('DOCUMENT_SYSTEM_COLUMN');
        // The same value again is no change.
        expect(await setDoc(w, id, `net = 0, kind = 'invoice', note = 'x'`)).toBe(OK);
        await documentWrite(w.c, true);
        for (const set of sets) expect(await setDoc(w, id, set), set).toBe(OK);
      }));

    it('document guard: an upsert meets the rules of both its halves', () =>
      world(role, async (w) => {
        const upsert = (id: string, column: string, value: string) =>
          outcome(
            w.c,
            `insert into tenant.g_doc (tenant_id, id) values ($1::uuid, $2::uuid)
             on conflict (tenant_id, id) do update set ${column} = '${value}'`,
            [w.tenant, id],
          );
        const [a, b] = [await draft(w), await posted(w)];
        expect(await upsert(a, 'note', 'x')).toBe(OK);
        expect(await upsert(a, 'seller', 'x')).toBe('DOCUMENT_SYSTEM_COLUMN');
        expect(await upsert(a, 'status', 'posted')).toBe('DOCUMENT_SYSTEM_COLUMN');
        expect(await upsert(b, 'note', 'x')).toBe('DOCUMENT_POSTED');
      }));

    it('document guard: posting needs the setting (DOCUMENT_SYSTEM_COLUMN)', () =>
      world(role, async (w) => {
        const id = await draft(w);
        expect(await setDoc(w, id, POST)).toBe('DOCUMENT_SYSTEM_COLUMN');
        expect(await setDoc(w, id, `status = 'posted'`)).toBe('DOCUMENT_SYSTEM_COLUMN');
        // The number first and the status in a second statement, both without the setting.
        await documentWrite(w.c, true);
        expect(await setDoc(w, id, `number = 'F-1', posted_at = now()`)).toBe(OK);
        await documentWrite(w.c, false);
        expect(await setDoc(w, id, `status = 'posted'`)).toBe('DOCUMENT_SYSTEM_COLUMN');
        await documentWrite(w.c, true);
        expect(await setDoc(w, id, `status = 'posted'`)).toBe(OK);
      }));

    it('document guard: posting needs a number, a time, an entity, a date and no deletion', () =>
      world(role, async (w) => {
        const id = await draft(w);
        await documentWrite(w.c, true);
        const posting = {
          status: `'posted'`,
          number: `'F-1'`,
          posted_at: 'now()',
          entity_id: `'${w.entity}'`,
          issue_date: `'${DAY}'`,
          deleted_at: 'null',
        };
        const sql = (over: Record<string, string>) =>
          Object.entries({ ...posting, ...over })
            .map(([k, v]) => `${k} = ${v}`)
            .join(', ');
        for (const column of ['number', 'posted_at', 'entity_id', 'issue_date']) {
          expect(await setDoc(w, id, sql({ [column]: 'null' })), column).toBe(
            'DOCUMENT_TRANSITION',
          );
        }
        expect(await setDoc(w, id, sql({ deleted_at: 'now()' }))).toBe('DOCUMENT_TRANSITION');
        expect(await setDoc(w, id, sql({}))).toBe(OK);
      }));

    it('document guard: posting for an unknown legal entity is refused', () =>
      world(role, async (w) => {
        const id = await draft(w, { entity_id: newId() });
        await documentWrite(w.c, true);
        expect(await setDoc(w, id, POST)).toBe('DOCUMENT_TRANSITION');
      }));

    it('document guard: a draft goes to posted only (DOCUMENT_TRANSITION)', () =>
      world(role, async (w) => {
        const id = await draft(w);
        for (const on of [false, true]) {
          await documentWrite(w.c, on);
          for (const to of [`'reversed'`, `'other'`, 'null']) {
            expect(await setDoc(w, id, `status = ${to}`), to).toBe('DOCUMENT_TRANSITION');
          }
        }
      }));

    it('document guard: posting into a locked period is refused (PERIOD_LOCKED)', () =>
      world(role, async (w) => {
        const on = async (day: string) => {
          const id = await draft(w, { issue_date: day });
          return setDoc(w, id, POST);
        };
        await documentWrite(w.c, true);
        expect(await on('2026-01-31')).toBe(OK);
        await lockPeriod(w.c, w.tenant, w.entity, '2026-01-31');
        expect(await on('2026-01-01')).toBe('PERIOD_LOCKED');
        expect(await on('2026-01-31')).toBe('PERIOD_LOCKED');
        expect(await on('2026-02-01')).toBe(OK);
        await lockPeriod(w.c, w.tenant, w.entity, '2026-02-28', 'all');
        expect(await on('2026-02-28')).toBe('PERIOD_LOCKED');
        expect(await on('2026-03-01')).toBe(OK);
      }));

    it('document guard: a lock of another area or another entity leaves the period open', () =>
      world(role, async (w) => {
        const other = await newEntity(w.c, w.tenant);
        await lockPeriod(w.c, w.tenant, w.entity, '2026-12-31', 'purchase');
        await lockPeriod(w.c, w.tenant, other, '2026-12-31', 'all');
        const id = await draft(w);
        await documentWrite(w.c, true);
        expect(await setDoc(w, id, POST)).toBe(OK);
      }));

    it('document guard: a posted document is fixed, with the setting too (DOCUMENT_POSTED)', () =>
      world(role, async (w) => {
        const id = await posted(w, { quantity: '1.0' });
        const sets = [
          `note = 'x'`,
          'note = null',
          `number = 'F-2'`,
          `kind = 'credit_note'`,
          'net = 1',
          'posted_at = null',
          `issue_date = '2026-03-16'`,
          `entity_id = '${newId()}'`,
          'deleted_at = now()',
          `id = '${newId()}'`,
          `owner_id = '${newId()}'`,
          `extra = '{"a":1}'`,
          'quantity = 1.00',
          `paid = 7, note = 'x'`,
        ];
        for (const on of [false, true]) {
          await documentWrite(w.c, on);
          for (const set of sets) expect(await setDoc(w, id, set), set).toBe('DOCUMENT_POSTED');
        }
      }));

    it('document guard: no session setting hides a change of a floating-point column', () =>
      world(role, async (w) => {
        const [a, b] = [await draft(w), await posted(w)];
        const near = 0.1000000000001;
        // Fewer digits in the text of a float: 0.1 and the new value would read the same.
        await w.c.query('set local extra_float_digits = -10');
        expect(await setDoc(w, b, `ratio = ${near}`)).toBe('DOCUMENT_POSTED');
        expect(await setDoc(w, a, `share = ${near}`)).toBe('DOCUMENT_SYSTEM_COLUMN');
        expect(await putOutcome(w.c, 'g_doc', docRow(w, { share: near }))).toBe(
          'DOCUMENT_SYSTEM_COLUMN',
        );
        expect(await setDoc(w, a, `ratio = ${near}, share = 0.1`)).toBe(OK);
      }));

    it('document guard: an operational column of a posted document needs the setting', () =>
      world(role, async (w) => {
        const id = await posted(w);
        expect(await setDoc(w, id, 'paid = 6')).toBe('DOCUMENT_SYSTEM_COLUMN');
        expect(await setDoc(w, id, `paid_currency = 'SEK'`)).toBe('DOCUMENT_SYSTEM_COLUMN');
        expect(await setDoc(w, id, 'paid = 5')).toBe(OK);
        await documentWrite(w.c, true);
        // The generated column `label` follows `paid`, which is no change of a fixed column.
        expect(await setDoc(w, id, `paid = 6, paid_currency = 'SEK'`)).toBe(OK);
        const rows = await w.c.query<{ label: string }>(
          'select label from tenant.g_doc where id = $1::uuid',
          [id],
        );
        expect(rows[0]?.label).toBe('as written/6');
      }));

    it('document guard: the bookkeeping columns of a posted document stay free', () =>
      world(role, async (w) => {
        const id = await posted(w);
        const set = `version = 9, updated_at = now() + '1 day', updated_by = '${newId()}'`;
        expect(await setDoc(w, id, set)).toBe(OK);
      }));

    it('document guard: posted goes to reversed only, reversed nowhere', () =>
      world(role, async (w) => {
        const id = await posted(w);
        for (const to of ['draft', 'reversed']) {
          expect(await setDoc(w, id, `status = '${to}'`), to).toBe('DOCUMENT_SYSTEM_COLUMN');
        }
        await documentWrite(w.c, true);
        for (const to of [`'draft'`, `'other'`, 'null']) {
          expect(await setDoc(w, id, `status = ${to}`), to).toBe('DOCUMENT_TRANSITION');
        }
        expect(await setDoc(w, id, `status = 'reversed'`)).toBe(OK);
        for (const to of ['draft', 'posted']) {
          expect(await setDoc(w, id, `status = '${to}'`), to).toBe('DOCUMENT_TRANSITION');
        }
        expect(await setDoc(w, id, `note = 'x'`)).toBe('DOCUMENT_POSTED');
        expect(await setDoc(w, id, 'paid = 8')).toBe(OK);
      }));

    it('document guard: a row of another tenant is left to row security (42501)', () =>
      world(role, async (w) => {
        const other = newTenantId();
        const [a, b] = [await draft(w), await posted(w)];
        for (const on of [false, true]) {
          await documentWrite(w.c, on);
          for (const id of [a, b]) {
            expect(await setDoc(w, id, `tenant_id = '${other}'`)).toBe(DENIED);
            expect(await setDoc(w, id, `tenant_id = '${other}', note = 'x'`)).toBe(DENIED);
          }
          const foreign = docRow(w, { tenant_id: other, status: 'posted' });
          expect(await putOutcome(w.c, 'g_doc', foreign)).toBe(DENIED);
        }
      }));

    it('document guard: a column added later and named nowhere is fixed after posting', () =>
      world(role, async (w) => {
        const [a, b] = [await draft(w), await posted(w)];
        expect(await setDoc(w, a, `later = 'x'`)).toBe(OK);
        await documentWrite(w.c, true);
        expect(await setDoc(w, b, `later = 'x'`)).toBe('DOCUMENT_POSTED');
      }));

    it('document guard: arguments that do not fit the table refuse every write', () =>
      world(role, async (w) => {
        for (const table of ['g_bad_name', 'g_bad_list']) {
          const row = { tenant_id: w.tenant, id: newId() };
          expect(await putOutcome(w.c, table, row), table).toMatch(/do not fit the table/);
        }
      }));

    it('line guard: a line is never deleted (DOCUMENT_DELETE)', () =>
      world(role, async (w) => {
        const id = await line(w, await draft(w));
        for (const on of [false, true]) {
          await documentWrite(w.c, on);
          expect(await outcome(w.c, 'delete from tenant.g_line where id = $1::uuid', [id])).toBe(
            'DOCUMENT_DELETE',
          );
        }
      }));

    it('line guard: a line needs a document that exists (DOCUMENT_PARENT)', () =>
      world(role, async (w) => {
        expect(await putOutcome(w.c, 'g_line', lineRow(w, null))).toBe('DOCUMENT_PARENT');
        expect(await putOutcome(w.c, 'g_line', lineRow(w, newId()))).toBe('DOCUMENT_PARENT');
        const id = await line(w, await draft(w));
        expect(await setLine(w, id, 'doc_id = null')).toBe('DOCUMENT_PARENT');
        expect(await setLine(w, id, `doc_id = '${newId()}'`)).toBe('DOCUMENT_PARENT');
      }));

    it('line guard: a document of another tenant is no parent (DOCUMENT_PARENT)', async () => {
      const other = newTenantId();
      const theirs = newId();
      await tx(
        conns.migrator,
        other,
        () => put(conns.migrator, 'g_doc', { tenant_id: other, id: theirs }),
        { commit: true },
      );
      await world(role, async (w) => {
        expect(await putOutcome(w.c, 'g_line', lineRow(w, theirs))).toBe('DOCUMENT_PARENT');
        const id = await line(w, await draft(w));
        expect(await setLine(w, id, `doc_id = '${theirs}'`)).toBe('DOCUMENT_PARENT');
      });
    });

    it('line guard: the lines of a draft are free', () =>
      world(role, async (w) => {
        const id = await line(w, await draft(w));
        expect(await setLine(w, id, `description = 'x'`)).toBe(OK);
        expect(await setLine(w, id, 'deleted_at = now()')).toBe(OK);
      }));

    it('line guard: no line of a posted document is written, with the setting too (DOCUMENT_POSTED)', () =>
      world(role, async (w) => {
        const doc = await draft(w);
        const id = await line(w, doc);
        await post(w, doc);
        for (const status of ['posted', 'reversed']) {
          await documentWrite(w.c, true);
          await must(w.c, `update tenant.g_doc set status = '${status}' where id = $1::uuid`, [
            doc,
          ]);
          for (const on of [true, false]) {
            await documentWrite(w.c, on);
            expect(await putOutcome(w.c, 'g_line', lineRow(w, doc)), status).toBe(
              'DOCUMENT_POSTED',
            );
            for (const set of [`description = 'x'`, 'net = 5', 'deleted_at = now()']) {
              expect(await setLine(w, id, set), `${status}: ${set}`).toBe('DOCUMENT_POSTED');
            }
          }
        }
      }));

    it('line guard: a line moves between two drafts only', () =>
      world(role, async (w) => {
        const [a, b, c] = [await draft(w), await draft(w), await draft(w)];
        const [mine, theirs] = [await line(w, a), await line(w, c)];
        await post(w, c);
        const move = (id: string, to: string) => setLine(w, id, 'doc_id = $2::uuid', [to]);
        expect(await move(mine, b)).toBe(OK);
        expect(await move(mine, a)).toBe(OK);
        expect(await move(mine, c)).toBe('DOCUMENT_POSTED');
        expect(await move(theirs, a)).toBe('DOCUMENT_POSTED');
      }));

    it('line guard: a system column needs the setting (DOCUMENT_SYSTEM_COLUMN)', () =>
      world(role, async (w) => {
        const doc = await draft(w);
        const other: JsonObject = { net: 1, category: 'E', rate: '25' };
        for (const [column, value] of Object.entries(other)) {
          expect(
            await putOutcome(w.c, 'g_line', lineRow(w, doc, { [column]: value })),
            column,
          ).toBe('DOCUMENT_SYSTEM_COLUMN');
        }
        const same = lineRow(w, doc, { net: '0.00', category: 'S', rate: null });
        expect(await putOutcome(w.c, 'g_line', same)).toBe(OK);
        const id = await line(w, doc);
        const sets = ['net = 1', `category = 'E'`, 'rate = 25'];
        for (const set of sets) {
          expect(await setLine(w, id, set), set).toBe('DOCUMENT_SYSTEM_COLUMN');
        }
        await documentWrite(w.c, true);
        expect(await putOutcome(w.c, 'g_line', lineRow(w, doc, other))).toBe(OK);
        for (const set of sets) expect(await setLine(w, id, set), set).toBe(OK);
      }));

    it('line guard: no session setting hides a change of a floating-point column', () =>
      world(role, async (w) => {
        const doc = await draft(w);
        const id = await line(w, doc);
        const near = 0.1000000000001;
        await w.c.query('set local extra_float_digits = -10');
        expect(await setLine(w, id, `share = ${near}`)).toBe('DOCUMENT_SYSTEM_COLUMN');
        expect(await putOutcome(w.c, 'g_line', lineRow(w, doc, { share: near }))).toBe(
          'DOCUMENT_SYSTEM_COLUMN',
        );
        expect(await setLine(w, id, 'share = 0.1')).toBe(OK);
      }));

    it('line guard: a draft deleted softly is still a parent, so its lines go with it', () =>
      world(role, async (w) => {
        const doc = await draft(w);
        const id = await line(w, doc);
        expect(await setDoc(w, doc, 'deleted_at = now()')).toBe(OK);
        expect(await setLine(w, id, 'deleted_at = now()')).toBe(OK);
      }));

    it('line guard: a row of another tenant is left to row security (42501)', () =>
      world(role, async (w) => {
        const doc = await draft(w);
        const id = await line(w, doc);
        const other = newTenantId();
        expect(await setLine(w, id, `tenant_id = '${other}'`)).toBe(DENIED);
        await post(w, doc);
        expect(await setLine(w, id, `tenant_id = '${other}'`)).toBe(DENIED);
        expect(await putOutcome(w.c, 'g_line', lineRow(w, doc, { tenant_id: other }))).toBe(DENIED);
      }));

    it('period guard: a new row needs an open day (PERIOD_LOCKED)', () =>
      world(role, async (w) => {
        const on = (paid_on: string) => putOutcome(w.c, 'g_dated', datedRow(w, { paid_on }));
        expect(await on('2026-01-31')).toBe(OK);
        await lockPeriod(w.c, w.tenant, w.entity, '2026-01-31');
        expect(await on('2026-01-31')).toBe('PERIOD_LOCKED');
        expect(await on('2026-02-01')).toBe(OK);
        await lockPeriod(w.c, w.tenant, w.entity, '2026-02-28', 'all');
        expect(await on('2026-02-28')).toBe('PERIOD_LOCKED');
        await documentWrite(w.c, true);
        expect(await on('2026-02-28')).toBe('PERIOD_LOCKED');
        expect(await on('2026-03-01')).toBe(OK);
      }));

    it('period guard: an update needs the old day and the new day open', () =>
      world(role, async (w) => {
        const [early, late] = [datedRow(w, { paid_on: '2026-01-10' }), datedRow(w)];
        await put(w.c, 'g_dated', early);
        await put(w.c, 'g_dated', late);
        await lockPeriod(w.c, w.tenant, w.entity, '2026-01-31');
        const set = (row: JsonObject, what: string) =>
          outcome(w.c, `update tenant.g_dated set ${what} where id = $1::uuid`, [row.id]);
        expect(await set(early, `note = 'x'`)).toBe('PERIOD_LOCKED');
        expect(await set(early, `paid_on = '2026-03-01'`)).toBe('PERIOD_LOCKED');
        expect(await set(late, `paid_on = '2026-01-10'`)).toBe('PERIOD_LOCKED');
        expect(await set(late, `paid_on = '2026-03-01', note = 'x'`)).toBe(OK);
        // The lock follows the entity of each of the two rows.
        const free = await newEntity(w.c, w.tenant);
        expect(await set(early, `entity_id = '${free}'`)).toBe('PERIOD_LOCKED');
        expect(await set(late, `entity_id = '${free}', paid_on = '2026-01-10'`)).toBe(OK);
        expect(await set(late, `entity_id = '${w.entity}'`)).toBe('PERIOD_LOCKED');
      }));

    it('period guard: no date, no entity or an unknown entity is refused', () =>
      world(role, async (w) => {
        for (const over of [{ paid_on: null }, { entity_id: null }, { entity_id: newId() }]) {
          expect(await putOutcome(w.c, 'g_dated', datedRow(w, over)), JSON.stringify(over)).toBe(
            'PERIOD_LOCKED',
          );
        }
      }));

    it('period guard: another area or entity leaves the day open', () =>
      world(role, async (w) => {
        const other = await newEntity(w.c, w.tenant);
        await lockPeriod(w.c, w.tenant, w.entity, '2026-12-31', 'purchase');
        await lockPeriod(w.c, w.tenant, other, '2026-12-31');
        expect(await putOutcome(w.c, 'g_dated', datedRow(w))).toBe(OK);
        expect(await putOutcome(w.c, 'g_dated', datedRow(w, { entity_id: other }))).toBe(
          'PERIOD_LOCKED',
        );
      }));

    it('period guard: a row of another tenant is left to row security (42501)', () =>
      world(role, async (w) => {
        const other = newTenantId();
        const row = datedRow(w);
        await put(w.c, 'g_dated', row);
        expect(
          await outcome(w.c, 'update tenant.g_dated set tenant_id = $2::uuid where id = $1::uuid', [
            row.id,
            other,
          ]),
        ).toBe(DENIED);
        expect(await putOutcome(w.c, 'g_dated', datedRow(w, { tenant_id: other }))).toBe(DENIED);
      }));

    it('guard setting: it ends with its transaction', async () => {
      const c = conns[role];
      const tenant = newTenantId();
      const id = newId();
      const seller = () =>
        outcome(c, `update tenant.g_doc set seller = 'Us' where id = $1::uuid`, [id]);
      for (const commit of [true, false]) {
        await tx(
          c,
          tenant,
          async () => {
            if (commit) await put(c, 'g_doc', { tenant_id: tenant, id });
            await documentWrite(c, true);
          },
          { commit },
        );
        await tx(c, tenant, async () => {
          expect(await seller()).toBe('DOCUMENT_SYSTEM_COLUMN');
          await documentWrite(c, true);
          expect(await seller()).toBe(OK);
          await documentWrite(c, false);
          expect(await outcome(c, 'update tenant.g_doc set seller = null')).toBe(
            'DOCUMENT_SYSTEM_COLUMN',
          );
        });
      }
    });
  });
}

describe('the owner passes the guards', () => {
  const TABLES_OF = ['g_line', 'g_dated', 'g_doc'];

  /** A posted document, a line of it written before it, and a dated row, all in a locked month. */
  async function lockedMonth(c: SqlRunner, tenant: string): Promise<World & { doc: string }> {
    const w: World = { c, tenant, entity: await newEntity(c, tenant) };
    const doc = newId();
    await lockPeriod(c, tenant, w.entity, '2026-12-31', 'all');
    await put(c, 'g_line', lineRow(w, doc, { net: '7.50', category: 'E' }));
    await put(
      c,
      'g_doc',
      docRow(w, {
        id: doc,
        status: 'posted',
        number: 'F-1',
        posted_at: '2026-03-15T10:00:00Z',
        seller: 'Us',
        net: '7.50',
        paid: 5,
      }),
    );
    await put(c, 'g_dated', datedRow(w));
    return { ...w, doc };
  }

  /** Every row of the three tables of the tenant, as the owner reads them. */
  async function rowsOf(tenant: string): Promise<Record<string, JsonObject[]>> {
    const out: Record<string, JsonObject[]> = {};
    const c = conns.migrator;
    await tx(c, tenant, async () => {
      for (const t of TABLES_OF) {
        const rows = await c.query<{ r: JsonObject }>(
          `select to_jsonb(x) as r from tenant.${t} x order by x.id`,
        );
        out[t] = rows.map((x) => x.r);
      }
    });
    return out;
  }

  const committed = async (): Promise<World & { doc: string }> => {
    const tenant = newTenantId();
    let made: (World & { doc: string }) | undefined;
    await tx(
      conns.migrator,
      tenant,
      async () => {
        made = await lockedMonth(conns.migrator, tenant);
      },
      { commit: true },
    );
    return made as World & { doc: string };
  };

  it('guard owner: inserts a posted document, a line before its parent and a row into a locked month', async () => {
    const c = conns.migrator;
    const tenant = newTenantId();
    await tx(c, tenant, async () => {
      await lockedMonth(c, tenant);
      for (const t of TABLES_OF)
        expect(await c.query(`select id from tenant.${t}`)).toHaveLength(1);
    });
  });

  it('guard owner: updates and deletes them on all three tables', async () => {
    const c = conns.migrator;
    const tenant = newTenantId();
    await tx(c, tenant, async () => {
      const w = await lockedMonth(c, tenant);
      expect(await setDoc(w, w.doc, `note = 'x', net = 1, status = 'draft'`)).toBe(OK);
      expect(await outcome(c, `update tenant.g_line set net = 1, doc_id = null`)).toBe(OK);
      expect(await outcome(c, `update tenant.g_dated set paid_on = '2026-01-01'`)).toBe(OK);
      for (const t of TABLES_OF) {
        await must(c, `delete from tenant.${t}`);
        expect(await c.query(`select id from tenant.${t}`)).toHaveLength(0);
      }
    });
  });

  it('guard owner: tenant_fn.purge_tenant empties a tenant with posted documents', async () => {
    const { tenant } = await committed();
    expect((await rowsOf(tenant)).g_doc).toHaveLength(1);
    await conns.admin.query('select tenant_fn.close_tenant_writes($1::uuid)', [tenant]);
    await conns.admin.query('select tenant_fn.purge_tenant($1::uuid)', [tenant]);
    expect(await rowsOf(tenant)).toEqual({ g_line: [], g_dated: [], g_doc: [] });
  });

  it('guard owner: tenant_fn.restore_swap puts posted rows back into a locked month', async () => {
    const w = await committed();
    const before = await rowsOf(w.tenant);
    const c = conns.admin;
    // In both orders of the tables: the parent first, and the line first.
    for (const tables of [TABLES_OF, [...TABLES_OF].reverse()]) {
      const run = newId();
      for (const t of tables) {
        const rows = before[t] as JsonObject[];
        const columns = Object.keys(rows[0] as JsonObject);
        await c.query(
          `select tenant_fn.restore_stage_put($1::uuid, $2::uuid, $3, 0,
             array(select jsonb_array_elements_text($4::jsonb)), $5::jsonb)`,
          [w.tenant, run, t, JSON.stringify(columns), JSON.stringify(rows)],
        );
      }
      const [swap] = await c.query<{ r: JsonObject }>(
        `select tenant_fn.restore_swap($1::uuid, $2::uuid,
           array(select jsonb_array_elements_text($3::jsonb)), '{}'::jsonb) as r`,
        [w.tenant, run, JSON.stringify(tables)],
      );
      expect(swap?.r).toEqual(
        Object.fromEntries(tables.map((t) => [t, { deleted: 1, inserted: 1 }])),
      );
      expect(await rowsOf(w.tenant)).toEqual(before);
    }
    // The guards hold for the app roles on the restored rows.
    await tx(c, w.tenant, async () => {
      expect(await outcome(c, `update tenant.g_doc set note = 'x'`)).toBe('DOCUMENT_POSTED');
      expect(await outcome(c, 'update tenant.g_line set net = 0')).toBe('DOCUMENT_POSTED');
      expect(await outcome(c, `update tenant.g_dated set note = 'x'`)).toBe('PERIOD_LOCKED');
    });
  });
});

describe('two transactions at once', () => {
  /** A tenant with an entity and a draft, committed, for two connections of the client role. */
  async function shared(): Promise<World & { doc: string }> {
    const c = conns.client;
    const tenant = newTenantId();
    let made: (World & { doc: string }) | undefined;
    await tx(
      c,
      tenant,
      async () => {
        const w: World = { c, tenant, entity: await newEntity(c, tenant) };
        made = { ...w, doc: await draft(w) };
      },
      { commit: true },
    );
    return made as World & { doc: string };
  }

  const pidOf = async (c: SqlRunner): Promise<number> =>
    Number((await c.query('select pg_backend_pid() as pid'))[0]?.pid);

  /** Resolves when the session `waiter` is blocked by the session `holder`. */
  async function blocked(waiter: number, holder: number): Promise<void> {
    const until = Date.now() + 10_000;
    while (Date.now() < until) {
      const [row] = await conns.migrator.query<{ yes: boolean }>(
        'select $2::int = any (pg_blocking_pids($1::int)) as yes',
        [waiter, holder],
      );
      if (row?.yes) return;
      await new Promise((done) => setTimeout(done, 20));
    }
    throw new Error('the second transaction never waited for the first');
  }

  /**
   * `first` runs in a transaction that stays open; `second` starts in another one and must wait
   * for it; then the first commits. Answers what the second statement answered.
   */
  async function race(
    w: World,
    first: (c: SqlRunner) => Promise<void>,
    second: (c: SqlRunner) => Promise<string>,
  ): Promise<string> {
    const [a, b] = [runner('client'), runner('client')];
    const [pidA, pidB] = [await pidOf(a), await pidOf(b)];
    let answer = '';
    let waiting: Promise<string> | undefined;
    await tx(b, w.tenant, async () => {
      await tx(
        a,
        w.tenant,
        async () => {
          await first(a);
          waiting = second(b).catch(codeOf);
          await blocked(pidB, pidA);
        },
        { commit: true },
      );
      answer = await (waiting as Promise<string>);
    });
    return answer;
  }

  const lockEntity = (w: World, c: SqlRunner) =>
    must(
      c,
      `with e as (select 1 from tenant.legal_entities where id = '${w.entity}' for update)
       insert into tenant.period_locks (tenant_id, legal_entity_id, area, locked_through)
       select '${w.tenant}', '${w.entity}', 'sales', '2026-03-31' from e`,
    );
  const postAs = async (w: World & { doc: string }, c: SqlRunner) => {
    await documentWrite(c, true);
    return setDoc({ ...w, c }, w.doc, POST);
  };

  it('guard race: a posting waits for an open lock of its entity and is then refused', async () => {
    const w = await shared();
    expect(
      await race(
        w,
        (c) => lockEntity(w, c),
        (c) => postAs(w, c),
      ),
    ).toBe('PERIOD_LOCKED');
  });

  it('guard race: a dated row waits for an open lock of its entity and is then refused', async () => {
    const w = await shared();
    expect(
      await race(
        w,
        (c) => lockEntity(w, c),
        (c) => putOutcome(c, 'g_dated', datedRow(w)),
      ),
    ).toBe('PERIOD_LOCKED');
  });

  it('guard race: the lock of a period waits for an open posting', async () => {
    const w = await shared();
    const locked = await race(
      w,
      async (c) => expect(await postAs(w, c)).toBe(OK),
      async (c) => {
        await lockEntity(w, c);
        const [row] = await c.query('select status from tenant.g_doc');
        return String(row?.status);
      },
    );
    expect(locked).toBe('posted');
  });

  it('guard race: a line write waits for an open posting and is then refused', async () => {
    const w = await shared();
    let id = '';
    await tx(
      w.c,
      w.tenant,
      async () => {
        id = await line(w, w.doc);
      },
      { commit: true },
    );
    const first = async (c: SqlRunner) => expect(await postAs(w, c)).toBe(OK);
    expect(await race(w, first, (c) => setLine({ ...w, c }, id, `description = 'x'`))).toBe(
      'DOCUMENT_POSTED',
    );
  });

  it('guard race: a transaction with an old snapshot cannot post past a lock it does not see', async () => {
    const w = await shared();
    for (const isolation of ['repeatable read', 'serializable']) {
      const c = runner('client');
      await tx(
        c,
        w.tenant,
        async () => {
          expect(await postAs(w, c), isolation).toBe('PERIOD_LOCKED');
          expect(await putOutcome(c, 'g_dated', datedRow(w)), isolation).toBe('PERIOD_LOCKED');
        },
        { isolation },
      );
    }
  });
});
