// Proof that the Page is still theirs (Q41.1234), as columns over time.
import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import {
  afterChange,
  afterListWithout,
  afterSignIn,
  afterStaff,
  nextProof,
  type PageProof,
  type ProofColumns,
  type ProofFacts,
  proofOf,
} from '../../../src/advertising/managed/page-proof-rules.ts';
import { noIdentity } from '../../../src/advertising/managed/request.ts';

const MIN = 1 / 60;
const DAY = 24;
const ZERO = Date.parse('2027-01-01T10:00:00.000Z');
/** The instant `hours` after the start. */
const t = (hours: number) => new Date(ZERO + Math.round(hours * 3_600_000)).toISOString();
const day = (days: number) => t(days * DAY);

const NAMED: ProofColumns = {
  identityId: '610000000000001',
  identityProvedFrom: null,
  identitySignedFrom: null,
  identitySignedAt: null,
  identityStaffAt: null,
  identityMissingAt: null,
  identityChangedAt: t(-1),
};

type Kind = 'sign' | 'without' | 'staff' | 'change';
type Event = readonly [Kind, number];
const APPLY = {
  sign: afterSignIn,
  without: afterListWithout,
  staff: afterStaff,
  change: afterChange,
};
const apply = (columns: ProofColumns, [kind, hours]: Event): ProofColumns => ({
  ...columns,
  ...APPLY[kind](columns, t(hours)),
});
const run = (events: readonly Event[], from: ProofColumns = NAMED) => events.reduce(apply, from);
const proof = (from: number, signedFrom: number | null, until: number): PageProof => ({
  from: t(from),
  signedFrom: signedFrom === null ? null : t(signedFrom),
  until: t(until),
});

/**
 * What TADI does with a lead of `hours` under the proof of `now` (Q41.1615): `taken`, `held` back
 * until a newer proof, or `own`: only for this tenant's own form with its own ad.
 */
function lead(columns: ProofColumns, hours: number, now: number) {
  const found = proofOf(columns, t(now));
  if (found === null || t(hours) < found.from) return 'none';
  if (found.signedFrom === null) return 'own';
  if (t(hours) > found.until) return 'held';
  return t(hours) >= found.signedFrom ? 'taken' : 'own';
}

describe('proved', () => {
  it('a list is dated by when it was asked for, and the first proof begins the hold', () => {
    expect(run([['sign', 0]])).toMatchObject({
      identityProvedFrom: t(0),
      identitySignedFrom: t(0),
      identitySignedAt: t(0),
    });
    expect(run([['staff', 0]])).toMatchObject({
      identityProvedFrom: t(0),
      identityStaffAt: t(0),
      identitySignedAt: null,
    });
    expect(
      run([
        ['sign', 0],
        ['staff', 1],
      ]).identityProvedFrom,
    ).toBe(t(0));
  });

  it('without a Page no answer is written', () => {
    const none = { ...NAMED, ...noIdentity(t(0)) };
    for (const after of [afterSignIn, afterStaff, afterListWithout]) {
      expect(after(none, t(1))).toEqual({});
    }
    expect(proofOf(none, t(1))).toBeNull();
    expect(afterChange(none, t(1))).toEqual({ identityChangedAt: t(1) });
  });

  it('when the hold ends nothing of it is read again, and no late list brings it back', () => {
    const held = run([
      ['sign', 0],
      ['staff', 1],
    ]);
    const renamed = { ...held, ...noIdentity(t(10)), identityId: NAMED.identityId };
    for (const kind of ['sign', 'staff', 'without'] as const) {
      expect(apply(renamed, [kind, 9])).toEqual(renamed);
    }
    expect(proofOf(apply(renamed, ['sign', 11]), t(11))).toEqual(proof(11, 11, 11));
  });
});

