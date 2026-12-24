// K1, the shelf of learned import profiles (track TIMPL1; docs/design/part-40-changes.md L4 to L9,
// section 7, cases 18, 20, 22, 25, 26 and 37 of section 9): the attack cases of the platform half,
// written before the tables and functions they attack. Workspace A is the one attacked, B the
// other one. The functions are called by their text as `erp_client`, as a workspace's server
// calls them; a profile is planted as the migrator, because publishing is the staff's.
//
// Every text of a workspace holds a planted word of its own, and "in no row" is a search of every
// table of schema `platform`, read from the catalog. Each search for a word that must be gone is
// preceded by one that finds it, so that a search that finds nothing at all cannot pass. The staff
// half is `packages/server-admin/test/intake-profiles/attack.test.ts`.
import { newId } from '@erp/db/id';
import { createTestTenant } from '@erp/db/testing';
import { afterAll, describe, expect, it } from 'vitest';
import {
  asClient,
  asMigrator,
  bodyWith,
  forget,
  letters,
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
} from '../../../server-admin/test/intake-profiles/support.ts';

const RUN = letters();
/** What staff called the system: it names no workspace. */
const NAME = `Known system ${RUN}`;
const tenantIds: string[] = [];

/** A workspace of this file and one of its people. */
async function workspace() {
  const { tenantId } = await createTestTenant();
  tenantIds.push(tenantId);
  return { tenantId, userId: newId() };
}
type Side = Awaited<ReturnType<typeof workspace>>;

/** The six arguments of an offer; `null` and wrong values are part of the attack. */
interface Offer {
  tenantId: string | null;
  id: string | null;
  userId: string | null;
  signatures: unknown;
  /** JSON text. */
  body: string | null;
  unfamiliar: unknown;
}
const OFFER = `select platform_api.intake_profile_offer(
  $1::uuid, $2::uuid, $3::uuid, $4::text[], $5::text::jsonb, $6::text[]) as answer`;
const send = (o: Offer) =>
  asClient(OFFER, [o.tenantId, o.id, o.userId, o.signatures, o.body, o.unfamiliar]);

/** A good offer of a workspace that nobody has sent yet. */
function draft(from: Side, word = plantedWord(), signature = newSignature()) {
  const body = bodyWith(word, signature);
  const offer = {
    ...from,
    id: newId(),
    signatures: [signature],
    body: JSON.stringify(body),
    unfamiliar: [word],
  };
  return { offer, id: offer.id, word, signature, body };
}
/** The same, sent. */
async function offered(...args: Parameters<typeof draft>) {
  const made = draft(...args);
  await send(made.offer);
  return made;
}

const offersOf = (side: Side) =>
  asClient('select * from platform_api.intake_profile_offers_of($1::uuid)', [side.tenantId]);
const bySignature = (signatures: string[]) =>
  asClient('select * from platform_api.intake_profiles_by_signature($1::text[])', [signatures]);

/** What an answer to somebody else must not hold: A's ids. */
const expectNothingOf = (answer: unknown, side: Side, ...more: string[]) => {
  const text = JSON.stringify(answer);
  for (const secret of [side.tenantId, side.userId, ...more]) expect(text).not.toContain(secret);
};

afterAll(() => forget(tenantIds, RUN));

