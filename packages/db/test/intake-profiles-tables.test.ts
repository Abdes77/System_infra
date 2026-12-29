// The shelf of learned import profiles (TIMPL1S03, docs/design/part-40-changes.md L7, L9 and
// section 7): the two tables and the four functions of platform migrations 4030 to 4034, called as
// erp_client, and the same limits asked by the table checks as the migrator. What one workspace
// can reach of another is `packages/server/test/isolation/intake-profiles.test.ts`; the helpers
// are those of the staff half. Two calls that meet are made to by a lock and `pg_blocking_pids`,
// never by time.
import { afterAll, describe, expect, it } from 'vitest';
import { readLearnedBody } from '../../server/src/intake/learned/format.ts';
import { edgeBody } from '../../server/test/intake/learned/wrong-bodies.ts';
import { OFFERS_PAGE } from '../../server-admin/src/procedures/intake-profiles.ts';
import {
  asClient,
  asMigrator,
  bodyWith,
  forget,
  letters,
  meetAt,
  newSignature,
  OFFERS,
  offerRow,
  PROFILES,
  plantedWord,
  plantProfile,
  profilesWith,
  refusalOf,
  rowsHolding,
  rowText,
  withdraw,
} from '../../server-admin/test/intake-profiles/support.ts';
import { type Json, PlatformApiError } from '../src/contract.ts';
import { newId } from '../src/id.ts';
import { platformApi } from '../src/platform-api.ts';
import { createTestTenant, pollUntil, withConn } from '../src/testing.ts';

const CHECK = '23514';
const RUN = letters();
const NAME = `Known system ${RUN}`;
const tenantIds: string[] = [];
afterAll(() => forget(tenantIds, RUN));

async function workspace(): Promise<string> {
  const { tenantId } = await createTestTenant();
  tenantIds.push(tenantId);
  return tenantId;
}

interface Offer {
  tenantId: string;
  id: string;
  by: string;
  signatures: unknown;
  body: unknown;
  unfamiliar: unknown;
}
const draft = (tenantId: string, over: Partial<Offer> = {}): Offer => {
  const signature = newSignature();
  return {
    tenantId,
    id: newId(),
    by: newId(),
    signatures: [signature],
    body: bodyWith('badge no', signature),
    unfamiliar: ['badge no'],
    ...over,
  };
};
const OFFER = `select platform_api.intake_profile_offer(
  $1::uuid, $2::uuid, $3::uuid, $4::text[], $5::text::jsonb, $6::text[]) as answer`;
const argsOf = (o: Offer) => [
  o.tenantId,
  o.id,
  o.by,
  o.signatures,
  JSON.stringify(o.body),
  o.unfamiliar,
];
const send = async (o: Offer) => {
  await asClient(OFFER, argsOf(o));
  return o;
};
const offersOf = (tenantId: string) =>
  asClient('select * from platform_api.intake_profile_offers_of($1::uuid)', [tenantId]);
const bySignature = (signatures: string[]) =>
  asClient('select * from platform_api.intake_profiles_by_signature($1::text[])', [signatures]);
/** `taken`, or the message of the function's refusal. */
const sent = async (o: Offer) => (await refusalOf(send(o)))?.message ?? 'taken';

/**
 * Writes a row as the migrator, past every function; `body` is JSON text, or null for none.
 * `taken`, or the SQLSTATE.
 */
async function planted(table: string, row: Record<string, unknown>): Promise<string> {
  const refusal = await refusalOf(
    asMigrator(
      `insert into ${table} (${Object.keys(row).join(', ')})
       values (${Object.keys(row)
         .map((_, i) => `$${i + 1}`)
         .join(', ')})`,
      Object.values(row),
    ),
  );
  return refusal?.code ?? 'taken';
}
const offerRowOf = (o: Offer, over: Record<string, unknown> = {}) => ({
  id: o.id,
  tenant_id: o.tenantId,
  offered_by: o.by,
  state: 'offered',
  signatures: o.signatures,
  body: JSON.stringify(o.body),
  unfamiliar: o.unfamiliar,
  ...over,
});