describe('the chain', () => {
  const signedFrom = (events: Event[]) => run(events).identitySignedFrom;

  it.each([
    [48 - MIN, 0],
    [48, 0],
    [48 + MIN, 48 + MIN],
  ])('a proof %d hours after the last one has the chain begin at %d', (next, start) => {
    expect(
      signedFrom([
        ['sign', 0],
        ['sign', next],
      ]),
    ).toBe(t(start));
  });

  it('a complete list without the Page ends it at once, also when the next one has it', () => {
    const gone = run([
      ['sign', 0],
      ['without', 1],
    ]);
    expect(gone.identityMissingAt).toBe(t(1));
    expect(proofOf(gone, t(1))).toBeNull();
    expect(proofOf(apply(gone, ['sign', 1 + MIN]), t(2))).toEqual(proof(0, 1 + MIN, 1 + MIN));
  });

  it('identity_missing_at keeps the first list since the last proof', () => {
    const twice = run([
      ['sign', 0],
      ['without', 1],
      ['without', 2],
    ]);
    expect(twice.identityMissingAt).toBe(t(1));
    expect(
      run(
        [
          ['sign', 3],
          ['without', 4],
        ],
        twice,
      ).identityMissingAt,
    ).toBe(t(4));
  });

  it('a time in which only staff vouched is a gap', () => {
    const events: Event[] = [
      ['sign', 0],
      ['staff', 10],
    ];
    // The sign-in proof is judged alone: staff do not undo it.
    expect(proofOf(run(events), t(10))).toEqual(proof(0, 0, 0));
    expect(proofOf(run([...events, ['sign', 10 + MIN]]), t(11))).toEqual(
      proof(0, 10 + MIN, 10 + MIN),
    );
  });

  it('a change for the same Page does not end the chain or the hold', () => {
    const events: Event[] = [
      ['sign', 0],
      ['change', 5],
    ];
    expect(proofOf(run(events), t(5))).toBeNull();
    expect(proofOf(run([...events, ['sign', 6]]), t(6))).toEqual(proof(0, 0, 6));
  });
});

describe('each proof is judged alone', () => {
  it.each([
    ['sign', 48, proof(0, 0, 0)],
    ['staff', 180 * DAY, proof(0, null, 0)],
  ] as const)('%s counts for %d hours and no minute longer', (kind, lasts, found) => {
    const columns = run([[kind, 0]]);
    expect(proofOf(columns, t(lasts - MIN))).toEqual(found);
    expect(proofOf(columns, t(lasts))).toEqual(found);
    expect(proofOf(columns, t(lasts + MIN))).toBeNull();
  });

  it.each(['identityChangedAt', 'identityMissingAt'] as const)(
    'it must be later than %s',
    (column) => {
      for (const kind of ['sign', 'staff'] as const) {
        const columns = run([[kind, 1]]);
        expect(proofOf({ ...columns, [column]: t(1 - MIN) }, t(2))).not.toBeNull();
        expect(proofOf({ ...columns, [column]: t(1) }, t(2))).toBeNull();
        expect(proofOf({ ...columns, [column]: t(1 + MIN) }, t(2))).toBeNull();
      }
    },
  );

  it('when the sign-in proof has run out, the answer of staff stands, with no sign-in proof', () => {
    const columns = run([
      ['staff', 0],
      ['sign', 1],
    ]);
    expect(proofOf(columns, t(49))).toEqual(proof(0, 1, 1));
    expect(proofOf(columns, t(49 + MIN))).toEqual(proof(0, null, 0));
  });
});

