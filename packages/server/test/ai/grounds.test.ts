// The grounds of a chat answer (T13DS02, design part 13 §2.24): the ids of the records the tools
// returned, by type, distinct, at most 200 in all; one more sets `overflow`. Pure, no database.
// `checkGrounds` (T13DS04) is run against a stand-in store that records what it was asked.
import { ForbiddenError } from '@erp/db';
import { type AccessPolicy, NotFoundError, type RecordStore } from '@erp/records';
import { describe, expect, it } from 'vitest';
import { answerShown } from '../../src/ai/conversations.ts';
import { checkGrounds, collectGrounds, type GroundsMemo } from '../../src/ai/grounds.ts';
import { MAX_GROUNDS } from '../../src/ai/history.ts';

const DEAL = 'type-deal';
const PERSON = 'type-person';
const rows = (typeId: string, from: number, count: number) =>
  Array.from({ length: count }, (_, at) => ({ typeId, id: `${typeId}-${from + at}` }));

describe('collectGrounds', () => {
  it('starts empty', () => {
    expect(collectGrounds().result()).toEqual({ grounds: {}, overflow: false });
  });

  it('keeps ids by type, distinct, in the order first read', () => {
    const g = collectGrounds();
    g.add([
      { typeId: DEAL, id: 'd2' },
      { typeId: PERSON, id: 'p1' },
      { typeId: DEAL, id: 'd1' },
    ]);
    g.add([
      { typeId: DEAL, id: 'd2' },
      { typeId: PERSON, id: 'p1' },
      { typeId: PERSON, id: 'p2' },
    ]);
    expect(g.result()).toEqual({
      grounds: { [DEAL]: ['d2', 'd1'], [PERSON]: ['p1', 'p2'] },
      overflow: false,
    });
  });

  it('keeps 200 ids in all and sets overflow on the 201st distinct id', () => {
    const g = collectGrounds();
    g.add(rows(DEAL, 0, 150));
    g.add(rows(PERSON, 0, 50));
    // Ids already kept never overflow.
    g.add(rows(DEAL, 0, 150));
    let read = g.result();
    expect(read.overflow).toBe(false);
    expect(Object.values(read.grounds).flat()).toHaveLength(MAX_GROUNDS);

    g.add(rows(PERSON, 50, 1));
    read = g.result();
    expect(read.overflow).toBe(true);
    expect(read.grounds[DEAL]).toHaveLength(150);
    expect(read.grounds[PERSON]).toHaveLength(50);
    expect(read.grounds[PERSON]).not.toContain(`${PERSON}-50`);
  });

  it('overflows when marked, keeping what was noted', () => {
    const collector = collectGrounds();
    collector.add([{ typeId: 'deal', id: 'a' }]);
    collector.markOverflow();
    expect(collector.result()).toEqual({ grounds: { deal: ['a'] }, overflow: true });
  });

  it('says whether rows fit without noting them', () => {
    const g = collectGrounds(2);
    g.add(rows(DEAL, 0, 1));
    expect(g.fits([...rows(DEAL, 0, 2), ...rows(DEAL, 1, 1)])).toBe(true);
    expect(g.fits(rows(DEAL, 0, 3))).toBe(false);
    expect(g.result()).toEqual({ grounds: { [DEAL]: [`${DEAL}-0`] }, overflow: false });
    g.markOverflow();
    expect(g.fits([])).toBe(false);
  });

  it('takes its own bound', () => {
    const g = collectGrounds(2);
    g.add(rows(DEAL, 0, 3));
    expect(g.result()).toEqual({ grounds: { [DEAL]: [`${DEAL}-0`, `${DEAL}-1`] }, overflow: true });
  });
});

/**
 * A stand-in reader: `readableIds` per type are what its `getMany` returns; a type in `refused`
 * throws that error from both `get` and `getMany`; `asked` records each `getMany` slice.
 */
