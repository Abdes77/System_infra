// The job `invoicing.tax_record` (T15US10, Q15.135) on the real database: the books of the tax provider
// follow the posted documents. `carry` takes the event of one document through the real runner with a
// queue of this file, which moves the given clock to each next try, so nothing sleeps; the group at the
// end uses the real dispatcher and queue. The provider is the fake over a folder of its own, behind a
// counter, and `booksOf` reads that folder: what the provider holds, not what was asked.
import { readdir, readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { ConfigObject } from '@erp/config';
import { commitVersion, getPublished } from '@erp/config/server';
import { commitChange, type JsonObject, platformApi } from '@erp/db';
import { newId } from '@erp/db/id';
import type { Queue, QueueJobData } from '@erp/db/queue';
import { withConn } from '@erp/db/testing';
import { defineJob, jobByName, runJob, subscribersOf } from '@erp/jobs';
import { closeJobsHarness, resetJobs, runJobsUntilIdle } from '@erp/jobs/testing';
import type { ValuesPatch } from '@erp/records';
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it } from 'vitest';
import type { TaxProviderFailure } from '../../../src/adapters/tax-provider.ts';
import { providerAccount, setProviderAccount } from '../../../src/finance/tax-provider-accounts.ts';
import { creditInvoice } from '../../../src/invoicing/credit.ts';
import { registerInvoicingJobs } from '../../../src/invoicing/jobs.ts';
import { INVOICING_TAX_RECORD_JOB, recordTax } from '../../../src/jobs/invoicing-tax-record.ts';
import { retryTaxWaits } from '../../../src/jobs/invoicing-tax-retry.ts';
import { getEntityFor, updateEntity } from '../../../src/money/entities.ts';
import { overrideFeatures } from '../../permissions/support.ts';
import { dropDeletions, LINE, plantDeletion, setStatus } from '../../tenant-payments/closing.ts';
import {
  expectEventPerVersion,
  fieldId,
  post,
  type Stored,
  sql,
  storedInvoice,
  storedRows,
  TYPES,
  vies,
} from '../support.ts';
import {
  ACCOUNT,
  ADDRESS,
  clock,
  NOON,
  postUs,
  USD,
  type UsWorkspace,
  usWorkspace,
} from './support.ts';

const JOB = INVOICING_TAX_RECORD_JOB;
/** What starts it. */
const TOPIC = 'invoicing.tax.posted';
const HOUR = 3_600_000;
const DAY = 24 * HOUR;

/** The workspace of the cases that call the runner themselves, and one whose queue runs. */
let us: UsWorkspace;
let quiet: UsWorkspace;
/** The clock of the job. */
let at = new Date();

type Asked = { account: string; reference: string; reverses: boolean };
let asked: Asked[] = [];
/** What stands between the job and the fake; null for nothing. */
let between: ((real: () => Promise<Answer>) => Promise<Answer>) | null = null;
type Answer = { ok: true; transactionId: string } | TaxProviderFailure;

const down = async (): Promise<Answer> => ({ ok: false, kind: 'unavailable', detail: 'http_503' });
const refuses = async (): Promise<Answer> => ({
  ok: false,
  kind: 'rejected',
  detail: `http_400: ${ACCOUNT} at 1 Pier`,
});

function register(): void {
  resetJobs();
  registerInvoicingJobs({ adapter: vies(), now: () => at });
}

beforeAll(async () => {
  us = await usWorkspace();
  quiet = await usWorkspace();
  for (const { provider } of [us, quiet]) {
    const { fake } = provider;
    const through = (real: () => Promise<Answer>) => (between === null ? real() : between(real));
    provider.recordTransaction = (account, r) => {
      asked.push({ account, reference: r.reference, reverses: false });
      return through(() => fake.recordTransaction(account, r));
    };
    provider.reverseTransaction = (account, r) => {
      asked.push({ account, reference: r.reference, reverses: true });
      return through(() => fake.reverseTransaction(account, r));
    };
  }
}, 180_000);
beforeEach(() => {
  register();
  us.use();
});
afterEach(() => {
  between = null;
  asked = [];
});
afterAll(async () => {
  resetJobs();
  await closeJobsHarness();
  await quiet.close();
  await us.close();
});

// ---------- documents ----------

const tenantOf = (of: UsWorkspace) => of.w.ws.tenantId;
const stored = (id: string, of = us) => storedInvoice(tenantOf(of), id);
const refOf = async (id: string, of = us) => (await stored(id, of)).tax_transaction_ref;
const linesOf = (id: string, of = us) => storedRows(tenantOf(of), 'rt_invoice_line', id);