/** `count` open offers, or remembered withdrawals, of a tenant, planted at once. */
const fill = (tenantId: string, count: number, kind: 'open' | 'remembered') =>
  asMigrator(
    `insert into ${OFFERS} (id, tenant_id, offered_by, state, signatures, body)
     select gen_random_uuid(), $1::uuid,
            case when $3 then gen_random_uuid() end,
            case when $3 then 'offered' else 'withdrawn' end,
            case when $3 then array[repeat('a', 64)] else '{}' end,
            case when $3 then '{"version": 1}'::jsonb end
       from generate_series(1, $2::int)`,
    [tenantId, count, kind === 'open'],
  );
const countOf = async (tenantId: string, state: string) =>
  (
    await asMigrator(
      `select count(*)::int as n from ${OFFERS} where tenant_id = $1::uuid and state = $2`,
      [tenantId, state],
    )
  )[0]?.n;

/**
 * Sends `held` in a transaction that stays open, starts `second`, waits until a session is blocked
 * by that transaction, commits, and gives the answer of `second`.
 */
async function whileUncommitted<T>(held: Offer, second: () => Promise<T>): Promise<T> {
  return withConn('client', 'platform', async (c) => {
    await c.query('begin');
    const [me] = await c.query<{ pid: number }>('select pg_backend_pid() as pid');
    await c.query(OFFER, argsOf(held));
    const call = second();
    let ended = false;
    const end = () => {
      ended = true;
    };
    call.then(end, end);
    await pollUntil(async () => {
      const over = ended;
      const [waits] = await asMigrator(
        `select 1 as one from pg_catalog.pg_locks l
          where not l.granted and $1::int = any(pg_catalog.pg_blocking_pids(l.pid)) limit 1`,
        [me?.pid],
      );
      if (!waits && over) throw new Error('the second call ended without waiting for the first');
      return waits;
    });
    await c.query('commit');
    return call;
  });
}

describe('what a profile is', () => {
  it('names no tenant: no column, constraint, index or comment of the table, and no foreign key', async () => {
    const said = await asMigrator(
      `with t as (select $1::regclass as oid)
       select 'column' as kind, a.attname::text as text from pg_attribute a, t
        where a.attrelid = t.oid and a.attnum > 0
       union all
       select 'constraint', c.conname || ' ' || pg_get_constraintdef(c.oid) from pg_constraint c, t
        where c.conrelid = t.oid
       union all
       select 'index', pg_get_indexdef(i.indexrelid) from pg_index i, t where i.indrelid = t.oid
       union all
       select 'comment', d.description from pg_description d, t
        where d.objoid = t.oid and d.classoid = 'pg_class'::regclass`,
      [PROFILES],
    );
    const kinds = said.map((r) => r.kind);
    expect(kinds.filter((k) => k === 'column')).toHaveLength(9);
    expect(kinds).toContain('constraint');
    expect(kinds).toContain('index');
    expect(said.filter((r) => /tenant|workspace/i.test(String(r.text)))).toEqual([]);
    expect(
      await asMigrator(
        `select conname from pg_constraint where conrelid = $1::regclass and contype = 'f'`,
        [PROFILES],
      ),
    ).toEqual([]);
  });

  it('is answered best match first, then newest, and 21 of them give 20', async () => {
    const [s1, s2] = [newSignature(), newSignature()];
    await asMigrator(
      `insert into ${PROFILES} (id, name, state, signatures, body, published_at)
       select gen_random_uuid(), $1 || ' ' || n, 'published',
              case when n = 5 then array[$2, $3] else array[$2] end, '{"version": 1}'::jsonb,
              now() - n * interval '1 day'
         from generate_series(1, 21) n`,
      [NAME, s1, s2],
    );
    const names = (rows: Record<string, unknown>[]) =>
      rows.map((r) => Number(String(r.name).split(' ').at(-1)));
    const first20 = Array.from({ length: 20 }, (_, i) => i + 1);
    expect(names(await bySignature([s1]))).toEqual(first20);
    expect(names(await bySignature([s2, s1]))).toEqual([5, ...first20.filter((n) => n !== 5)]);
    expect(await bySignature([])).toEqual([]);
  });
});