describe('one workspace never reaches the offers of another', () => {
  it('case 18: offers_of gives the rows of the workspace asked for and of no other', async () => {
    const [a, b] = [await workspace(), await workspace()];
    const ofA = await offered(a);
    const ofB = await offered(b);
    const second = await offered(b);

    const rows = await offersOf(b);
    expect(rows.map((r) => r.id).sort()).toEqual([ofB.id, second.id].sort());
    expectNothingOf(rows, a, ofA.id, ofA.word, ofA.signature);
    const own = rows.find((r) => r.id === ofB.id);
    expect(Object.keys(own ?? {}).sort()).toEqual(
      [
        'body',
        'id',
        'offered_at',
        'offered_by',
        'profile_name',
        'reason',
        'reviewed_at',
        'state',
      ].sort(),
    );
    expect(own).toMatchObject({ state: 'offered', offered_by: b.userId, body: ofB.body });

    expect((await offersOf(a)).map((r) => r.id)).toEqual([ofA.id]);
    // A workspace nobody knows has none, and gets no other one's.
    expect(await offersOf({ tenantId: newId(), userId: newId() })).toEqual([]);
  });

  it('case 18: withdrawing the offer of another workspace changes nothing and says nothing', async () => {
    const [a, b] = [await workspace(), await workspace()];
    const open = await offered(a);
    const published = await offered(a);
    const profileId = await plantProfile({
      name: NAME,
      signatures: [published.signature],
      body: published.body,
      offers: [published.id],
    });
    const before = [
      await rowText(OFFERS, open.id),
      await rowText(OFFERS, published.id),
      await rowText(PROFILES, profileId),
    ];
    expect(before).not.toContain(null);

    const nobodys = await withdraw(b.tenantId, newId());
    expect(await withdraw(b.tenantId, open.id)).toEqual(nobodys);
    expect(await withdraw(b.tenantId, published.id)).toEqual(nobodys);

    expect([
      await rowText(OFFERS, open.id),
      await rowText(OFFERS, published.id),
      await rowText(PROFILES, profileId),
    ]).toEqual(before);
    expectNothingOf(await offersOf(b), a, open.id, published.id);
  });

  it('case 18: offering under the id of an offer of another workspace changes nothing and says nothing', async () => {
    const [a, b] = [await workspace(), await workspace()];
    const ofA = await offered(a);
    const before = await rowText(OFFERS, ofA.id);
    expect(before).toContain(ofA.word);

    const attack = draft(b);
    const answer = await send({ ...attack.offer, id: ofA.id });
    // The answer is that of an id nobody has.
    expect(answer).toEqual(await send(draft(b).offer));

    expect(await rowText(OFFERS, ofA.id)).toBe(before);
    expect(await rowsHolding(attack.word)).toEqual([]);
    expectNothingOf(await offersOf(b), a, ofA.id, ofA.word);
    expect((await offersOf(a)).map((r) => r.body)).toEqual([ofA.body]);
  });
});

describe('what another workspace is named in', () => {
  it('case 18: an offer in the name of a person of another workspace stays with the one that sent it', async () => {
    const [a, b] = [await workspace(), await workspace()];
    const ofA = await offered(a);
    const before = await rowText(OFFERS, ofA.id);
    const ofB = await offered({ tenantId: b.tenantId, userId: a.userId });
    expect((await offersOf(a)).map((r) => r.id)).toEqual([ofA.id]);
    expect((await offersOf(b)).map((r) => r.id)).toEqual([ofB.id]);
    expect(await rowText(OFFERS, ofA.id)).toBe(before);
  });
});