/** A posted invoice of a US company. */
async function sale(lines: ValuesPatch[] = [{}], of = us, header: ValuesPatch = {}) {
  const made = await of.draft(ADDRESS.CA, lines, header);
  expect((await postUs(of.admin, { id: made.id })).refused).toBeNull();
  return made.id;
}
/** A posted invoice of a Swedish company, whose tax the pack knows. */
async function swedish(of = us) {
  const seller = await of.to.sweden();
  const customer = await of.to.company({ country: 'SE' });
  const { id } = await of.to.draft({ legal_entity: seller, customer });
  expect((await post(of.admin, { id })).refused).toBeNull();
  return id;
}
/** A posted invoice of a US company without tax and without a question: it is not registered there. */
async function unregistered(of = us) {
  const { id } = await of.draft(ADDRESS.WA);
  const before = of.provider.calls.length;
  expect((await postUs(of.admin, { id })).refused).toBeNull();
  expect(of.provider.calls).toHaveLength(before);
  return id;
}
/** A posted credit note of `id`; `keep` changes its lines in their order, null takes one away. */
async function creditNote(id: string, keep: (ValuesPatch | null)[] = [], of = us) {
  const note = (await creditInvoice(of.admin, { id, commandId: newId() }, NOON)).id;
  const lines = await linesOf(note, of);
  for (const [i, values] of keep.entries()) {
    const line = (lines[i] as Stored).id;
    if (values === null) await of.to.remove('line', line);
    else await of.to.change('line', line, values);
  }
  expect((await postUs(of.admin, { id: note })).refused).toBeNull();
  return note;
}

// ---------- the provider's books ----------

interface Transaction {
  id: string;
  kind: 'record' | 'reversal';
  reference: string;
  original?: string;
  requested?: { reference: string; amount: number }[] | null;
  lines: { reference: string; amount: number; tax: number }[];
  /** The day whose reporting period it counts in. */
  postedOn: string;
}
/** Every transaction the provider holds for these documents, in any of its accounts. */
async function booksOf(documents: string[], of = us) {
  const found: (Transaction & { account: string })[] = [];
  for (const account of await readdir(of.store)) {
    if (!account.startsWith('acct_')) continue;
    const dir = join(of.store, account, 'tx');
    const files = await readdir(dir).catch(() => []);
    for (const file of files.filter((name) => name.endsWith('.json'))) {
      const tx = JSON.parse(await readFile(join(dir, file), 'utf8')) as Transaction;
      if (documents.includes(tx.reference)) found.push({ ...tx, account });
    }
  }
  return found.sort((a, b) => documents.indexOf(a.reference) - documents.indexOf(b.reference));
}
/** One transaction for each document, whose reference it keeps, and per line what ours come to. */
async function expectSameBooks(id: string, notes: string[] = [], of = us): Promise<void> {
  const documents = [id, ...notes];
  const books = await booksOf(documents, of);
  expect(books.map(({ reference }) => reference)).toEqual(documents);
  expect(await Promise.all(documents.map((d) => refOf(d, of)))).toEqual(books.map((tx) => tx.id));
  const [sold, ...reversals] = books;
  expect(sold?.kind).toBe('record');
  for (const tx of reversals) {
    expect(tx).toMatchObject({ kind: 'reversal', original: sold?.id, account: sold?.account });
  }
  const ours = new Map<unknown, number>();
  for (const line of await linesOf(id, of)) ours.set(line.id, Number(line.net_amount));
  for (const note of notes) {
    for (const line of await linesOf(note, of)) {
      const { credits_line_id: of } = line;
      ours.set(of, (ours.get(of) ?? 0) - Number(line.net_amount));
    }
  }
  const theirs = new Map<unknown, number>();
  for (const { kind, lines } of books) {
    for (const { reference, amount } of lines) {
      const signed = kind === 'record' ? amount : 0 - amount;
      theirs.set(reference, (theirs.get(reference) ?? 0) + signed);
    }
  }
  expect(theirs).toEqual(ours);
}

// ---------- the job ----------

interface EventRow {
  id: string;
  created_at: Date;
  processed: boolean;
  attempts: number;
}
const eventsOf = (id: string, of = us, topic = TOPIC) =>
  sql<EventRow & { payload: unknown }>(
    tenantOf(of),
    `select id, created_at, processed_at is not null as processed, attempts, payload from (
       select * from tenant.outbox_v2 union all select * from tenant.outbox) o
      where topic = $2 and payload ->> 'id' = $1`,
    [id, topic],
  );
async function eventOf(id: string, of = us): Promise<EventRow> {
  const rows = await eventsOf(id, of);
  expect(rows).toHaveLength(1);
  const [{ payload: _payload, ...row }] = rows as [EventRow & { payload: unknown }];
  return { ...row, created_at: new Date(row.created_at) };
}