/** Values of an offer at a limit (`taken`) and one beyond it. */
const signatures = (n: number) => Array.from({ length: n }, newSignature);
const headers = (n: number) => Array.from({ length: n }, (_, i) => `header ${i}`);
const EDGES: Record<string, Partial<Offer>> = {
  'one signature': { signatures: signatures(1) },
  '20 signatures': { signatures: signatures(20) },
  'no unfamiliar header': { unfamiliar: [] },
  '2,000 headers': { unfamiliar: headers(2_000) },
  'a header of 1 character': { unfamiliar: ['x'] },
  'a header of 60 characters': { unfamiliar: ['ö'.repeat(60)] },
  'an empty object': { body: {} },
};
const BEYOND: Record<string, Partial<Offer>> = {
  'no signature': { signatures: [] },
  '21 signatures': { signatures: signatures(21) },
  'a signature of 63 characters': { signatures: ['a'.repeat(63)] },
  'a signature of 65 characters': { signatures: ['a'.repeat(65)] },
  'a signature in capitals': { signatures: ['A'.repeat(64)] },
  'a signature with a g': { signatures: [`${'a'.repeat(63)}g`] },
  'a signature and a line end': { signatures: [`${'a'.repeat(64)}\n`] },
  'a signature twice': { signatures: ['a'.repeat(64), 'a'.repeat(64)] },
  'a null signature': { signatures: ['a'.repeat(64), null] },
  'signatures in two dimensions': { signatures: signatures(2).map((s) => [s]) },
  '2,001 headers': { unfamiliar: headers(2_001) },
  'an empty header': { unfamiliar: ['x', ''] },
  'a header of 61 characters': { unfamiliar: ['x'.repeat(61)] },
  'a null header': { unfamiliar: ['x', null] },
  'headers in two dimensions': { unfamiliar: [['x'], ['y']] },
  'an array for a body': { body: [1] },
  'a text for a body': { body: 'x' },
  'a JSON null for a body': { body: null },
};