describe('a lead is judged by its own time: who connects it', () => {
  it('1 and 2: the sign-in no longer lists the Page, an hour after a good proof or days after', () => {
    const good = run([['sign', 0]]);
    // Before any list shows it: what came after the last proof is held back, not taken.
    expect(lead(good, 1, 1.1)).toBe('held');
    const gone = apply(good, ['without', 1.1]);
    expect(lead(gone, 1, 1.2)).toBe('none');
    expect(lead(gone, 0, 1.2)).toBe('none');
  });

  it('3: lost and back a month later: the leads of that month are never taken', () => {
    const lost = run([
      ['sign', 0],
      ['without', 20],
      ['without', 21],
    ]);
    expect(proofOf(lost, t(9 * DAY))).toBeNull();
    const anew = { ...lost, ...noIdentity(t(21)), identityId: NAMED.identityId };
    const back = apply(anew, ['sign', 31 * DAY]);
    expect(proofOf(back, day(31))).toEqual(proof(31 * DAY, 31 * DAY, 31 * DAY));
    expect(lead(back, 15 * DAY, 31 * DAY)).toBe('none');
  });

  it('4: only staff vouched, sold on day 10 and back on day 30: day 0 to 35 only own ads', () => {
    const vouched = run([['staff', 0]]);
    expect(proofOf(vouched, day(20))).toEqual(proof(0, null, 0));
    const signed = apply(vouched, ['sign', 35 * DAY]);
    expect(proofOf(signed, day(35))).toEqual(proof(0, 35 * DAY, 35 * DAY));
    for (const days of [0, 9, 10, 29, 30, 35 - MIN]) {
      expect(lead(signed, days * DAY, 35 * DAY)).toBe('own');
    }
  });

  it('5: no sign-in for 40 days, sold and back in that time: those days only own ads', () => {
    const before = run([
      ['sign', 0],
      ['sign', 48],
      ['change', 49],
    ]);
    expect(proofOf(before, day(4))).toBeNull();
    const after = apply(before, ['sign', 40 * DAY]);
    expect(proofOf(after, day(40))).toEqual(proof(0, 40 * DAY, 40 * DAY));
    for (const days of [3, 9, 29, 40 - MIN]) {
      expect(lead(after, days * DAY, 40 * DAY)).toBe('own');
    }
    expect(lead(after, 40 * DAY, 40 * DAY)).toBe('taken');
  });

  it('6: one list breaks off between two good ones: nothing is lost', () => {
    const columns = run([
      ['sign', 0],
      ['sign', 21],
    ]);
    expect(lead(columns, 10, 21)).toBe('taken');
  });

  it('7: two sign-ins, one loses the Page: the chain goes on with the other', () => {
    // "No complete list without the Page" is not written while another connection has it.
    const columns = run([
      ['sign', 0],
      ['sign', 20],
      ['sign', 40],
    ]);
    expect(lead(columns, 1, 40)).toBe('taken');
    expect(proofOf(columns, t(40))).toEqual(proof(0, 0, 40));
  });

  it('8: staff vouched first and the tenant signed in later: everything since is taken', () => {
    const columns = run([
      ['staff', 0],
      ['sign', DAY],
      ['sign', 2 * DAY],
      ['sign', 3 * DAY],
    ]);
    expect(proofOf(columns, day(3))).toEqual(proof(0, DAY, 3 * DAY));
    expect(lead(columns, DAY, 3 * DAY)).toBe('taken');
    expect(lead(columns, 1, 3 * DAY)).toBe('own');
  });
});

describe('a Page sold and back between two proofs', () => {
  // Signed at 0, sold at 5, back at 20; what became of a lead of hour 10?
  const good: Event[] = [['sign', 0]];
  it.each([
    // Accepted by both specs: at most 48 hours apart and nobody looked.
    ['nobody looked', [['sign', 40]], 'taken'],
    ['more than 48 hours apart', [['sign', 60]], 'own'],
    [
      'a list saw it gone',
      [
        ['without', 10],
        ['sign', 30],
      ],
      'own',
    ],
    [
      'staff vouched meanwhile',
      [
        ['staff', 12],
        ['sign', 30],
      ],
      'own',
    ],
    [
      'the list that saw it gone arrives late',
      [
        ['sign', 30],
        ['without', 10],
      ],
      'own',
    ],
    [
      'the answer of staff arrives late',
      [
        ['sign', 30],
        ['staff', 12],
      ],
      'own',
    ],
  ] as const)('%s', (_name, events, expected) => {
    const columns = run(events, run(good));
    expect(lead(columns, 10, 61)).toBe(expected);
  });
});