interface Run {
  outcome: string;
  /** The queue data of the next try and the seconds until it. */
  next: { data: QueueJobData; afterSeconds: number } | null;
  /** What the queue is told of a failure. */
  failure: { code: string; message: string } | null;
}
/** One run of the job by the real runner, as the queue would start it with `data`. */
async function run(data: QueueJobData, lastAttempt = false): Promise<Run> {
  const from = Date.now();
  const told: Omit<Run, 'outcome'> = { next: null, failure: null };
  const queue = {
    send: async (_name: string, next: QueueJobData, { startAfter }: { startAfter: Date }) => {
      told.next = { data: next, afterSeconds: Math.floor((startAfter.getTime() - from) / 1000) };
      return newId();
    },
    complete: async () => true,
    fail: async (_name: string, _id: string, failure: Run['failure']) => {
      told.failure = failure;
      return true;
    },
  };
  const outcome = await runJob(
    {
      id: newId(),
      queue: 'automation',
      data,
      attempt: 1,
      lastAttempt,
      createdOn: new Date(),
    },
    { queue: queue as unknown as Queue },
  );
  return { outcome, ...told };
}
const dataOf = (ref: string, of = us): QueueJobData => ({
  v: 1,
  job: JOB,
  tenantId: tenantOf(of),
  ref,
  n: 0,
});
/** The first run for a posted document, at the moment of its posting. */
async function first(id: string): Promise<Run> {
  const event = await eventOf(id);
  at = event.created_at;
  return run(dataOf(event.id));
}
/** The event of a document until the job ends: how it ended, and the seconds before each next try. */
async function carry(id: string, seen: (hours: number) => void = () => {}) {
  const event = await eventOf(id);
  const waits: number[] = [];
  let data = dataOf(event.id);
  at = event.created_at;
  for (;;) {
    seen((at.getTime() - event.created_at.getTime()) / HOUR);
    const { outcome, next, failure } = await run(data);
    if (next === null) return { outcome, failure, waits };
    expect(outcome).toBe('again');
    expect((await eventOf(id)).processed).toBe(false);
    waits.push(next.afterSeconds);
    data = next.data;
    at = new Date(at.getTime() + next.afterSeconds * 1000);
    if (waits.length > 100) throw new Error('the job never ends');
  }
}
const DONE = { outcome: 'done', failure: null, waits: [] };

const auditOf = (id: string, of = us) =>
  sql(
    tenantOf(of),
    `select actor_user_id, actor_staff_id, request_id from (
       select * from tenant.audit_log_v2 union all select * from tenant.audit_log) a
      where object_id = $1 and action = 'invoicing.document.tax_transaction'`,
    [id],
  );

// ---------- the cases ----------

