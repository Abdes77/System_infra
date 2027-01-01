// A wrong version tells nobody that an invoice is posted, on the ways the platform gives to the
// record store (step T15IS17a, board 1153; docs/contracts/records.md §6.9 to §6.11): the procedures
// of records, a row of an import and its job, and the assistant's proposal and its confirmation,
// with the types and the posting of the template. Each case asks the same of a draft and of a posted
// invoice, or of a line of each, by a person who sees the status and by one from whom it is hidden.
import type { ConfigObject } from '@erp/config';
import { resetLoaderCaches } from '@erp/config/server';
import { commitChange, getTenantDb } from '@erp/db';
import { newId } from '@erp/db/id';
import type { JobContext } from '@erp/jobs';
import { setUserRoles } from '@erp/permissions/server';
import { ConflictError } from '@erp/records';
import { beforeAll, describe, expect, it } from 'vitest';
import { type ProposalAction, performAction, proposeChecks } from '../../src/ai/actions.ts';
import { ProposalRefusal } from '../../src/ai/proposals.ts';
import type { InvoicingContext } from '../../src/invoicing/context.ts';
import {
  RECORDS_IMPORT_JOB,
  RECORDS_IMPORT_TOPIC,
  runImport,
} from '../../src/jobs/records-import.ts';
import type { TenantContext } from '../../src/middleware/context.ts';
import { writeRow } from '../../src/procedures/csv-import.ts';
import { testApp } from '../../src/testing.ts';
import { contextOf } from '../ai/actions-support.ts';
import { overrideFeatures } from '../permissions/support.ts';
import type { Member } from '../procedures/support.ts';
import {
  adminWithout,
  type DocumentMaker,
  documentMaker,
  errorOf,
  fieldId,
  type InvoicingWorkspace,
  invoicingWorkspace,
  memberOf,
  post,
  refusal,
  sql,
  storedInvoice,
  TYPES,
  templateRole,
} from './support.ts';

/** An admin who does not see the status of an invoice; published, for calls through the API. */
const BLIND = adminWithout({ invoice: ['status'] });
const blindRole = {
  id: BLIND.id,
  kind: 'role',
  key: 'x_no_status',
  rev: 1,
  body: { name: { en: 'No status' }, grants: BLIND.grants, rules: BLIND.rules },
} as ConfigObject;

const WRITERS = ['who sees the status', 'who does not'] as const;
type Writer = (typeof WRITERS)[number];
const KINDS = ['invoice', 'line'] as const;
type Kind = (typeof KINDS)[number];

let w: InvoicingWorkspace;
let admin: InvoicingContext;
let to: DocumentMaker;
let tenantId = '';
let seller = '';
let members: Record<Writer, Member>;
let stores: Record<Writer, InvoicingContext>;
let asking: Record<Writer, TenantContext>;

beforeAll(async () => {
  w = await invoicingWorkspace([blindRole]);
  tenantId = w.ws.tenantId;
  const AI = ['ai.chat', 'ai.history', 'ai.actions'];
  await overrideFeatures(tenantId, { 'records.csv': true });
  await setUserRoles(w.ws.db, w.ctx.actor, w.ws.mover.userId, [BLIND.id]);
  resetLoaderCaches();
  admin = await memberOf(w, templateRole('admin'));
  to = documentMaker(w, admin);
  seller = await to.sweden();
  members = { 'who sees the status': w.ws.members.admin, 'who does not': w.ws.mover };
  stores = { 'who sees the status': admin, 'who does not': await memberOf(w, BLIND) };
  asking = {
    'who sees the status': await contextOf(w.ws, w.ws.members.admin, AI),
    'who does not': await contextOf(w.ws, w.ws.mover, AI),
  };
}, 120_000);

/** The text a case sends, and another field that a save between changed. */
const TEXT = {
  invoice: fieldId('invoice', 'note'),
  line: fieldId('line', 'description'),
};
interface Made {
  /** The invoice, or its line. */
  id: string;
  typeId: string;
  /** The stored version before the posting, and now. */
  before: number;
  now: number;
}
const versionOf = async (kind: Kind, id: string): Promise<number> => {
  const row = await admin.store.get(TYPES[kind], id);
  if (row === null) throw new Error(`${kind} ${id} is gone`);
  return row.version;
};
/** An invoice whose text (or whose line's) was saved once as a draft; then posted when asked. */
async function made(kind: Kind, state: 'draft' | 'posted'): Promise<Made> {
  const { id: invoice, lines } = await to.draft({ legal_entity: seller, buyer_name: 'Kim Berg' });
  const id = kind === 'invoice' ? invoice : String(lines[0]);
  await to.change(kind, id, { [kind === 'invoice' ? 'note' : 'description']: 'Saved' });
  const before = await versionOf(kind, id);
  if (state === 'posted') expect((await post(admin, { id: invoice })).refused).toBeNull();
  return { id, typeId: TYPES[kind], before, now: await versionOf(kind, id) };
}
/** Everything a write could leave behind in the tenant. */
const traces = async ({ id, typeId }: Made) => ({
  row: await admin.store.get(typeId, id),
  left: await sql(
    tenantId,
    `select (select count(*) from tenant.record_versions where record_id = $1::uuid)::int as history,
            (select count(*) from tenant.audit_log where object_id = $1::text)::int
          + (select count(*) from tenant.audit_log_v2 where object_id = $1::text)::int as audit`,
    [id],
  ),
});
/** What `ask` is told of a fresh draft and of a fresh posted record; a refusal wrote nothing. */
async function both(kind: Kind, ask: (made: Made) => Promise<unknown>) {
  const told: unknown[] = [];
  for (const state of ['draft', 'posted'] as const) {
    const one = await made(kind, state);
    const before = await traces(one);
    const said = await ask(one);
    if (said !== 'done') expect(await traces(one), state).toEqual(before);
    told.push(said);
  }
  return { draft: told[0], posted: told[1] };
}
const alike = (answer: unknown) => ({ draft: answer, posted: answer });
const POSTED = (path: string) => [{ path, code: 'document_posted' }];