function reader(
  readableIds: Record<string, string[]>,
  options: { policy?: AccessPolicy; refused?: Record<string, Error>; refuseGetMany?: Error } = {},
) {
  const asked: { typeId: string; ids: string[] }[] = [];
  const store = {
    async get(typeId: string) {
      const refused = options.refused?.[typeId];
      if (refused) throw refused;
      return null;
    },
    async getMany(typeId: string, ids: readonly string[]) {
      asked.push({ typeId, ids: [...ids] });
      if (options.refuseGetMany) throw options.refuseGetMany;
      if (ids.length > 200) throw new Error('more than GET_MANY_IDS_MAX ids');
      const have = new Set(readableIds[typeId] ?? []);
      return ids.filter((id) => have.has(id)).map((id) => ({ id, typeId }));
    },
  } as unknown as RecordStore;
  const policy: AccessPolicy = options.policy ?? {
    types: Object.fromEntries(
      [DEAL, PERSON].map((t) => [t, { read: { allow: true } }]),
    ) as AccessPolicy['types'],
  };
  return { reader: { policy, store }, asked };
}
const ids = (typeId: string, count: number) =>
  Array.from({ length: count }, (_, at) => `${typeId}-${at}`);

describe('checkGrounds', () => {
  it('is true for no grounds, without asking the store', async () => {
    const r = reader({});
    expect(await checkGrounds(r.reader, {})).toBe(true);
    expect(await checkGrounds(r.reader, { [DEAL]: [] })).toBe(true);
    expect(r.asked).toEqual([]);
  });

  it('passes the ids in slices of at most 200 and is true when every id came back', async () => {
    const deals = ids(DEAL, 450);
    const r = reader({ [DEAL]: deals, [PERSON]: ids(PERSON, 3) });
    expect(await checkGrounds(r.reader, { [DEAL]: deals, [PERSON]: ids(PERSON, 3) })).toBe(true);
    expect(r.asked.map((a) => [a.typeId, a.ids.length])).toEqual([
      [DEAL, 200],
      [DEAL, 200],
      [DEAL, 50],
      [PERSON, 3],
    ]);
  });

  it('is false when one id did not come back', async () => {
    const r = reader({ [DEAL]: ids(DEAL, 3) });
    expect(await checkGrounds(r.reader, { [DEAL]: [...ids(DEAL, 3), `${DEAL}-moved`] })).toBe(
      false,
    );
  });

  it('is false for a type the policy does not let the reader read, without asking for ids', async () => {
    const r = reader({ [DEAL]: ids(DEAL, 1) }, { policy: { types: {} } });
    expect(await checkGrounds(r.reader, { [DEAL]: ids(DEAL, 1) })).toBe(false);
    expect(r.asked).toEqual([]);
  });

  it('is false for a type the store refuses or no longer knows', async () => {
    for (const error of [new ForbiddenError(), new NotFoundError()]) {
      const refusedType = reader({ [DEAL]: ids(DEAL, 1) }, { refused: { [DEAL]: error } });
      expect(await checkGrounds(refusedType.reader, { [DEAL]: ids(DEAL, 1) })).toBe(false);
      const refusedIds = reader({ [DEAL]: ids(DEAL, 1) }, { refuseGetMany: error });
      expect(await checkGrounds(refusedIds.reader, { [DEAL]: ids(DEAL, 1) })).toBe(false);
    }
    // Another error is not a refusal: it reaches the caller.
    const broken = reader({}, { refuseGetMany: new Error('database down') });
    await expect(checkGrounds(broken.reader, { [DEAL]: ids(DEAL, 1) })).rejects.toThrow(
      'database down',
    );
  });

  it('asks for an id once per memo, and remembers an id that did not come back', async () => {
    const r = reader({ [DEAL]: ids(DEAL, 2) });
    const memo: GroundsMemo = new Map();
    expect(await checkGrounds(r.reader, { [DEAL]: ids(DEAL, 2) }, memo)).toBe(true);
    expect(await checkGrounds(r.reader, { [DEAL]: ids(DEAL, 2) }, memo)).toBe(true);
    expect(await checkGrounds(r.reader, { [DEAL]: ['gone', ...ids(DEAL, 2)] }, memo)).toBe(false);
    expect(await checkGrounds(r.reader, { [DEAL]: ['gone'] }, memo)).toBe(false);
    expect(r.asked.map((a) => a.ids)).toEqual([ids(DEAL, 2), ['gone']]);
  });
});

describe('answerShown', () => {
  it('withholds an answer whose grounds overflowed, and shows one without grounds', async () => {
    const r = reader({ [DEAL]: ids(DEAL, 1) });
    expect(
      await answerShown(r.reader, { grounds: { [DEAL]: ids(DEAL, 1) }, groundsOverflow: true }),
    ).toBe(false);
    expect(await answerShown(r.reader, { grounds: {}, groundsOverflow: false })).toBe(true);
    expect(
      await answerShown(r.reader, { grounds: { [DEAL]: ids(DEAL, 1) }, groundsOverflow: false }),
    ).toBe(true);
  });
});