describe('a posted invoice', () => {
  it('is recorded once, and one change keeps the reference', async () => {
    const id = await sale();
    const before = await stored(id);
    const event = await eventOf(id);
    expect(await carry(id)).toEqual(DONE);
    expect(asked).toEqual([{ account: ACCOUNT, reference: id, reverses: false }]);
    await expectSameBooks(id);
    const after = await stored(id);
    expect(after).toEqual({
      ...before,
      version: before.version + 1,
      updated_at: after.updated_at,
      updated_by: after.updated_by,
      tax_transaction_ref: expect.stringMatching(/^tax_fake_/),
    });
    expect(await auditOf(id)).toEqual([
      { actor_user_id: null, actor_staff_id: null, request_id: `${JOB}:${event.id}` },
    ]);
    await expectEventPerVersion(tenantOf(us), id);
    expect((await eventOf(id)).processed).toBe(true);
  });

  it('delivered again: nobody is asked and nothing is written', async () => {
    const id = await sale();
    const event = await eventOf(id);
    await carry(id);
    const kept = await stored(id);
    asked = [];
    between = async () => ({ ok: true, transactionId: 'tax_fake_other' });
    // The same delivery, and the same event as if nothing had marked it done.
    expect(await run(dataOf(event.id))).toMatchObject({ outcome: 'skipped' });
    const { db, tenantId } = us.w.ws;
    const payload = { id } as JsonObject;
    const again = { ...event, topic: TOPIC, createdAt: NOON, payload };
    expect(await recordTax({ db, tenantId, event: again })).toBeUndefined();
    expect(asked).toEqual([]);
    expect(await stored(id)).toEqual(kept);
  });

  it('two deliveries at once: one transaction, one change', async () => {
    const id = await sale();
    const { id: ref } = await eventOf(id);
    let arrived = 0;
    let open = () => {};
    const both = new Promise<void>((resolve) => {
      open = resolve;
    });
    between = async (real) => {
      arrived += 1;
      if (arrived === 2) open();
      await both;
      return real();
    };
    const runs = await Promise.all([run(dataOf(ref)), run(dataOf(ref))]);
    expect(runs.map(({ failure }) => failure)).toEqual([null, null]);
    expect(asked).toHaveLength(2);
    await expectSameBooks(id);
    expect(await auditOf(id)).toHaveLength(1);
  });

  it('an answer that comes after another run stored its own does not replace it', async () => {
    const id = await sale();
    const { id: ref } = await eventOf(id);
    between = async () => {
      between = null;
      await run(dataOf(ref));
      return { ok: true, transactionId: 'tax_fake_late' };
    };
    expect((await run(dataOf(ref))).failure).toBeNull();
    await expectSameBooks(id);
    expect(await auditOf(id)).toHaveLength(1);
  });

  it('the worker dies between the answer and the write: one transaction, stored at the next run', async () => {
    const id = await sale();
    between = async (real) => {
      expect(await real()).toMatchObject({ ok: true });
      throw new Error('the worker died');
    };
    expect((await first(id)).outcome).toBe('failed');
    expect(await refOf(id)).toBeNull();
    expect(await booksOf([id])).toHaveLength(1);
    between = null;
    expect(await carry(id)).toEqual(DONE);
    expect(asked).toHaveLength(2);
    await expectSameBooks(id);
  });

  it('without tax for a buyer who is exempt: the provider was asked, so it is recorded', async () => {
    const { id } = await us.draft({ ...ADDRESS.CA, tax_exempt: true });
    expect((await postUs(us.admin, { id })).refused).toBeNull();
    expect((await stored(id)).tax_total).toBe(0);
    expect((await linesOf(id)).map((line) => line.posted_tax_code)).toEqual(['US_EX']);
    expect(await carry(id)).toEqual(DONE);
    const note = await creditNote(id);
    expect(await carry(note)).toEqual(DONE);
    await expectSameBooks(id, [note]);
  });

  it('an event of a draft, of a document that is not there or was not calculated: nobody is asked', async () => {
    const eu = await swedish();
    const untaxed = await unregistered();
    const draft = await us.draft(ADDRESS.CA);
    // As a restore leaves one whose posting it took back: its invoice is recorded.
    const sold = await sale();
    await carry(sold);
    asked = [];
    const { id: note } = await creditInvoice(us.admin, { id: sold, commandId: newId() }, NOON);
    const { db, tenantId } = us.w.ws;
    const kept = await Promise.all([eu, untaxed].map((id) => stored(id)));
    for (const id of [eu, untaxed, draft.id, note, newId(), 'no id', 7, null]) {
      const payload = { id } as JsonObject;
      const event = { id: newId(), topic: TOPIC, payload, createdAt: NOON };
      expect(await recordTax({ db, tenantId, event })).toBeUndefined();
    }
    expect(asked).toEqual([]);
    expect(await Promise.all([eu, untaxed].map((id) => stored(id)))).toEqual(kept);
  });
});

describe('the day a document was posted', () => {
  /** An invoice of `issued`, posted at `posted` and told at `now`, for a company in `timeZone`. */
  async function told(issued: string, posted: string, now: string, timeZone = 'America/Chicago') {
    const { version } = await getEntityFor(us.w.ctx, us.seller);
    await updateEntity(us.w.ctx, { id: us.seller, expectedVersion: version, patch: { timeZone } });
    try {
      clock.now = new Date(posted);
      const { id } = await us.draft(ADDRESS.CA, [{}], { issue_date: issued });
      const deps = { now: () => new Date(posted) };
      expect((await postUs(us.admin, { id }, deps)).refused).toBeNull();
      clock.now = new Date(now);
      expect(await carry(id)).toEqual(DONE);
      return { id, day: (await booksOf([id]))[0]?.postedOn };
    } finally {
      clock.now = NOON;
    }
  }

  it('is told when the recording comes after the end of the month, in the time zone of the company', async () => {
    // A quarter to midnight in Chicago is the next day in UTC, and the next month.
    expect((await told('2026-06-30', '2026-07-01T04:45:00Z', '2026-07-03T09:00:00Z')).day).toBe(
      '2026-06-30',
    );
    expect((await told('2026-06-30', '2026-07-01T05:15:00Z', '2026-07-03T09:00:00Z')).day).toBe(
      '2026-07-01',
    );
    expect(
      (await told('2026-06-30', '2026-06-30T15:30:00Z', '2026-07-03T09:00:00Z', 'Asia/Tokyo')).day,
    ).toBe('2026-07-01');
  });

  it('a day the provider refuses, before the tax date: recorded on the day of the call', async () => {
    const { id, day } = await told('2026-06-15', '2026-06-10T15:00:00Z', '2026-07-03T09:00:00Z');
    expect(day).toBe('2026-07-03');
    expect(await refOf(id)).toMatch(/^tax_fake_/);
  });

  it('a reversal takes none: the provider counts it on the day it is told', async () => {
    const { id } = await told('2026-06-30', '2026-06-30T15:00:00Z', '2026-07-03T09:00:00Z');
    const note = await creditNote(id);
    clock.now = new Date('2026-08-02T09:00:00Z');
    try {
      expect(await carry(note)).toEqual(DONE);
    } finally {
      clock.now = NOON;
    }
    const books = await booksOf([id, note]);
    expect(books.map((tx) => tx.postedOn)).toEqual(['2026-06-30', '2026-08-02']);
    await expectSameBooks(id, [note]);
  });
});