describe('the limits', () => {
  it('refused: by the function, one beyond each limit; at the limit it is taken', async () => {
    const tenantId = await workspace();
    for (const [label, over] of Object.entries(EDGES)) {
      expect(await sent(draft(tenantId, over)), label).toBe('taken');
    }
    for (const [label, over] of Object.entries(BEYOND)) {
      expect(await sent(draft(tenantId, over)), label).toBe('INVALID_OFFER');
    }
    expect(await countOf(tenantId, 'offered')).toBe(Object.keys(EDGES).length);
    expect(await sent(draft(newId()))).toBe('TENANT_NOT_FOUND');
  });

  it('refused: by the checks of the table of offers, the same, and what no function writes', async () => {
    const tenantId = await workspace();
    const plant = (over: Partial<Offer>, row: Record<string, unknown> = {}) =>
      planted(OFFERS, offerRowOf(draft(tenantId, over), row));
    for (const [label, over] of Object.entries(EDGES)) {
      expect(await plant(over), label).toBe('taken');
    }
    for (const [label, over] of Object.entries(BEYOND)) {
      expect(await plant(over), label).toBe(CHECK);
    }
    const gone = { body: null, unfamiliar: [] };
    for (const [label, row, wanted] of [
      ['an unknown state', { state: 'open' }, CHECK],
      ['published, with its text', { state: 'published', profile_id: newId() }, 'taken'],
      ['rejected, with its text', { state: 'rejected' }, CHECK],
      ['withdrawn, with its text', { state: 'withdrawn' }, CHECK],
      ['withdrawn, with its headers', { state: 'withdrawn', body: null }, CHECK],
      ['withdrawn', { state: 'withdrawn', ...gone }, 'taken'],
      ['open, without a text', { ...gone }, CHECK],
      ['published, without a text', { state: 'published', ...gone }, CHECK],
      ['each reason', { state: 'rejected', reason: 'looks_like_data', ...gone }, 'taken'],
      ['an unknown reason', { state: 'rejected', reason: 'other', ...gone }, CHECK],
      ['nobody offered it, and it is open', { offered_by: null }, CHECK],
      [
        'a remembered withdrawal with a signature',
        { state: 'withdrawn', offered_by: null, ...gone },
        CHECK,
      ],
      [
        'a remembered withdrawal',
        { state: 'withdrawn', offered_by: null, signatures: [], ...gone },
        'taken',
      ],
      ['withdrawn, without a signature', { state: 'withdrawn', signatures: [], ...gone }, CHECK],
    ] as const) {
      expect(await plant({}, row), label).toBe(wanted);
    }
  });

  it('refused: by the checks of the table of profiles', async () => {
    const plant = (row: Record<string, unknown>) =>
      planted(PROFILES, {
        id: newId(),
        name: NAME,
        state: 'published',
        signatures: signatures(1),
        body: '{"version": 1}',
        ...row,
      });
    const long = (n: number) => NAME.padEnd(n, 'x');
    for (const [label, row, wanted] of [
      ['as it is', {}, 'taken'],
      ['an empty name', { name: '' }, CHECK],
      ['a name of 80 characters', { name: long(80) }, 'taken'],
      ['a name of 81 characters', { name: long(81) }, CHECK],
      ['version 0', { version: 0 }, CHECK],
      ['an unknown state', { state: 'offered' }, CHECK],
      ['retired, with its text', { state: 'retired' }, 'taken'],
      ['retired, without', { state: 'retired', body: null }, CHECK],
      ['withdrawn, with its text', { state: 'withdrawn' }, CHECK],
      ['withdrawn', { state: 'withdrawn', body: null }, 'taken'],
      ['published, without a text', { body: null }, CHECK],
      ['an array for a body', { body: '[1]' }, CHECK],
      ['20 signatures', { signatures: signatures(20) }, 'taken'],
      ['21 signatures', { signatures: signatures(21) }, CHECK],
      ['no signature', { signatures: [] }, CHECK],
      ['a null signature', { signatures: [newSignature(), null] }, CHECK],
      ['a signature of 63 characters', { signatures: ['a'.repeat(63)] }, CHECK],
    ] as const) {
      expect(await plant(row), label).toBe(wanted);
    }
  });

  it('refused: the 51st open offer, until one is withdrawn', async () => {
    const [tenantId, other] = [await workspace(), await workspace()];
    await fill(tenantId, 49, 'open');
    const last = await send(draft(tenantId));
    const more = draft(tenantId);
    expect(await sent(more)).toBe('TOO_MANY_OFFERS');
    // An offer that is there already is no new one, and another workspace has its own places.
    expect(await sent(last)).toBe('taken');
    expect(await sent(draft(other))).toBe('taken');
    await withdraw(tenantId, last.id);
    expect(await sent(more)).toBe('taken');
    expect(await countOf(tenantId, 'offered')).toBe(50);
  });

  it('refused: one of two offers that come at once when 49 are open', async () => {
    const tenantId = await workspace();
    await fill(tenantId, 49, 'open');
    expect(await whileUncommitted(draft(tenantId), () => sent(draft(tenantId)))).toBe(
      'TOO_MANY_OFFERS',
    );
    expect(await countOf(tenantId, 'offered')).toBe(50);
  });

  it('refused: the 201st withdrawal of an offer nobody has', async () => {
    const tenantId = await workspace();
    await fill(tenantId, 199, 'remembered');
    const last = newId();
    await withdraw(tenantId, last);
    expect((await refusalOf(withdraw(tenantId, newId())))?.message).toBe('TOO_MANY_OFFERS');
    // One that is remembered already is no new one, and an offer that is there can still go.
    await withdraw(tenantId, last);
    const open = await send(draft(tenantId));
    await withdraw(tenantId, open.id);
    expect(await offerRow(open.id)).toMatchObject({ state: 'withdrawn', body: null });
    expect(await countOf(tenantId, 'withdrawn')).toBe(201);
    expect((await offersOf(tenantId)).map((r) => r.id)).toEqual([open.id]);
  });
});