describe('attacks', () => {
  it('a proof from before a change is not used after it, and a late one is not written', () => {
    const columns = run([
      ['staff', 0],
      ['sign', 1],
      ['change', 2],
    ]);
    expect(proofOf(columns, t(2))).toBeNull();
    expect(apply(columns, ['sign', 2 - MIN])).toEqual(columns);
    expect(apply(columns, ['sign', 2])).toEqual(columns);
    // The same Page: the chain of sign-in proofs goes on.
    expect(proofOf(apply(columns, ['sign', 2 + MIN]), t(3))).toEqual(proof(0, 1, 2 + MIN));
  });

  it('a list that arrives late does not move the proof that stands', () => {
    const columns = run([
      ['sign', 0],
      ['sign', 10],
    ]);
    expect(apply(columns, ['sign', 10 - MIN])).toEqual(columns);
  });

  it('a late list that arrives after a newer one without the Page proves nothing now', () => {
    const columns = run([
      ['without', 1],
      ['sign', 0],
    ]);
    expect(proofOf(columns, t(1))).toBeNull();
  });

  it.each([
    [1 - MIN, true],
    [1, true],
    [1 + MIN, false],
  ])('a list %d hours older than the proof that stands: taken into the chain %s', (by, joins) => {
    // Within the hour it only arrived late; older than that it changes nothing.
    const columns = run([
      ['sign', by],
      ['sign', 0],
    ]);
    const start = t(joins ? 0 : by);
    expect(columns.identitySignedFrom).toBe(start);
    expect(columns.identityProvedFrom).toBe(start);
    expect(columns.identitySignedAt).toBe(t(by));
  });

  it('a clock that goes back: the older instant moves nothing and a change still ends the proofs', () => {
    const columns = run([['sign', 30]]);
    expect(apply(columns, ['sign', 2])).toEqual(columns);
    for (const now of [2, 30]) {
      expect(proofOf(apply(columns, ['change', 2]), t(now))).toBeNull();
      expect(
        proofOf(
          run([
            ['staff', 30],
            ['change', 2],
          ]),
          t(now),
        ),
      ).toBeNull();
    }
    // What lies more than an hour ahead was dated by a clock that was wrong: it proves nothing, for
    // no list of today could end it.
    for (const kind of ['sign', 'staff'] as const) {
      expect(proofOf(run([[kind, 30]]), t(29 - MIN))).toBeNull();
      expect(proofOf(run([[kind, 30]]), t(29))).not.toBeNull();
    }
    expect(nextProof(columns, facts({ lastTriedAt: t(30) }), t(2))).toEqual({ do: 'ask' });
  });
});

describe('instants in one form', () => {
  const DATED = run([
    ['sign', 0],
    ['staff', 1],
  ]);

  it.each(['2027-01-01T12:00:00+02:00', '2027-01-01 12:00:00Z', '2027-01-01', '1798797600000', ''])(
    '%j is refused everywhere',
    (other) => {
      for (const after of [afterSignIn, afterStaff, afterListWithout, afterChange]) {
        expect(() => after(DATED, other)).toThrow(RangeError);
        expect(() => after({ ...NAMED, identityId: null }, other)).toThrow(RangeError);
      }
      expect(() => proofOf(DATED, other)).toThrow(RangeError);
      expect(() => proofOf({ ...DATED, identityProvedFrom: other }, t(1))).toThrow(RangeError);
      expect(() => proofOf({ ...DATED, identitySignedFrom: other }, t(1))).toThrow(RangeError);
      expect(() => nextProof(DATED, facts(), other)).toThrow(RangeError);
      expect(() => nextProof(DATED, facts({ refusedAt: other }), t(1))).toThrow(RangeError);
    },
  );

  it('what is written and answered is UTC with milliseconds', () => {
    const plain = '2027-01-01T10:00:00Z';
    expect(afterSignIn(NAMED, plain)).toMatchObject({ identitySignedAt: t(0) });
    const columns = { ...run([['sign', 0]]), identityProvedFrom: plain, identitySignedAt: plain };
    expect(proofOf(columns, plain)).toEqual(proof(0, 0, 0));
  });
});

const facts = (over: Partial<ProofFacts> = {}): ProofFacts => ({
  canSignIn: true,
  lastTriedAt: null,
  pageCheckSince: null,
  lastCompleteWithoutAt: null,
  refusedAt: null,
  ...over,
});
const next = (columns: ProofColumns, over: Partial<ProofFacts>, now: number) =>
  nextProof(columns, facts(over), t(now));
const wait = (hours: number) => ({ do: 'wait', until: t(hours) });