describe('a credit note', () => {
  it('of everything reverses the whole transaction', async () => {
    const id = await sale([{}, { unit_price: USD(3_333), quantity: 3 }]);
    const note = await creditNote(id);
    expect(await carry(id)).toEqual(DONE);
    expect(await carry(note)).toEqual(DONE);
    expect((await booksOf([note]))[0]?.requested).toBeNull();
    await expectSameBooks(id, [note]);
    await expectEventPerVersion(tenantOf(us), note);
  });

  it('of parts reverses those, each once, in whatever order they come', async () => {
    const id = await sale([{}, { unit_price: USD(3_333), quantity: 3 }]);
    const notes = [
      await creditNote(id, [null, { quantity: 1 }]),
      await creditNote(id, [{ unit_price: USD(2_501) }, { quantity: 1 }]),
      // What is left: every line whole, and still no full reversal.
      await creditNote(id, [{ unit_price: USD(7_499) }, { quantity: 1 }]),
    ];
    expect(await carry(id)).toEqual(DONE);
    for (const note of notes.toReversed()) expect(await carry(note)).toEqual(DONE);
    for (const { requested } of await booksOf(notes)) expect(requested).not.toBeNull();
    await expectSameBooks(id, notes);

    // Every one delivered again changes neither side, also as if nothing had marked it done.
    asked = [];
    const { db, tenantId } = us.w.ws;
    for (const document of [id, ...notes]) {
      expect(await run(dataOf((await eventOf(document)).id))).toMatchObject({ outcome: 'skipped' });
      const payload = { id: document } as JsonObject;
      const event = { id: newId(), topic: TOPIC, payload, createdAt: NOON };
      expect(await recordTax({ db, tenantId, event })).toBeUndefined();
    }
    expect(asked).toEqual([]);
  });

  it('a worker that dies after its answer, and the rest credited meanwhile: the same reversal', async () => {
    const id = await sale();
    await carry(id);
    const one = await creditNote(id, [{ unit_price: USD(4_000) }]);
    between = async (real) => {
      await real();
      throw new Error('the worker died');
    };
    expect((await first(one)).outcome).toBe('failed');
    between = null;
    const two = await creditNote(id, [{ unit_price: USD(6_000) }]);
    expect(await carry(two)).toEqual(DONE);
    expect(await carry(one)).toEqual(DONE);
    await expectSameBooks(id, [one, two]);
  });

  it('before its invoice is recorded: it waits without a call, then both are there', async () => {
    const id = await sale();
    const note = await creditNote(id);
    const { outcome, next } = await first(note);
    expect({ outcome, wait: next?.afterSeconds }).toEqual({ outcome: 'again', wait: 300 });
    expect(asked).toEqual([]);
    expect(await carry(id)).toEqual(DONE);
    expect(await carry(note)).toEqual(DONE);
    await expectSameBooks(id, [note]);
  });

  it('of an invoice that is never recorded: failed after 10 days, and the provider was not asked', async () => {
    const id = await sale();
    const note = await creditNote(id);
    const { id: ref, created_at: posted } = await eventOf(note);
    at = new Date(posted.getTime() + 10 * DAY - 1000);
    expect(await run(dataOf(ref))).toMatchObject({ outcome: 'again', failure: null });
    at = new Date(posted.getTime() + 10 * DAY);
    const failed = { outcome: 'failed', next: null, failure: { code: 'invoice_not_recorded' } };
    expect(await run(dataOf(ref))).toMatchObject(failed);
    expect(asked).toEqual([]);
    expect(await booksOf([id, note])).toEqual([]);
  });
});

it('the company changed its account after the posting: both go to the one of the invoice', async () => {
  const seller = await us.american(['CA']);
  const id = await sale([{}], us, { legal_entity: seller });
  const { version } = (await providerAccount(us.w.ws.db, seller)) as {
    version: number;
  };
  await setProviderAccount(us.w.ctx, {
    legalEntityId: seller,
    accountRef: 'acct_changedLater01',
    expectedVersion: version,
  });
  const note = await creditNote(id, [{ unit_price: USD(1_000) }]);
  expect(await carry(id)).toEqual(DONE);
  expect(await carry(note)).toEqual(DONE);
  expect(asked.map(({ account }) => account)).toEqual([ACCOUNT, ACCOUNT]);
  await expectSameBooks(id, [note]);
});