describe('a search by signature', () => {
  it('beyond 20 signatures, or with one that is none, it finds nothing', async () => {
    const good = newSignature();
    const id = await plantProfile({ name: NAME, signatures: [good], body: { version: 1 } });
    const found = async (asked: unknown[]) =>
      (
        await asClient('select * from platform_api.intake_profiles_by_signature($1::text[])', [
          asked,
        ])
      ).map((r) => r.id);
    expect(await found([good, ...signatures(19)])).toEqual([id]);
    // Two sheets of one shape have one signature: twice is no fault.
    expect(await found([good, good])).toEqual([id]);
    for (const [label, asked] of [
      ['21 signatures', [good, ...signatures(20)]],
      ['one signature 21 times', Array.from({ length: 21 }, () => good)],
      ['100,000 signatures', Array.from({ length: 100_000 }, () => good)],
      ['one of 63 characters', [good, 'a'.repeat(63)]],
      ['one of 65 characters', [good, 'a'.repeat(65)]],
      ['one of a million characters', [good, 'a'.repeat(1_000_000)]],
      ['one in capitals', [good, 'A'.repeat(64)]],
      ['one and a line end', [good, `${good}\n`]],
      ['a null', [good, null]],
    ] as const) {
      expect(await found([...asked]), label).toEqual([]);
    }
  });
});