describe('what is to be done: a sign-in can prove it', () => {
  const proven = run([['sign', 0]]);

  it('asks before the first use, and every 20 hours after a proof', () => {
    expect(next(NAMED, {}, 0)).toEqual({ do: 'ask' });
    expect(next(proven, { lastTriedAt: t(0) }, 20 - MIN)).toEqual(wait(20));
    expect(next(proven, { lastTriedAt: t(0) }, 20)).toEqual({ do: 'ask' });
  });

  it('asks every hour after a list that broke off, and at once after a change or staff', () => {
    expect(next(proven, { lastTriedAt: t(20) }, 21 - MIN)).toEqual(wait(21));
    expect(next(proven, { lastTriedAt: t(20) }, 21)).toEqual({ do: 'ask' });
    for (const kind of ['change', 'staff'] as const) {
      expect(next(apply(proven, [kind, 1]), { lastTriedAt: t(0) }, 1)).toEqual({ do: 'ask' });
    }
  });

  it('while nothing proves it the customer is asked to sign in', () => {
    expect(next(NAMED, { lastTriedAt: t(0) }, 0.5)).toEqual({ do: 'page_choose' });
    expect(next(proven, { lastTriedAt: t(48) }, 48 + 0.5)).toEqual({ do: 'page_choose' });
    expect(next({ ...NAMED, identityId: null }, {}, 0)).toEqual({ do: 'page_choose' });
  });

  const gone = run([['without', 1]], proven);
  const second = (hours: number) => ({ lastTriedAt: t(hours), lastCompleteWithoutAt: t(hours) });

  it.each([
    [2 - MIN, 'page_choose'],
    [2, 'lost'],
    [2 + MIN, 'lost'],
  ])('a second complete list asked for at %d: %s', (hours, what) => {
    expect(next(apply(gone, ['without', hours]), second(hours), hours)).toEqual({ do: what });
  });

  it('the second list is asked for 60 minutes after the first', () => {
    expect(next(gone, second(1), 2 - MIN)).toEqual({ do: 'page_choose' });
    expect(next(gone, second(1), 2)).toEqual({ do: 'ask' });
  });

  it('a proof between the two lists loses nothing, and a refusal of staff loses at once', () => {
    const back = run(
      [
        ['sign', 1.5],
        ['without', 3],
      ],
      gone,
    );
    expect(back.identityMissingAt).toBe(t(3));
    expect(next(back, second(3), 3)).toEqual({ do: 'page_choose' });
    expect(next(apply(gone, ['staff', 1.5]), second(3), 3)).not.toEqual({ do: 'lost' });
    // A proof after both lists, before anybody acted on them: the Page is there, and proven anew.
    const again = apply(apply(gone, ['without', 2]), ['sign', 2.5]);
    expect(next(again, { lastTriedAt: t(2.5), lastCompleteWithoutAt: t(2) }, 3)).toEqual(
      wait(22.5),
    );
    expect(proofOf(again, t(3))).toEqual(proof(0, 2.5, 2.5));
    expect(next(proven, { refusedAt: t(1) }, 1)).toEqual({ do: 'lost' });
  });

  it('staff get page_check after 30 days without a proof, and it is lost 14 days later', () => {
    const tried = { lastTriedAt: t(30 * DAY - 1) };
    expect(next(proven, tried, 30 * DAY - MIN)).not.toEqual({ do: 'page_check' });
    expect(next(proven, tried, 30 * DAY)).toEqual({ do: 'page_check' });
    const open = { pageCheckSince: day(30), lastTriedAt: t(44 * DAY - MIN) };
    expect(next(proven, open, 44 * DAY - MIN)).toEqual({ do: 'page_choose' });
    expect(next(proven, open, 44 * DAY)).toEqual({ do: 'lost' });
  });

  it('a task opened earlier, for another reason, has its 14 days from day 30', () => {
    const open = { pageCheckSince: day(0), lastTriedAt: t(44 * DAY - MIN) };
    expect(next(proven, open, 44 * DAY - MIN)).not.toEqual({ do: 'lost' });
    expect(next(proven, open, 44 * DAY)).toEqual({ do: 'lost' });
  });

  it('while an answer of staff counts it is not lost, though no list came for 44 days', () => {
    const vouched = run([['staff', 0]]);
    const open = (hours: number) => ({ pageCheckSince: day(30), lastTriedAt: t(hours - 0.5) });
    expect(next(vouched, { lastTriedAt: t(30 * DAY) }, 30 * DAY)).toEqual({ do: 'page_check' });
    expect(next(vouched, open(44 * DAY), 44 * DAY)).toEqual(wait(44 * DAY + 0.5));
    expect(next(vouched, open(180 * DAY), 180 * DAY)).toEqual(wait(180 * DAY + 0.5));
    expect(next(vouched, open(180 * DAY), 180 * DAY + MIN)).toEqual({ do: 'lost' });
  });

  it('a sign-in that is new has its 30 days, whatever task is open', () => {
    const anew = apply(run([['staff', 0]]), ['change', 50 * DAY]);
    const open = { pageCheckSince: day(0), lastTriedAt: t(50 * DAY) };
    expect(next(anew, open, 50 * DAY + 1)).not.toEqual({ do: 'lost' });
    expect(next(anew, open, 94 * DAY)).toEqual({ do: 'lost' });
  });

  it('waits for the next list or the next step about staff, whichever is sooner', () => {
    const fresh = apply(proven, ['sign', 30 * DAY - 1]);
    expect(next(fresh, { lastTriedAt: t(30 * DAY - 1) }, 30 * DAY)).toEqual(wait(30 * DAY + 19));
  });
});