describe('a provider that does not record it', () => {
  it('an outage of 9 hours: more tries than the queue has, then recorded', async () => {
    const id = await sale();
    const tries: number[] = [];
    const { waits, ...end } = await carry(id, (hours) => {
      tries.push(hours);
      between = hours < 9 ? down : null;
    });
    expect(end).toEqual({ outcome: 'done', failure: null });
    expect(waits.length).toBeGreaterThan(5);
    expect(waits[0]).toBe(300);
    expect(tries.at(-1)).toBeGreaterThanOrEqual(9);
    expect(tries.at(-1)).toBeLessThan(18);
    await expectSameBooks(id);
    expect((await eventOf(id)).processed).toBe(true);
  });

  it('an answer that takes too long is none: the reversal comes again, and is the same one', async () => {
    const id = await sale();
    await carry(id);
    const note = await creditNote(id, [{ unit_price: USD(1_000) }]);
    const { id: ref, created_at: createdAt } = await eventOf(note);
    // The provider does it, and its answer never arrives.
    let answered: Promise<Answer> | undefined;
    between = (real) => {
      answered = real();
      return new Promise(() => {});
    };
    const { db, tenantId } = us.w.ws;
    const event = { id: ref, topic: TOPIC, payload: { id: note } as JsonObject, createdAt };
    const late = (now: Date) => recordTax({ db, tenantId, event }, { now: () => now, askMs: 50 });
    expect(await late(createdAt)).toEqual({ again: { afterSeconds: 300 } });
    await expect(late(new Date(createdAt.getTime() + 10 * DAY))).rejects.toMatchObject({
      code: 'provider_unavailable',
    });
    expect(await answered).toMatchObject({ ok: true });
    expect(await refOf(note)).toBeNull();
    between = null;
    expect(await carry(note)).toEqual(DONE);
    await expectSameBooks(id, [note]);
  });

  it('10 days: failed with its code, and not before', async () => {
    const id = await sale();
    let last = 0;
    const { outcome, failure } = await carry(id, (hours) => {
      last = hours;
      between = down;
    });
    expect({ outcome, code: failure?.code }).toEqual({
      outcome: 'failed',
      code: 'provider_unavailable',
    });
    expect(last).toBeGreaterThanOrEqual(240);
    expect(last).toBeLessThan(246);
    expect(await refOf(id)).toBeNull();
  }, 60_000);

  it('a refusal: failed at once, with nothing of its text', async () => {
    const id = await sale();
    between = refuses;
    const ended = await first(id);
    expect(ended).toMatchObject({ outcome: 'failed', next: null, failure: { code: 'http_400' } });
    expect(JSON.stringify(ended)).not.toMatch(/acct_|Pier/);
    // The runner gets the code as the text too, and nothing else.
    const { db, tenantId } = us.w.ws;
    const { id: event } = await eventOf(id);
    const payload = { id } as JsonObject;
    const posted = { id: event, topic: TOPIC, payload, createdAt: at };
    await expect(recordTax({ db, tenantId, event: posted })).rejects.toMatchObject({
      code: 'http_400',
      message: 'http_400',
    });
  });

  it('a document posted again after a restore of the workspace: refused, never recorded twice', async () => {
    // What the restore leaves with the provider: a transaction of the document as it was posted then.
    const { id } = await us.draft(ADDRESS.CA);
    const [line] = await linesOf(id);
    const { region, city, postal_code: postalCode, address_line1: line1 } = ADDRESS.CA;
    const then = await us.provider.fake.calculate(ACCOUNT, {
      currency: 'USD',
      taxDate: '2026-06-15',
      customer: { line1, city, region, postalCode, country: 'US', exempt: false },
      lines: [
        { reference: line?.id ?? '', amount: 10_000, quantity: '1', taxCode: 'txcd_10000000' },
      ],
    });
    if (!then.ok) throw new Error(then.detail);
    await us.provider.fake.recordTransaction(ACCOUNT, {
      calculationId: then.calculationId,
      reference: id,
    });
    expect((await postUs(us.admin, { id })).refused).toBeNull();
    expect(await carry(id)).toMatchObject({
      outcome: 'failed',
      failure: { code: 'reference_reused' },
    });
    expect(await booksOf([id])).toHaveLength(1);
    expect(await refOf(id)).toBeNull();
  });
});