describe('the shelf stays small and quick', () => {
  /** Offers of a tenant that are no longer open, planted at once. */
  const past = (tenantId: string, count: number) =>
    asMigrator(
      `insert into ${OFFERS} (id, tenant_id, offered_by, state, signatures)
       select gen_random_uuid(), $1::uuid, gen_random_uuid(),
              case when n % 2 = 0 then 'withdrawn' else 'rejected' end, array[repeat('a', 64)]
         from generate_series(1, $2::int) as n`,
      [tenantId, count],
    );

  it('refused: the 1,001st offer a workspace ever made, however many it took back', async () => {
    const [tenantId, other] = [await workspace(), await workspace()];
    await fill(tenantId, 5, 'remembered');
    await past(tenantId, 999);
    const last = await send(draft(tenantId));
    await withdraw(tenantId, last.id);
    const more = draft(tenantId);
    expect(await sent(more)).toBe('TOO_MANY_OFFERS');
    expect(await offerRow(more.id)).toBeUndefined();
    // What is there is no new offer, can still be withdrawn, and another workspace is not touched.
    expect(await sent(last)).toBe('taken');
    expect(await sent(draft(other))).toBe('taken');
    expect(await offersOf(tenantId)).toHaveLength(1000);
  });

  it('a withdrawal finds the offers behind a profile by an index, not by reading the table', async () => {
    const plan = await withConn('migrator', 'platform', async (c) => {
      await c.query('begin');
      // The test table is small, so the planner would read it whole when it may.
      await c.query('set local enable_seqscan = off');
      const rows = await c.query(
        `explain select 1 from ${OFFERS} o where o.profile_id = '${newId()}' and o.state = 'published'`,
      );
      await c.query('rollback');
      return JSON.stringify(rows);
    });
    expect(plan).toContain('intake_profile_offers_profile_idx');
  });

  it('the list of offers of staff is read in its order by an index, on the first page and on a later one', async () => {
    const tenantId = await workspace();
    // Enough offers, seen by this transaction alone, that the planner is left to choose for itself.
    const plans = await withConn('migrator', 'platform', async (c) => {
      await c.query('begin');
      await c.query(
        `insert into ${OFFERS} (id, tenant_id, offered_by, offered_at, state, signatures, body)
         select gen_random_uuid(), $1::uuid, gen_random_uuid(), now() - n * interval '1 minute',
                case when n % 4 = 0 then 'offered' else 'withdrawn' end, array[repeat('a', 64)],
                case when n % 4 = 0 then '{"version": 1}'::jsonb end
           from generate_series(1, 8000) as n`,
        [tenantId],
      );
      await c.query(`analyze ${OFFERS}`);
      await c.query('set local plan_cache_mode = force_custom_plan');
      const plan = async (at: string | null, id: string | null) =>
        (await c.query(`explain ${OFFERS_PAGE}`, ['offered', at, id, 51]))
          .map((r) => String(r['QUERY PLAN']))
          .join('\n');
      const both = [
        await plan(null, null),
        await plan(new Date(Date.now() - 86_400_000).toISOString(), newId()),
      ];
      await c.query('rollback');
      return both;
    });
    for (const plan of plans) {
      expect(plan).toContain('Index Scan using intake_profile_offers_state_idx');
      expect(plan).toMatch(/Index Cond: \(+state = 'offered'/);
      // The index holds the order of the list, so a page is read and nothing is sorted.
      expect(plan).not.toContain('Sort');
    }
  });
});

describe('the same offer twice', () => {
  it('same id: sent again, with another text too, it changes nothing', async () => {
    const tenantId = await workspace();
    const offer = await send(draft(tenantId));
    const before = await rowText(OFFERS, offer.id);
    await send(offer);
    await send({ ...draft(tenantId), id: offer.id });
    expect(await rowText(OFFERS, offer.id)).toBe(before);
    expect(await countOf(tenantId, 'offered')).toBe(1);
  });

  it('same id: from another workspace while the first is not committed, it waits, says nothing and changes nothing', async () => {
    const [a, b] = [await workspace(), await workspace()];
    const ofA = draft(a);
    const word = plantedWord();
    const ofB = { ...draft(b, { unfamiliar: [word] }), id: ofA.id };
    expect(await whileUncommitted(ofA, () => sent(ofB))).toBe('taken');
    expect(await offersOf(b)).toEqual([]);
    expect(await rowsHolding(word)).toEqual([]);
    expect(await offersOf(a)).toMatchObject([
      { id: ofA.id, state: 'offered', offered_by: ofA.by, body: ofA.body },
    ]);
  });
});

describe('a withdrawal and its offer in the other order', () => {
  it('withdrawn first: an offer that comes after its withdrawal is not taken', async () => {
    const tenantId = await workspace();
    const word = plantedWord();
    const offer = draft(tenantId, { unfamiliar: [word] });
    await withdraw(tenantId, offer.id);
    await withdraw(tenantId, offer.id);
    expect(await sent(offer)).toBe('taken');
    expect(await rowsHolding(word)).toEqual([]);
    expect(await offerRow(offer.id)).toEqual({
      state: 'withdrawn',
      body: null,
      unfamiliar: [],
      profile_id: null,
    });
    // It is no offer the workspace made.
    expect(await offersOf(tenantId)).toEqual([]);
  });

  it('withdrawn first: a withdrawal that comes while its offer is not committed waits and deletes the text', async () => {
    const tenantId = await workspace();
    const word = plantedWord();
    const offer = draft(tenantId, { unfamiliar: [word], body: bodyWith(word, newSignature()) });
    await whileUncommitted(offer, () => withdraw(tenantId, offer.id));
    expect(await rowsHolding(word)).toEqual([]);
    expect(await offersOf(tenantId)).toMatchObject([
      { id: offer.id, state: 'withdrawn', offered_by: offer.by, body: null },
    ]);
  });

  it('withdrawn first: for the id of another workspace, of an unknown one or null, nothing is kept', async () => {
    const [a, b] = [await workspace(), await workspace()];
    const ofA = await send(draft(a));
    const pending = draft(a);
    const before = await rowText(OFFERS, ofA.id);
    await withdraw(b, ofA.id);
    await whileUncommitted(pending, () => withdraw(b, pending.id));
    expect(await rowText(OFFERS, ofA.id)).toBe(before);
    expect(await offerRow(pending.id)).toMatchObject({ state: 'offered', body: pending.body });
    expect(await countOf(b, 'withdrawn')).toBe(0);

    const [unknown, id] = [newId(), newId()];
    await withdraw(unknown, id);
    expect(await offerRow(id)).toBeUndefined();
    for (const args of [
      [null, id],
      [b, null],
    ]) {
      await asClient('select platform_api.intake_profile_withdraw($1::uuid, $2::uuid)', args);
    }
    expect(await offerRow(id)).toBeUndefined();
    expect(await countOf(b, 'withdrawn')).toBe(0);
  });
});

describe('what a withdrawal takes with it', () => {
  it('a rejected offer becomes withdrawn, and a retired profile loses its text too', async () => {
    const tenantId = await workspace();
    const [rejected, retired] = [await send(draft(tenantId)), await send(draft(tenantId))];
    await asMigrator(
      `update ${OFFERS} set state = 'rejected', reason = 'duplicate', body = null, unfamiliar = '{}'
        where id = $1::uuid`,
      [rejected.id],
    );
    await plantProfile({
      name: NAME,
      signatures: retired.signatures as string[],
      body: retired.body,
      state: 'retired',
      offers: [retired.id],
    });
    // The text only while it is open; the profile's name when there is one.
    const byId = async () =>
      Object.fromEntries((await offersOf(tenantId)).map((r) => [String(r.id), r]));
    let rows = await byId();
    expect(rows[rejected.id]).toMatchObject({ state: 'rejected', reason: 'duplicate', body: null });
    expect(rows[retired.id]).toMatchObject({ state: 'published', profile_name: NAME, body: null });

    await withdraw(tenantId, rejected.id);
    await withdraw(tenantId, retired.id);
    rows = await byId();
    expect([rows[rejected.id]?.state, rows[retired.id]?.state]).toEqual(['withdrawn', 'withdrawn']);
    expect(await profilesWith(retired.signatures as string[])).toMatchObject([
      { state: 'withdrawn', body: null },
    ]);
  });

  it('two workspaces behind one text withdraw at once: both are answered and no text stands', async () => {
    const [a, b] = [await workspace(), await workspace()];
    const word = plantedWord();
    const signature = newSignature();
    const same = { signatures: [signature], body: bodyWith(word, signature), unfamiliar: [word] };
    const [ofA, ofB] = [await send(draft(a, same)), await send(draft(b, same))];
    await plantProfile({ name: NAME, ...same, offers: [ofA.id, ofB.id] });
    expect(await rowsHolding(word)).toEqual([OFFERS, PROFILES]);
    await meetAt(
      ofA.id,
      () => withdraw(a, ofA.id),
      () => withdraw(b, ofB.id),
    );
    expect(await rowsHolding(word)).toEqual([]);
    expect(await profilesWith([signature])).toMatchObject([{ state: 'withdrawn', body: null }]);
    expect([(await offerRow(ofA.id))?.state, (await offerRow(ofB.id))?.state]).toEqual([
      'withdrawn',
      'withdrawn',
    ]);
  });
});

describe('a workspace that is closed', () => {
  it('closed workspace: it offers nothing more, still sees its offers and can withdraw them', async () => {
    const tenantId = await workspace();
    const offer = await send(draft(tenantId));
    await asMigrator(
      `update platform.tenants set status = 'closed', closed_at = now() where id = $1::uuid`,
      [tenantId],
    );
    expect(await sent(draft(tenantId))).toBe('TENANT_NOT_FOUND');
    expect(await offersOf(tenantId)).toMatchObject([{ id: offer.id, body: offer.body }]);
    await withdraw(tenantId, offer.id);
    expect(await offerRow(offer.id)).toMatchObject({ state: 'withdrawn', body: null });
    const later = newId();
    await withdraw(tenantId, later);
    expect(await offerRow(later)).toMatchObject({ state: 'withdrawn' });
  });
});

describe('the size of a body', () => {
  it('size: 65,536 bytes pass the format, the function and both tables; one more fails in each', async () => {
    const tenantId = await workspace();
    const answers = async (body: unknown) => ({
      format: readLearnedBody(body).ok,
      function: await sent(draft(tenantId, { body })),
      offers: await planted(OFFERS, offerRowOf(draft(tenantId, { body }))),
      profiles: await planted(PROFILES, {
        id: newId(),
        name: NAME,
        state: 'published',
        signatures: signatures(1),
        body: JSON.stringify(body),
      }),
    });
    expect(await answers(edgeBody(65_536))).toEqual({
      format: true,
      function: 'taken',
      offers: 'taken',
      profiles: 'taken',
    });
    expect(await answers(edgeBody(65_537))).toEqual({
      format: false,
      function: 'INVALID_OFFER',
      offers: CHECK,
      profiles: CHECK,
    });
  });
});

describe('the methods of PlatformApi', () => {
  const pa = platformApi('client');
  const offer = (o: Offer) =>
    pa.intake_profile_offer(
      o.tenantId,
      o.id,
      o.by,
      o.signatures as string[],
      o.body as Json,
      o.unfamiliar as string[],
    );

  it('wrappers: an offer is made, listed, published, found and withdrawn', async () => {
    const tenantId = await workspace();
    const made = draft(tenantId, { unfamiliar: ['badge "no"', 'a, b', 'ö {x}'] });
    await offer(made);
    expect((await offerRow(made.id))?.unfamiliar).toEqual(made.unfamiliar);
    const listed = {
      id: made.id,
      state: 'offered',
      offeredBy: made.by,
      offeredAt: expect.any(Date),
      reviewedAt: null,
      reason: null,
      profileName: null,
      body: made.body,
    };
    expect(await pa.intake_profile_offers_of(tenantId)).toEqual([listed]);

    const signature = (made.signatures as string[])[0] as string;
    expect(await pa.intake_profiles_by_signature([signature])).toEqual([]);
    const id = await plantProfile({
      name: NAME,
      signatures: [signature],
      body: made.body,
      offers: [made.id],
    });
    expect(await pa.intake_profiles_by_signature([newSignature(), signature])).toEqual([
      { id, name: NAME, version: 1, signatures: [signature], body: made.body },
    ]);
    expect(await pa.intake_profile_offers_of(tenantId)).toEqual([
      {
        ...listed,
        state: 'published',
        reviewedAt: expect.any(Date),
        profileName: NAME,
        body: null,
      },
    ]);

    await pa.intake_profile_withdraw(tenantId, made.id);
    expect(await pa.intake_profiles_by_signature([signature])).toEqual([]);
    expect(await pa.intake_profile_offers_of(tenantId)).toMatchObject([
      { id: made.id, state: 'withdrawn', body: null },
    ]);
  });

  it('wrappers: the three codes arrive as PlatformApiError', async () => {
    const tenantId = await workspace();
    const codeOf = (call: Promise<unknown>) =>
      call.then(
        () => 'resolved',
        (e: unknown) => (e instanceof PlatformApiError ? e.code : `not one: ${String(e)}`),
      );
    expect(await codeOf(offer(draft(tenantId, { signatures: [] })))).toBe('INVALID_OFFER');
    expect(await codeOf(offer(draft(newId())))).toBe('TENANT_NOT_FOUND');
    await fill(tenantId, 50, 'open');
    expect(await codeOf(offer(draft(tenantId)))).toBe('TOO_MANY_OFFERS');
    await fill(tenantId, 200, 'remembered');
    expect(await codeOf(pa.intake_profile_withdraw(tenantId, newId()))).toBe('TOO_MANY_OFFERS');
    // The fourth, `SHELF_BUSY`: `packages/server-admin/test/intake-profiles/locks.test.ts`.
  });
});
