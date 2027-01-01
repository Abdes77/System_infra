// `offerKindsReader` (TOF1S07a; docs/design/part-42.md 4.4): what is kept and for how long, one
// reading at a time, a reading that fails, and one that is forgotten while it runs. Pure: the clock
// and the reading are the test's.
import { describe, expect, it } from 'vitest';
import {
  OFFER_KINDS_STALE_MS,
  OFFER_KINDS_TTL_MS,
  type OfferKinds,
  offerKindsReader,
} from '../../src/limits/offer-kinds.ts';

/** A reader over answers the test gives one by one. */
function rig() {
  let now = 1_000_000;
  const asked: string[] = [];
  const open: { resolve: (kinds: OfferKinds) => void; reject: (error: Error) => void }[] = [];
  const reader = offerKindsReader(
    (tenantId) => {
      asked.push(tenantId);
      return new Promise((resolve, reject) => open.push({ resolve, reject }));
    },
    () => now,
  );
  const next = () => {
    const one = open.shift();
    if (!one) throw new Error('nothing is being read');
    return one;
  };
  return {
    asked,
    reader,
    answer: (kinds: OfferKinds) => next().resolve(kinds),
    fail: (message = 'the database is away') => next().reject(new Error(message)),
    pass: (ms: number) => {
      now += ms;
    },
  };
}
/** Asks, answers and waits. */
async function ask(r: ReturnType<typeof rig>, kinds: OfferKinds, tenantId = 'a') {
  const asked = r.reader.get(tenantId);
  r.answer(kinds);
  return asked;
}

describe('offerKindsReader', () => {
  it('keeps an answer for 30 seconds and then reads anew; null is an answer too', async () => {
    const r = rig();
    expect(OFFER_KINDS_TTL_MS).toBe(30_000);
    expect(await ask(r, null)).toBeNull();
    r.pass(OFFER_KINDS_TTL_MS - 1);
    expect(await r.reader.get('a')).toBeNull();
    expect(r.asked).toEqual(['a']);
    r.pass(1);
    expect(await ask(r, ['task'])).toEqual(['task']);
    expect(r.asked).toEqual(['a', 'a']);
  });

  it('counts the time from when the reading began', async () => {
    const r = rig();
    const slow = r.reader.get('a');
    r.pass(20_000);
    r.answer(['task']);
    expect(await slow).toEqual(['task']);
    r.pass(10_000);
    expect(await ask(r, null)).toBeNull();
  });

  it('reads once for everyone who asks at the same time, and each company for itself', async () => {
    const r = rig();
    const asked = [r.reader.get('a'), r.reader.get('a'), r.reader.get('b')];
    r.answer(['task']);
    r.answer(['note']);
    expect(await Promise.all(asked)).toEqual([['task'], ['task'], ['note']]);
    expect(r.asked).toEqual(['a', 'b']);
  });

  it('a reading that fails gives the last answer, and the next one reads again', async () => {
    const r = rig();
    await ask(r, ['task']);
    r.pass(OFFER_KINDS_TTL_MS);
    const failing = r.reader.get('a');
    r.fail();
    expect(await failing).toEqual(['task']);
    expect(await ask(r, null)).toBeNull();
  });

  it('but no answer older than five minutes: then it throws', async () => {
    const r = rig();
    await ask(r, null);
    r.pass(OFFER_KINDS_STALE_MS + 1);
    const failing = r.reader.get('a');
    r.fail('away');
    await expect(failing).rejects.toThrow('away');
    expect(await ask(r, ['task'])).toEqual(['task']);
  });

  it('without an answer it throws, never "all", and the next one reads again', async () => {
    const r = rig();
    const first = r.reader.get('a');
    r.fail('away');
    await expect(first).rejects.toThrow('away');
    expect(await ask(r, ['task'])).toEqual(['task']);
  });

  it('forgets an answer, and one that is being read', async () => {
    const r = rig();
    await ask(r, ['task']);
    r.reader.forget('a');
    const old = r.reader.get('a');
    r.reader.forget('a');
    const fresh = r.reader.get('a');
    r.answer(['task']);
    r.answer(null);
    expect(await old).toEqual(['task']);
    expect(await fresh).toBeNull();
    // The reading that was forgotten ended too and is not what is kept.
    expect(await r.reader.get('a')).toBeNull();
    expect(r.asked).toHaveLength(3);
  });

  it('gives a list nobody can change for the next one', async () => {
    const r = rig();
    const given = ['task'];
    const kinds = (await ask(r, given)) as string[];
    given.push('note');
    expect(() => kinds.push('deal')).toThrow();
    expect(await r.reader.get('a')).toEqual(['task']);
  });
});