describe('a document that lacks what the provider needs', () => {
  it.each([
    ['its calculation', 'invoice', 'tax_calculation_ref', 'document_incomplete', 0],
    ['its account', 'invoice', 'tax_account_ref', 'account_missing', 0],
    ['the line it credits', 'line', 'credits_line', 'document_incomplete', 0],
    // Nothing tells of it before the answer is to be stored; the next run gets the same answer.
    ['its transaction', 'invoice', 'tax_transaction_ref', 'error', 1],
  ] as const)(
    'the workspace took the field of %s away: failed, not passed over',
    async (_name, type, key, code, calls) => {
      const id = await sale();
      const note = await creditNote(id);
      if (type === 'line') await carry(id);
      asked = [];
      const { db } = us.w.ws;
      const publish = async (change: (objects: ConfigObject[]) => ConfigObject[]) => {
        const published = await getPublished(db);
        if (!published) throw new Error('nothing is published');
        const doc = published.doc as { objects: ConfigObject[] };
        const actor = { userId: null, staffId: null, requestId: 'test.us-tax.record' };
        await commitVersion(db, actor, {
          source: 'upgrade',
          expectedVersion: published.version,
          pins: published.pins,
          doc: { ...published.doc, objects: change(doc.objects) } as typeof published.doc,
        });
      };
      const field = fieldId(type, key);
      const removed = {
        id: field,
        kind: 'field',
        key,
        rev: 1,
        base: { layer: us.w.ws.pin.templateId, rev: 1 },
        removed: true,
      } as unknown as ConfigObject;
      await publish((objects) => [...objects, removed]);
      try {
        const failed = { outcome: 'failed', failure: { code } };
        if (type === 'invoice') expect(await carry(id)).toMatchObject(failed);
        else expect(await carry(note)).toMatchObject(failed);
      } finally {
        await publish((objects) => objects.filter((o) => o.id !== field));
      }
      expect(asked).toHaveLength(calls);
      // With the field back both follow.
      expect(await carry(id)).toMatchObject({ failure: null });
      expect(await carry(note)).toEqual(DONE);
      await expectSameBooks(id, [note]);
    },
  );
});

// ---------- through the real dispatcher and queue ----------

