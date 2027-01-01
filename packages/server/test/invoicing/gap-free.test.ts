// Gap-free numbers under load (step T15IS07, Q15.65; design part 15, D8; logged as KINV3): 200
// drafts of one company and year are posted at once through the procedure, and 20 of them are
// refused, before the number is taken and after it. The other 180 get the numbers 1 to 180.
import { AsyncLocalStorage } from 'node:async_hooks';
import { ValidationError } from '@erp/db';
import { newId } from '@erp/db/id';
import { withConn } from '@erp/db/testing';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { lockPeriod } from '../../src/finance/periods.ts';
import { usePostingFaultForTests } from '../../src/invoicing/post.ts';
import { testApp } from '../../src/testing.ts';
import {
  type DocumentMaker,
  documentMaker,
  type InvoicingWorkspace,
  invoicingWorkspace,
  memberOf,
  postByCall,
  SEK,
  sql,
  templateRole,
} from './support.ts';

const COUNT = 200;
/** Every tenth is refused, by these causes in turn; the last two after the number was taken. */
const CAUSES = [
  'closed period',
  'no price',
  'stale version',
  'no right',
  'fault',
  'cut off',
] as const;
type Cause = (typeof CAUSES)[number];
const CLOSED = '2026-01-31';
/** The path of an issue of one line: the line by its id. */
const A_LINE = /^lines\.[0-9a-f-]{36}$/;

let w: InvoicingWorkspace;
let to: DocumentMaker;
let tenantId = '';
/** The company of the 200, and one beside it that must not notice. */
let seller = '';
let beside = '';

beforeAll(async () => {
  w = await invoicingWorkspace();
  tenantId = w.ws.tenantId;
  to = documentMaker(w, await memberOf(w, templateRole('admin')));
  seller = await to.sweden();
  beside = await to.sweden();
  await lockPeriod(
    { db: w.ws.db, actor: w.ctx.actor },
    { legalEntityId: seller, area: 'sales', through: CLOSED },
  );
}, 120_000);
afterAll(() => usePostingFaultForTests(null));

const draftOf = async (cause: Cause | null, legalEntity = seller): Promise<string> => {
  const header = {
    legal_entity: legalEntity,
    buyer_name: 'Kim Berg',
    ...(cause === 'closed period' ? { issue_date: CLOSED } : {}),
  };
  const { id } = await to.draft(header);
  if (cause === 'no price') {
    // The template asks for a price, so it is taken away beneath the store.
    const text = `update tenant.rt_invoice_line set unit_price = null, unit_price_currency = null
                   where invoice_id = $1::uuid returning id`;
    expect(await sql(tenantId, text, [id], true)).toHaveLength(1);
  }
  return id;
};
/**
 * What is stored of `ids`, in their order, by one question: each question has a connection of its
 * own, and 200 at once are more than the server takes from all test files together.
 */
const storedOf = async (ids: string[]) => {
  const rows = await sql<{ id: string; version: string; status: string; number: string | null }>(
    tenantId,
    `select r.id::text as id, r.version::text as version, r.status, r.number
       from tenant.rt_invoice r where r.id = any($1::uuid[])`,
    [ids],
  );
  const byId = new Map(rows.map((row) => [row.id, row]));
  return ids.map((id) => {
    const row = byId.get(id);
    if (!row) throw new Error(`no invoice ${id}`);
    return row;
  });
};
const callsOf = async (drafts: { id: string; cause: Cause | null }[]) => {
  const stored = await storedOf(drafts.map(({ id }) => id));
  return drafts.map(({ id, cause }, i) => ({ cause, send: sendOf(id, cause, stored[i]?.version) }));
};
const call = async (id: string) => {
  const [stored] = await storedOf([id]);
  return sendOf(id, null, stored?.version);
};
const sendOf = (id: string, cause: Cause | null, version: string | undefined) => {
  const member = cause === 'no right' ? w.ws.members.sales : w.ws.members.admin;
  return () =>
    postByCall(tenantId, testApp().as(member.session, w.ws.host), {
      id,
      commandId: newId(),
      expectedVersion: Number(version) + (cause === 'stale version' ? 1 : 0),
    } as { id: string });
};
/** The numbers of posted invoices; a draft has none, or it is shown here. */
const numbersOf = async (ids: string[]) =>
  (await storedOf(ids)).map(({ number, status }) => {
    if (status !== 'draft') return number;
    return number === null ? null : `draft with ${number}`;
  });
const nth = (n: number) => `INV-2026-${String(n).padStart(6, '0')}`;
/** The next number of the scope of each company that has one. */
const counters = async () => {
  const rows = await sql<{ scope: string; next: string }>(
    tenantId,
    'select scope, next_value::text as next from tenant.record_counter_scopes',
    [],
  );
  const of = (entity: string) =>
    rows.filter((row) => row.scope.includes(entity)).map((row) => Number(row.next));
  return { seller: of(seller), beside: of(beside) };
};