describe('slow staff lose nobody’s Page', () => {
  const slow = (days: number) => ({ canSignIn: false, pageCheckSince: days > 0 ? day(0) : null });

  it.each([0, 14, 30, 44, 90, 400])('no answer on day %d: page_check, never lost', (days) => {
    expect(next(NAMED, slow(days), days * DAY)).toEqual({ do: 'page_check' });
  });

  it('an answer is asked for again 30 days before its 180 days end, and never lost after', () => {
    const vouched = run([['staff', 0]]);
    const only = { canSignIn: false };
    expect(next(vouched, only, 150 * DAY - MIN)).toEqual(wait(150 * DAY));
    expect(next(vouched, only, 150 * DAY)).toEqual({ do: 'page_check' });
    expect(next(vouched, slow(200), 250 * DAY)).toEqual({ do: 'page_check' });
  });

  it('a change or a list without the Page asks staff again', () => {
    for (const kind of ['change', 'without'] as const) {
      const columns = run([
        ['staff', 0],
        [kind, 1],
      ]);
      expect(next(columns, { canSignIn: false }, 2)).toEqual({ do: 'page_check' });
    }
  });

  it('two complete lists without it, or a refusal, still lose it', () => {
    const gone = run([['without', 0]]);
    expect(next(gone, { canSignIn: false, lastCompleteWithoutAt: t(1) }, 1)).toEqual({
      do: 'lost',
    });
    expect(next(NAMED, { canSignIn: false, refusedAt: t(1) }, 1)).toEqual({ do: 'lost' });
  });

  it('a list that breaks off after 61 minutes is not the second list', () => {
    const gone = run([['without', 0]]);
    const tried = { lastTriedAt: t(61 * MIN), lastCompleteWithoutAt: t(0) };
    expect(next(gone, tried, 61 * MIN)).toEqual({ do: 'page_choose' });
  });
});