const CASES = KINDS.flatMap((kind) => WRITERS.map((who) => ({ kind, who })));

describe.each(CASES)('the procedures, for the $kind and one $who', ({ kind, who }) => {
  const client = () => testApp().as(members[who].session, w.ws.host);
  /** The status, the code, the issues and `fields` of an answer; `current` is what `get` gives. */
  const said = async (path: string, one: Made, more: object) => {
    const { id, typeId } = one;
    const { status, data } = await client().call(path, { typeId, id, ...more });
    if (status === 200) return 'done';
    const error = data as {
      code: string;
      data?: { issues?: { path: string; code: string }[]; current?: unknown; fields?: string[] };
    };
    if (error.code === 'CONFLICT') {
      const now = await client().call('records.get', { typeId, id });
      expect(now.status).toBe(200);
      expect(error.data?.current).toEqual(now.data);
      return { conflict: error.data?.fields ?? null };
    }
    const issues = error.data?.issues?.map((issue) => ({ path: issue.path, code: issue.code }));
    return issues ?? { status, code: error.code };
  };
  const text = TEXT[kind];
  const save = (version: (one: Made) => number, value: unknown = 'Other') =>
    both(kind, (one) =>
      said('records.update', one, { expectedVersion: version(one), values: { [text]: value } }),
    );
  const remove = (version: (one: Made) => number) =>
    both(kind, (one) => said('records.remove', one, { expectedVersion: version(one) }));

  it('a version ahead and one of a clash are the same conflict in both states', async () => {
    expect(await save(({ now }) => now + 1)).toEqual(alike({ conflict: null }));
    expect(await save(() => 1)).toEqual(alike({ conflict: [text] }));
    expect(await remove(({ now }) => now + 1)).toEqual(alike({ conflict: null }));
    expect(await remove(() => 1)).toEqual(alike({ conflict: null }));
  });

  it('a malformed version and a wrong value beside a wrong version are too', async () => {
    const malformed = await save(() => 0);
    expect(malformed.draft).not.toBe('done');
    expect(malformed.posted).toEqual(malformed.draft);
    const value = await save(({ now }) => now + 1, 5);
    expect(value).toEqual(alike([{ path: text, code: 'invalid_type' }]));
  });

  it('the right version, and one from before the posting that merges, say that it is posted', async () => {
    for (const version of [({ now }: Made) => now, ({ before }: Made) => before]) {
      expect(await save(version)).toEqual({ draft: 'done', posted: POSTED(text) });
    }
    expect(await remove(({ now }) => now)).toEqual({ draft: 'done', posted: POSTED('id') });
  });
});

/** What a refusal of the store says; `done` when there is none. */
const answered = async (run: () => Promise<unknown>): Promise<unknown> => {
  const error = await errorOf(run);
  if (error === 'no error was thrown') return 'done';
  return error instanceof ConflictError ? { conflict: error.fields ?? null } : refusal(error);
};