describe('what is no offer is refused and not repeated', () => {
  /**
   * Sends a good offer with each change: `INVALID_OFFER`, nothing stored, and the error does not
   * hold the planted word. The offer without a change is then taken, so the change was the reason.
   */
  async function refusesEach(
    changes: (good: ReturnType<typeof draft>) => Record<string, Partial<Offer>>,
  ) {
    const a = await workspace();
    const good = draft(a);
    for (const [label, change] of Object.entries(changes(good))) {
      const refusal = await refusalOf(send({ ...good.offer, ...change }));
      expect(refusal?.message, `intake_profile_offer with ${label}`).toBe('INVALID_OFFER');
      expect(refusal?.text, label).not.toContain(good.word);
    }
    expect(await rowsHolding(good.word)).toEqual([]);
    const count = () =>
      asMigrator(`select count(*)::int as n from ${OFFERS} where tenant_id = $1::uuid`, [
        a.tenantId,
      ]);
    expect(await count()).toEqual([{ n: 0 }]);

    await send(good.offer);
    expect(await rowsHolding(good.word)).toEqual([OFFERS]);
    expect(await count()).toEqual([{ n: 1 }]);
  }

  it('case 20: a body that is too large or no object', () =>
    refusesEach(({ body, word }) => ({
      'a body of 70,000 bytes': { body: JSON.stringify({ ...body, more: 'x'.repeat(70_000) }) },
      'an array for a body': { body: JSON.stringify([body]) },
      'a text for a body': { body: JSON.stringify(word) },
      'a JSON null for a body': { body: 'null' },
    })));

  it('case 20: signatures that are too few, too many or none', () =>
    refusesEach(({ signature, word }) => ({
      'no signature': { signatures: [] },
      '21 signatures': { signatures: Array.from({ length: 21 }, newSignature) },
      'a signature of 63 characters': { signatures: [signature.slice(1)] },
      'a signature in capitals': { signatures: ['ABCDEF01'.repeat(8)] },
      'a signature that is a text': { signatures: [word.padEnd(64, 'z')] },
      'one signature twice': { signatures: [signature, signature] },
    })));

  it('case 20: null for each of the six arguments', () =>
    refusesEach(() => ({
      'no workspace': { tenantId: null },
      'no offer id': { id: null },
      'no person': { userId: null },
      'null for signatures': { signatures: null },
      'null for a body': { body: null },
      'null for unfamiliar': { unfamiliar: null },
    })));

  it('case 20: a null element or a second dimension in an array', () =>
    refusesEach(({ signature, word }) => ({
      'a null among the signatures': { signatures: [signature, null] },
      'signatures in two dimensions': { signatures: [[signature], [newSignature()]] },
      'a null among the unfamiliar': { unfamiliar: [word, null] },
      'unfamiliar in two dimensions': { unfamiliar: [[word], [`${word} two`]] },
    })));

  it('case 20: arrays that are very long, start elsewhere or are nested', () =>
    refusesEach(({ signature, word }) => ({
      '300,000 signatures': { signatures: Array.from({ length: 300_000 }, () => signature) },
      '300,000 entries': { unfamiliar: Array.from({ length: 300_000 }, () => word) },
      'nested three deep': { signatures: `{{{${signature}}}}`, unfamiliar: `{{{${word}}}}` },
      'a signature with a line break': { signatures: [`${signature}\n`] },
      'two that start at 5, one of them no signature': { signatures: `[5:6]={${signature},x}` },
    })));

  it('case 20: a NUL escape is refused before the function, and the search by signature takes anything', async () => {
    const a = await workspace();
    const { offer, word } = draft(a);
    const refusal = await refusalOf(
      send({ ...offer, body: `{"version": 1, "note": "\\u0000${word}"}` }),
    );
    expect(refusal?.code).toBe('22P05');
    expect(refusal?.text).not.toContain(word);
    expect(await rowsHolding(word)).toEqual([]);
    for (const signatures of [null, [], [null], '{{a,b},{c,d}}', [word.repeat(1000)]]) {
      const found = asClient(
        'select * from platform_api.intake_profiles_by_signature($1::text[])',
        [signatures],
      );
      expect(await found).toEqual([]);
    }
  });

  it('case 20: unfamiliar entries that are too long, empty or too many', () =>
    refusesEach(({ word }) => ({
      'an entry of 5,000 characters': { unfamiliar: [word.padEnd(5_000, 'x')] },
      'an empty entry': { unfamiliar: [word, ''] },
      '2,001 entries': { unfamiliar: Array.from({ length: 2_001 }, (_, i) => `${word} ${i}`) },
    })));
});