describe('answers that overlap prove less, never more', () => {
  const gone = run([['without', 1]]);

  it.each(['sign', 'staff'] as const)(
    'a later list without the Page overtakes a %s proof',
    (kind) => {
      const proofFirst: Event[] = [
        [kind, 2],
        ['without', 3],
      ];
      expect(proofOf(run(proofFirst, gone), t(3))).toBeNull();
      const reversed = run([...proofFirst].reverse(), gone);
      expect(proofOf(reversed, t(3))).toBeNull();
      // The time in which the list saw it gone is never covered by a later proof.
      expect(proofOf(apply(reversed, ['sign', 4]), t(4))).toMatchObject({ signedFrom: t(4) });
    },
  );

  it('a later list of a run keeps the first one, and is no change that asks at once', () => {
    const twice = apply(gone, ['without', 1.5]);
    expect(twice).toMatchObject({ identityMissingAt: t(1), identityChangedAt: t(1.5) });
    const tried = { lastTriedAt: t(1.5), lastCompleteWithoutAt: t(1.5) };
    expect(next(twice, tried, 2 - MIN)).toEqual({ do: 'page_choose' });
    expect(next(twice, tried, 2)).toEqual({ do: 'ask' });
    // A real change after it stays.
    const changed = apply(twice, ['change', 5]);
    expect(apply(changed, ['without', 4])).toEqual(changed);
  });

  it('a second answer of staff overtakes a list asked for between the two', () => {
    const vouched = run([
      ['sign', 0],
      ['staff', 1],
    ]);
    const listFirst: Event[] = [
      ['sign', 2],
      ['staff', 3],
    ];
    expect(proofOf(run(listFirst, vouched), t(3))).toEqual(proof(0, 2, 2));
    expect(proofOf(run([...listFirst].reverse(), vouched), t(3))).toEqual(proof(0, 2, 2));
  });

  it('a later list without the Page hides an earlier one from the proof between them', () => {
    const columns = run([
      ['without', 1],
      ['sign', 2],
      ['without', 5],
      ['without', 3],
      ['sign', 4],
    ]);
    expect(columns.identitySignedFrom).toBe(t(4));
  });

  it('a late list does not move the chain back over an answer of staff that was replaced', () => {
    const columns = run([
      ['sign', 3],
      ['staff', 2.7],
      ['staff', 3.2],
      ['sign', 2.5],
    ]);
    expect(columns.identitySignedFrom).toBe(t(3));
  });

  it('an answer of staff from before a change proves nothing and still ends the chain', () => {
    const changed = run([
      ['sign', 0],
      ['change', 5],
    ]);
    const late = apply(changed, ['staff', 3]);
    expect(proofOf(late, t(5))).toBeNull();
    expect(proofOf(apply(late, ['sign', 6]), t(6))).toEqual(proof(0, 6, 6));
    // Before the chain, so perhaps of another time: nothing.
    expect(apply(changed, ['staff', -0.5])).toEqual(changed);
  });
});