describe.each(CASES)('an import, for the $kind and one $who', ({ kind, who }) => {
  const text = TEXT[kind];

  it('a row with a stale version is a conflict in both states, one without says posted', async () => {
    const write = (version: ((one: Made) => number) | null) =>
      both(kind, (one) => {
        const { store, schema } = stores[who];
        const type = schema.types.find(({ id }) => id === one.typeId);
        if (!type) throw new Error('no type');
        const row = { id: one.id, values: { [text]: 'File' }, version: version?.(one) };
        return answered(() => writeRow(store, type, 'upsert', row));
      });
    expect(await write(() => 1)).toEqual(alike({ conflict: [text] }));
    expect(await write(({ now }) => now + 1)).toEqual(alike({ conflict: null }));
    expect(await write(null)).toEqual({ draft: 'done', posted: POSTED(text) });
  });

  it('the job answers a stored line that carries a stale version with conflict, for both', async () => {
    const [draft, posted] = [await made(kind, 'draft'), await made(kind, 'posted')];
    const before = [await traces(draft), await traces(posted)];
    const importId = newId();
    const lines = [draft, posted].map((one) => ({
      commandId: newId(),
      cells: [one.id, 'File'],
      version: 1,
    }));
    await sql(
      tenantId,
      `insert into tenant.imports
         (tenant_id, id, type_id, mode, header, rows, created_by, match_field_id)
       values ($1::uuid, $2::uuid, $3::uuid, 'upsert', $4::text::jsonb, 2, $5::uuid, null)`,
      [
        tenantId,
        importId,
        TYPES[kind],
        JSON.stringify(['id', kind === 'invoice' ? 'note' : 'description']),
        members[who].userId,
      ],
      true,
    );
    await sql(
      tenantId,
      `insert into tenant.import_chunks (tenant_id, import_id, seq, first_row, lines)
       values ($1::uuid, $2::uuid, 0, 0, $3::text::jsonb)`,
      [tenantId, importId, JSON.stringify(lines)],
      true,
    );
    const db = getTenantDb(tenantId);
    const id = newId();
    await runImport(
      {
        job: RECORDS_IMPORT_JOB,
        tenantId,
        attempt: 1,
        lastAttempt: false,
        signal: new AbortController().signal,
        db,
        actor: { userId: null, staffId: null, requestId: `job:${id}` },
        event: { id, topic: RECORDS_IMPORT_TOPIC, payload: { importId }, createdAt: new Date() },
        idempotencyKey: `${RECORDS_IMPORT_JOB}:${id}`,
        commit: (change) => commitChange(db, change),
      } satisfies JobContext,
      { sliceMs: 600_000 },
    );
    const [ended] = await sql(
      tenantId,
      'select status, updated, errors from tenant.imports where id = $1::uuid',
      [importId],
    );
    const refused = (row: number) => ({ row, field: null, message: 'conflict' });
    expect(ended).toEqual({ status: 'done', updated: 0, errors: [refused(2), refused(3)] });
    expect([await traces(draft), await traces(posted)]).toEqual(before);
  });
});

describe.each(CASES)('the assistant, for the $kind and one $who', ({ kind, who }) => {
  const text = TEXT[kind];
  const propose = (one: Made, expectedVersion: number, value: unknown = 'Asked') =>
    proposeChecks(asking[who], {
      kind: 'update',
      typeId: one.typeId,
      id: one.id,
      expectedVersion,
      values: { [text]: value } as never,
    });
  /** The error a refused proposal answers the model with. */
  const told = async (one: Made, expectedVersion: number, value?: unknown) => {
    const checked = await propose(one, expectedVersion, value);
    if (checked.ok) return 'done';
    const { error, issues } = checked.output as { error: string; issues?: unknown };
    return issues === undefined ? error : { [error]: issues };
  };
  /** What the person who confirms is told. */
  const confirmed = async (action: ProposalAction) => {
    const error = await errorOf(() => performAction(asking[who], newId(), action));
    if (error === 'no error was thrown') return 'done';
    if (!(error instanceof ProposalRefusal)) return error;
    return { why: error.code, issues: error.data?.issues ?? null };
  };

  it('a proposal with another version is told so, whatever the state', async () => {
    for (const version of [() => 1, ({ now }: Made) => now + 1]) {
      expect(await both(kind, (one) => told(one, version(one)))).toEqual(alike('version_conflict'));
    }
    const wrong = await both(kind, (one) => told(one, one.now + 1, 5));
    expect(wrong.draft).toMatchObject({ invalid_values: [{ path: text }] });
    expect(wrong.posted).toEqual(wrong.draft);
    // With the right version the refusal is the store's own.
    const right = await both(kind, (one) => told(one, one.now));
    expect(right.draft).toBe('done');
    expect(right.posted).toMatchObject({ invalid_values: POSTED(text) });
  });

  it('a proposal of an older version is confirmed as the store would save it', async () => {
    const act = (one: Made, expectedVersion: number): ProposalAction => ({
      kind: 'update',
      typeId: one.typeId,
      recordId: one.id,
      expectedVersion,
      values: { [text]: 'Asked' },
    });
    const clash = await both(kind, (one) => confirmed(act(one, 1)));
    expect(clash).toEqual(alike({ why: 'conflict', issues: null }));
    // Proposed on the draft and confirmed after the posting: on a draft it is carried out.
    const merged = await both(kind, (one) => confirmed(act(one, one.before)));
    expect(merged.draft).toBe('done');
    expect(merged.posted).toEqual({ why: 'invalid', issues: POSTED(text) });
  });
});

it('the posting of the helper leaves the status as it says', async () => {
  const one = await made('invoice', 'posted');
  expect((await storedInvoice(tenantId, one.id)).status).toBe('posted');
  expect(one.now).toBeGreaterThan(one.before);
});