describe('what another workspace gets of a profile', () => {
  it('case 22: five members, and nothing of the workspace that offered it', async () => {
    const [a, b] = [await workspace(), await workspace()];
    const ofA = await offered(a);
    // Two workspaces behind it: that must not show either.
    const ofB = await offered(b, ofA.word, ofA.signature);
    expect(await bySignature([ofA.signature])).toEqual([]);
    const id = await plantProfile({
      name: NAME,
      signatures: [ofA.signature],
      body: ofA.body,
      offers: [ofA.id, ofB.id],
    });

    const rows = await bySignature([newSignature(), ofA.signature]);
    // Exactly these members: no time, no count, no state, nobody's id.
    expect(rows).toEqual([
      { id, name: NAME, version: 1, signatures: [ofA.signature], body: ofA.body },
    ]);
    expectNothingOf(rows, a, ofA.id);
    expectNothingOf(rows, b, ofB.id);
    expect(await bySignature([newSignature()])).toEqual([]);
  });

  it('case 22: a retired and a withdrawn profile are not answered', async () => {
    const signature = newSignature();
    const body = bodyWith(plantedWord(), signature);
    const profile = { name: NAME, signatures: [signature], body };
    await plantProfile({ ...profile, state: 'retired' });
    await plantProfile({ ...profile, body: null, state: 'withdrawn' });
    expect(await bySignature([signature])).toEqual([]);
    // One that is published beside them is.
    const id = await plantProfile(profile);
    expect((await bySignature([signature])).map((r) => r.id)).toEqual([id]);
  });
});

describe('a withdrawal deletes the text', () => {
  it('case 25: of an open offer, and of a published one with its profile', async () => {
    const a = await workspace();
    const open = await offered(a);
    const published = await offered(a);
    await plantProfile({
      name: NAME,
      signatures: [published.signature],
      body: published.body,
      offers: [published.id],
    });
    expect(await rowsHolding(open.word)).toEqual([OFFERS]);
    expect(await rowsHolding(published.word)).toEqual([OFFERS, PROFILES]);

    await withdraw(a.tenantId, open.id);
    expect(await offerRow(open.id)).toMatchObject({
      state: 'withdrawn',
      body: null,
      unfamiliar: [],
    });
    expect(await rowsHolding(open.word)).toEqual([]);
    // The other offer of the same workspace stands.
    expect(await rowsHolding(published.word)).toEqual([OFFERS, PROFILES]);

    await withdraw(a.tenantId, published.id);
    expect(await offerRow(published.id)).toMatchObject({
      state: 'withdrawn',
      body: null,
      unfamiliar: [],
    });
    expect(await profilesWith([published.signature])).toMatchObject([
      { state: 'withdrawn', body: null },
    ]);
    expect(await rowsHolding(published.word)).toEqual([]);
    expect(await bySignature([published.signature])).toEqual([]);
  });
});

describe('what the role of the workspaces may do', () => {
  /** The object is there: a refusal of one that is not proves nothing. */
  const expectThere = async (kind: 'to_regclass' | 'to_regprocedure', name: string) =>
    expect(await asMigrator(`select ${kind}($1) is not null as there`, [name]), name).toEqual([
      { there: true },
    ]);

  it('case 26: it may execute four functions that know the shelf, and none of them publishes', async () => {
    const functions = await asMigrator(
      `select n.nspname || '.' || p.proname as name
         from pg_catalog.pg_proc p join pg_catalog.pg_namespace n on n.oid = p.pronamespace
        where n.nspname not in ('pg_catalog', 'information_schema')
          and case when p.prokind in ('f', 'p')
                then pg_catalog.pg_get_functiondef(p.oid) ~* 'intake_profile' else false end
          and pg_catalog.has_function_privilege('erp_client', p.oid, 'execute')
        order by 1`,
    );
    // An overload of one of them would stand here twice.
    expect(
      functions.map((r) => r.name),
      'functions that name intake_profile',
    ).toEqual([
      'platform_api.intake_profile_offer',
      'platform_api.intake_profile_offers_of',
      'platform_api.intake_profile_withdraw',
      'platform_api.intake_profiles_by_signature',
    ]);
  });

  it('case 26: it may not read or write the two tables', async () => {
    for (const table of [OFFERS, PROFILES]) {
      await expectThere('to_regclass', table);
      for (const statement of [
        `select 1 from ${table}`,
        `insert into ${table} (id) values ('${newId()}')`,
        `update ${table} set state = 'published'`,
        `delete from ${table}`,
      ]) {
        expect((await refusalOf(asClient(statement)))?.code, statement).toBe('42501');
      }
      // Not by the schema alone: the table itself, and each column of it, is closed.
      expect(
        await asMigrator(
          `select has_table_privilege('erp_client', $1,
                    'select, insert, update, delete, truncate, references, trigger') as whole,
                  has_any_column_privilege('erp_client', $1,
                    'select, insert, update, references') as part`,
          [table],
        ),
        table,
      ).toEqual([{ whole: false, part: false }]);
    }
  });

  it.each([
    ['the lock of the shelf', 'platform.intake_profiles_lock()', 'platform.intake_profiles_lock()'],
    [
      'the row of a workspace by the helper of the shelf',
      'platform.intake_profiles_lock_tenant(uuid, boolean)',
      `platform.intake_profiles_lock_tenant('${newId()}', true)`,
    ],
  ])('case 26: it may not take %s', async (_what, helper, call) => {
    await expectThere('to_regprocedure', helper);
    expect((await refusalOf(asClient(`select ${call}`)))?.code).toBe('42501');
    expect(
      await asMigrator(`select has_function_privilege('erp_client', $1, 'execute') as may`, [
        helper,
      ]),
    ).toEqual([{ may: false }]);
  });
});