describe('properties', () => {
  // Gaps around the borders, in hours.
  const gap = fc.oneof(
    fc.integer({ min: 1, max: 90 }).map((minutes) => minutes * MIN),
    fc.constantFrom(20, 47, 48, 48 + MIN, 60, 40 * DAY),
  );
  const step = fc.tuple(fc.constantFrom<Kind>('sign', 'without', 'staff', 'change'), gap);
  /** A history in the order of its instants. */
  const history = fc.array(step, { maxLength: 8 }).map((steps) => {
    let hours = 0;
    return steps.map(([kind, after]): Event => {
      hours += after;
      return [kind, hours];
    });
  });
  const settings = { seed: 1234, numRuns: 2000 };

  /** What a person who knows every answer in its order says at `now`; written without the columns. */
  function truth(events: readonly Event[], now: number): PageProof | null {
    /** For sums of hours that are not whole; every step is a minute or more. */
    const within = (hours: number, limit: number) => hours <= limit + 1e-6;
    const sorted = [...events].sort((a, b) => a[1] - b[1]);
    const last = (...kinds: Kind[]) =>
      sorted.filter(([kind]) => kinds.includes(kind)).at(-1)?.[1] ?? -Infinity;
    const first = sorted.find(([kind]) => kind === 'sign' || kind === 'staff');
    const ended = last('without', 'change');
    const signed = last('sign');
    if (first === undefined) return null;
    if (signed > ended && within(now - signed, 48)) {
      let start = signed;
      for (const [kind, hours] of sorted.filter(([, at]) => at < signed).reverse()) {
        if (kind === 'without' || kind === 'staff' || !within(start - hours, 48)) break;
        if (kind === 'sign') start = hours;
      }
      return proof(first[1], start, signed);
    }
    const staff = last('staff');
    return staff > ended && within(now - staff, 180 * DAY) ? proof(first[1], null, staff) : null;
  }

  it('in the order of their instants the answers give what a person would say', async () => {
    await fc.assert(
      fc.property(history, (events) => {
        const last = events.at(-1)?.[1] ?? 0;
        const found = proofOf(run(events), t(last));
        // The hold begins at the first proof that was written, so `from` is the same too.
        expect(found).toEqual(truth(events, last));
      }),
      settings,
    );
  });

  it('answers that arrive in any order never prove more than the right order', async () => {
    const shuffled = history.chain((events) =>
      fc.tuple(
        fc.constant(events),
        fc.shuffledSubarray(events, { minLength: events.length, maxLength: events.length }),
      ),
    );
    await fc.assert(
      fc.property(shuffled, ([events, arrived]) => {
        const last = events.at(-1)?.[1] ?? 0;
        const found = proofOf(run(arrived), t(last));
        if (found === null) return;
        const right = truth(events, last);
        if (right === null) throw new Error('proven, and nothing proves it');
        expect(found.from >= right.from).toBe(true);
        if (found.signedFrom === null) return;
        expect(right.signedFrom).not.toBeNull();
        expect(found.signedFrom >= (right.signedFrom ?? '~')).toBe(true);
        expect(found.until <= right.until).toBe(true);
      }),
      { seed: 1234, numRuns: 20_000 },
    );
  });

  it('signedFrom is never before the last gap, until never later than the last proof', async () => {
    await fc.assert(
      fc.property(history, (events) => {
        const last = events.at(-1)?.[1] ?? 0;
        const found = proofOf(run(events), t(last));
        if (found === null) return;
        const proofs = events.filter(([kind]) => kind === 'sign' || kind === 'staff');
        expect(found.until <= t(proofs.at(-1)?.[1] ?? -1000)).toBe(true);
        const { signedFrom, until } = found;
        if (signedFrom === null) return;
        const chain = events.filter(([, hours]) => t(hours) >= signedFrom && t(hours) <= until);
        expect(chain.filter(([kind]) => kind === 'without' || kind === 'staff')).toEqual([]);
        const signs = chain.filter(([kind]) => kind === 'sign').map(([, hours]) => hours);
        expect(t(signs[0] ?? -1000)).toBe(signedFrom);
        const steps = signs.slice(1).map((hours, i) => hours - (signs[i] ?? 0));
        expect(Math.max(0, ...steps)).toBeLessThanOrEqual(48 + 1e-6);
      }),
      settings,
    );
  });

  // In the two excluded cases the columns cannot hold every instant: then less is proved. Both need
  // overlapping answers.
  it('the order in which two answers arrive does not change proofOf', async () => {
    const answer = fc.constantFrom<Kind>('sign', 'without', 'staff');
    await fc.assert(
      fc.property(
        history,
        answer,
        answer,
        gap,
        fc.integer({ min: 1, max: 60 }),
        fc.constantFrom(0, 1, 47, 100 * DAY),
        (events, one, two, after, apart, later) => {
          const before = run(events);
          const first: Event = [one, (events.at(-1)?.[1] ?? 0) + after];
          const second: Event = [two, first[1] + apart * MIN];
          const now = t(second[1] + later);
          const inOrder = proofOf(run([first, second], before), now);
          const reversed = proofOf(run([second, first], before), now);
          const last = before.identitySignedAt;
          // 1. Staff vouch while a list asked for before is under way: whether they had vouched
          // before that list too is no longer known.
          const overtaken = one === 'sign' && two === 'staff' && last !== null;
          // 2. The first of two lists is still within 48 hours of the last proof and the second
          // is not. The second alone cannot know of the first.
          const straddles =
            one === 'sign' &&
            two === 'sign' &&
            last !== null &&
            t(first[1] - 48) <= last &&
            t(second[1] - 48) > last;
          if (!(overtaken || straddles) || inOrder === null) {
            expect(reversed).toEqual(inOrder);
            return;
          }
          expect(reversed?.until).toBe(inOrder.until);
          expect(reversed?.signedFrom === null).toBe(inOrder.signedFrom === null);
          expect((reversed?.from ?? '') >= inOrder.from).toBe(true);
          expect((reversed?.signedFrom ?? '') >= (inOrder.signedFrom ?? '')).toBe(true);
        },
      ),
      settings,
    );
  });
});