describe('the job as it is registered', () => {
  const tenant = () => tenantOf(quiet);
  beforeEach(() => {
    quiet.use();
    at = new Date();
  });
  /** Everything due for the workspace; how the runs of this job ended. */
  const work = async () =>
    (await runJobsUntilIdle({ tenantIds: [tenant()] }))
      .filter(({ job }) => job === JOB)
      .map(({ outcome }) => outcome);
  const failures = () =>
    withConn('dispatch', 'tenant', (c) =>
      c.query(
        `delete from jobs.failures where tenant_id = $1::uuid returning job, code, message, attempts`,
        [tenant()],
      ),
    );

  it('on what a posting with a provider`s tax writes; a second registration changes nothing, a first is never left out', () => {
    const mine = () => subscribersOf(TOPIC).filter(({ name }) => name === JOB);
    expect(mine()).toMatchObject([{ queue: 'automation', feature: 'core', account: 'settles' }]);
    expect(subscribersOf('invoicing.document.posted').map(({ name }) => name)).not.toContain(JOB);
    registerInvoicingJobs();
    expect(mine()).toHaveLength(1);
    // The other job of invoicing is known already.
    resetJobs();
    const recalc = { name: 'invoicing.recalc', queue: 'automation', feature: 'invoicing.core' };
    defineJob({ ...recalc, account: 'records', handler: async () => {} } as never);
    registerInvoicingJobs();
    expect(mine()).toEqual([jobByName(JOB)]);
  });

  it('an invoice and its credit note, posted and dispatched', async () => {
    const id = await sale([{}], quiet);
    expect(await work()).toEqual(['done']);
    const note = await creditNote(id, [], quiet);
    expect(await work()).toEqual(['done']);
    await expectSameBooks(id, [note], quiet);
    expect(await work()).toEqual([]);
  });

  it('a document no provider was asked about: posted, and this job is not queued', async () => {
    const ids: string[] = [];
    for (const [id, postIt] of [
      [await swedish(quiet), post],
      [await unregistered(quiet), postUs],
    ] as const) {
      const { id: note } = await creditInvoice(quiet.admin, { id, commandId: newId() }, NOON);
      expect((await postIt(quiet.admin, { id: note })).refused).toBeNull();
      ids.push(id, note);
    }
    for (const id of ids) {
      expect(await eventsOf(id, quiet, 'invoicing.document.posted')).toHaveLength(1);
      expect(await eventsOf(id, quiet)).toEqual([]);
    }
    expect(await work()).toEqual([]);
    expect(asked).toEqual([]);
  });

  it('a draft that waited, posted by `invoicing.tax_retry`: recorded once', async () => {
    const { id } = await quiet.draft(ADDRESS.CA);
    const { db, tenantId } = quiet.w.ws;
    quiet.provider.answer = async () => ({ ok: false, kind: 'unavailable', detail: 'http_503' });
    try {
      const { refused } = await postUs(quiet.admin, { id });
      expect(refused).toMatchObject({ status: 'waiting_tax_provider' });
    } finally {
      quiet.provider.answer = null;
    }
    expect(await eventsOf(id, quiet)).toEqual([]);
    const { signal } = new AbortController();
    const now = () => new Date(NOON.getTime() + 300_000);
    await retryTaxWaits({ db, tenantId, signal }, { adapter: null, now });
    const { status, legal_entity_id: legalEntityId } = await stored(id, quiet);
    expect(status).toBe('posted');
    expect((await eventsOf(id, quiet)).map(({ payload }) => payload)).toEqual([
      { typeId: TYPES.invoice, id, kind: 'invoice', legalEntityId },
    ]);
    expect(await work()).toEqual(['done']);
    expect(asked).toHaveLength(1);
    await expectSameBooks(id, [], quiet);
  });

  it.each(['finance.tax_provider', 'invoicing.core'])(
    '%s switched off between the posting and the job: still recorded',
    async (feature) => {
      const id = await sale([{}], quiet);
      await overrideFeatures(tenant(), { [feature]: false });
      try {
        expect(await work()).toEqual(['done']);
      } finally {
        await overrideFeatures(tenant(), { [feature]: true });
      }
      await expectSameBooks(id, [], quiet);
    },
  );

  const overdue = (days: number | null) =>
    withConn('migrator', 'platform', (c) =>
      c.query(
        `insert into platform.tenant_billing (tenant_id, past_due_since) values ($1::uuid, $2)
         on conflict (tenant_id) do update set past_due_since = excluded.past_due_since, updated_at = now()`,
        [tenant(), days === null ? null : new Date(Date.now() - days * DAY)],
      ),
    );
  it.each([
    ['restricted', 20],
    ['shut', 40],
  ])('the account is %s between the posting and the job: still recorded', async (stage, days) => {
    const id = await sale([{}], quiet);
    await overdue(days);
    try {
      expect((await platformApi().billing_state(tenant())).stage).toBe(stage);
      expect(await work()).toEqual(['done']);
    } finally {
      await overdue(null);
    }
    await expectSameBooks(id, [], quiet);
  });

  it('the workspace is closed right after the posting: still recorded, until its rows go', async () => {
    const id = await sale([{}], quiet);
    const note = await creditNote(id, [], quiet);
    const late = await sale([{}], quiet);
    const { id: event } = await eventOf(late, quiet);
    await setStatus(tenant(), 'closed');
    try {
      await run(dataOf((await eventOf(id, quiet)).id, quiet));
      await run(dataOf((await eventOf(note, quiet)).id, quiet));
      await expectSameBooks(id, [note], quiet);
      asked = [];
      await plantDeletion(tenant(), 'running', LINE);
      expect(await run(dataOf(event, quiet))).toMatchObject({ outcome: 'skipped', failure: null });
      expect(asked).toEqual([]);
      await dropDeletions(tenant());
      // The deletion was taken back: the event is still open, and the real queue brings it.
      expect(await work()).toContain('done');
      await expectSameBooks(late, [], quiet);
    } finally {
      await dropDeletions(tenant());
      await setStatus(tenant(), 'active');
    }
  });

  it('a refused document: 5 calls, one failed job with the code, and a retry of it records', async () => {
    const id = await sale([{}], quiet);
    between = refuses;
    expect(await work()).toEqual(Array(5).fill('failed'));
    expect(asked).toHaveLength(5);
    expect(await failures()).toMatchObject([{ job: JOB, code: 'http_400', attempts: 5 }]);
    // Failed for good: it stays open in the outbox, and nothing starts it by itself.
    expect(await eventOf(id, quiet)).toMatchObject({ processed: false, attempts: 10 });
    expect(await work()).toEqual([]);
    between = null;
    expect(await run(dataOf((await eventOf(id, quiet)).id, quiet))).toMatchObject({
      outcome: 'done',
    });
    await expectSameBooks(id, [], quiet);
  });

  it('no answer: one try, and the next one is queued, not failed', async () => {
    const id = await sale([{}], quiet);
    between = down;
    expect(await work()).toEqual(['again']);
    expect(asked).toHaveLength(1);
    expect(await failures()).toEqual([]);
    expect(await eventOf(id, quiet)).toMatchObject({ processed: false, attempts: 0 });
  });

  it('an event that names no document of the workspace: nothing is asked', async () => {
    const other = await sale();
    const actor = { userId: null, staffId: null, requestId: 'test.us-tax.record' };
    await commitChange(quiet.w.ws.db, {
      actor,
      action: 'test.posted',
      object: { kind: 'record', id: other },
      authorize: async () => {},
      validate: async () => {},
      apply: async () => null,
      audit: () => ({}),
      events: () => [{ topic: TOPIC, payload: { id: other } }],
    });
    expect(await work()).toContain('done');
    expect(asked).toEqual([]);
    expect(await refOf(other)).toBeNull();
  });
});