describe('two workspaces behind one profile', () => {
  it('case 37: the one whose text it holds withdraws, and the text of the other differs', async () => {
    const [a, b] = [await workspace(), await workspace()];
    const ofA = await offered(a);
    const ofB = await offered(b, plantedWord(), ofA.signature);
    await plantProfile({
      name: NAME,
      signatures: [ofA.signature],
      body: ofA.body,
      offers: [ofA.id, ofB.id],
    });
    expect(await rowsHolding(ofA.word)).toEqual([OFFERS, PROFILES]);

    await withdraw(a.tenantId, ofA.id);
    expect(await profilesWith([ofA.signature])).toMatchObject([{ state: 'withdrawn', body: null }]);
    expect(await rowsHolding(ofA.word)).toEqual([]);
    expect(await offerRow(ofB.id)).toMatchObject({
      state: 'offered',
      body: ofB.body,
      unfamiliar: [ofB.word],
    });
    const seen = await offersOf(b);
    expect(seen).toMatchObject([{ id: ofB.id, state: 'offered', body: ofB.body }]);
    expectNothingOf(seen, a, ofA.id);
  });

  it('case 37: both have the same text, and the profile stays until the last one withdraws', async () => {
    const [a, b] = [await workspace(), await workspace()];
    const ofA = await offered(a);
    const ofB = await offered(b, ofA.word, ofA.signature);
    const id = await plantProfile({
      name: NAME,
      signatures: [ofA.signature],
      body: ofA.body,
      offers: [ofA.id, ofB.id],
    });

    await withdraw(a.tenantId, ofA.id);
    expect(await offerRow(ofA.id)).toMatchObject({ state: 'withdrawn', body: null });
    expect(await profilesWith([ofA.signature])).toEqual([
      { id, state: 'published', version: 1, body: ofA.body },
    ]);
    expect(await offerRow(ofB.id)).toMatchObject({
      state: 'published',
      body: ofB.body,
      profile_id: id,
    });

    await withdraw(b.tenantId, ofB.id);
    expect(await profilesWith([ofA.signature])).toMatchObject([{ state: 'withdrawn', body: null }]);
    expect(await rowsHolding(ofA.word)).toEqual([]);
  });

  it('case 37: a second offer of the same workspace does not keep its text in the profile', async () => {
    const a = await workspace();
    const first = await offered(a);
    const again = await offered(a, first.word, first.signature);
    await plantProfile({
      name: NAME,
      signatures: [first.signature],
      body: first.body,
      offers: [first.id, again.id],
    });

    await withdraw(a.tenantId, first.id);
    expect(await profilesWith([first.signature])).toMatchObject([
      { state: 'withdrawn', body: null },
    ]);
    expect(await offerRow(again.id)).toMatchObject({ state: 'offered', body: first.body });
  });
});