describe('200 postings of one company at once, 20 of them refused', () => {
  it('leave 180 numbers without a gap, and the refused ones take the next', async () => {
    const first = await draftOf(null, beside);
    expect((await (await call(first))()).status).toBe(200);
    const made: { id: string; cause: Cause | null }[] = [];
    for (let i = 0; i < COUNT; i += 10) {
      const causes = Array.from({ length: 10 }, (_, k) =>
        k === 9 ? (CAUSES[(i / 10) % CAUSES.length] as Cause) : null,
      );
      made.push(
        ...(await Promise.all(causes.map(async (cause) => ({ id: await draftOf(cause), cause })))),
      );
    }
    const refused = made.filter(({ cause }) => cause !== null);
    expect(refused).toHaveLength(20);
    expect(await counters()).toEqual({ seller: [], beside: [2] });

    // Which posting runs is known by its own context; the number it took is on the counter by then.
    const running = new AsyncLocalStorage<Cause | null>();
    const lost: { cause: Cause; n: number }[] = [];
    const cuts: Promise<unknown>[] = [];
    usePostingFaultForTests(async (tx) => {
      const cause = running.getStore() ?? null;
      if (cause === null) return;
      const rows = await tx.query<{ next: string }>(
        'select next_value::text as next from tenant.record_counter_scopes where scope like $1',
        [`%${seller}%`],
      );
      // Noted before the connection is ended: the call answers as soon as the driver sees the end,
      // which can be before the server has told this function of it.
      lost.push({ cause, n: Number(rows[0]?.next) - 1 });
      if (cause === 'cut off') {
        const [own] = await tx.query<{ pid: number }>('select pg_backend_pid() as pid');
        // Only the posting's own role may end it. Waits until the backend is gone; the next
        // statement of the posting finds out.
        const cut = withConn('client', 'tenant', (c) =>
          c.query('select pg_terminate_backend($1::int, 10000) as ended', [Number(own?.pid)]),
        );
        cuts.push(cut);
        await cut;
      }
      if (cause === 'fault') throw new ValidationError([{ path: 'id', code: 'planted' }]);
    });
    const calls = await callsOf(made);
    const answers = await Promise.all(calls.map(({ cause, send }) => running.run(cause, send)));
    usePostingFaultForTests(null);

    const said = (cause: Cause | null) =>
      new Set(
        answers.flatMap(({ status, data }, i) => {
          if (made[i]?.cause !== cause) return [];
          if (status === 200) return ['200'];
          const { code, data: detail } = (data ?? {}) as {
            code?: string;
            data?: { reason?: string; issues?: { path: string; code: string }[] };
          };
          const issues = detail?.issues
            ?.map((x) => `${x.path.replace(A_LINE, 'lines.*')}: ${x.code}`)
            .join();
          return [[status, code, detail?.reason ?? issues].filter(Boolean).join(' ')];
        }),
      );
    expect(said(null)).toEqual(new Set(['200']));
    expect(said('closed period')).toEqual(new Set(['422 VALIDATION issue_date: period_locked']));
    expect(said('no price')).toEqual(new Set(['422 VALIDATION lines.*: required']));
    expect(said('stale version')).toEqual(new Set(['409 CONFLICT stale_version']));
    expect(said('no right')).toEqual(new Set(['403 FORBIDDEN']));
    expect(said('fault')).toEqual(new Set(['422 VALIDATION id: planted']));
    // A connection lost inside a started transaction is a 500 by the platform's rule (design part
    // 31, 2.10): nobody can say to the caller that trying again is safe. No other answer is one.
    expect(said('cut off')).toEqual(new Set(['500 INTERNAL_SERVER_ERROR']));
    // Asked here and not in the posting, whose answer is given by then: each was really ended.
    expect(await Promise.all(cuts)).toEqual(Array.from({ length: 3 }, () => [{ ended: true }]));
    // Six had taken a number, three by each cause.
    expect(lost.map(({ cause }) => cause).sort()).toEqual([
      ...Array.from({ length: 3 }, () => 'cut off'),
      ...Array.from({ length: 3 }, () => 'fault'),
    ]);

    const numbers = await numbersOf(made.map(({ id }) => id));
    const given = numbers.filter((n) => n !== null).map(String);
    expect(given.sort()).toEqual(Array.from({ length: 180 }, (_, i) => nth(i + 1)));
    expect(made.filter((_, i) => numbers[i] === null)).toEqual(refused);
    expect(await counters()).toEqual({ seller: [181], beside: [2] });

    // One refused after its number was taken, one before: each takes the next number later.
    const again = async (cause: Cause) => {
      const id = String(refused.find((x) => x.cause === cause)?.id);
      if (cause === 'no price') {
        const [line] = await sql<{ id: string }>(
          tenantId,
          'select id::text as id from tenant.rt_invoice_line where invoice_id = $1::uuid',
          [id],
        );
        await to.change('line', String(line?.id), { unit_price: SEK(100) });
      }
      expect((await (await call(id))()).status).toBe(200);
      return (await numbersOf([id]))[0];
    };
    expect(await again('cut off')).toBe(nth(181));
    // A later posting got every number that was lost: 181 when none of the 200 came after it.
    expect([...given, nth(181)]).toEqual(expect.arrayContaining(lost.map(({ n }) => nth(n))));
    expect(await again('fault')).toBe(nth(182));
    expect(await again('no price')).toBe(nth(183));
    expect(await counters()).toEqual({ seller: [184], beside: [2] });
  }, 180_000);
});
