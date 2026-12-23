// @vitest-environment node
// `drawOpen` and `choose` over random states, also states whose rows contradict each other. What a
// single state must answer is in `cases/choose.json`; here stands what holds for every state.
import * as fc from 'fast-check';
import { describe, expect, it } from 'vitest';
import type { AutomationDef, AutomationState, ChooseInput, VersionRow } from '../src/index.ts';
import { checkContent, choose, drawOpen } from '../src/index.ts';
import { load } from './cases/load.ts';

const def = load('starts.json').definitions.plain as AutomationDef;
const NOW = '2026-12-20T10:00:00.000Z';

/** `usual` four times out of five or more, so that whole states stay sound often enough. */
const mostly = <T>(usual: T, ...others: T[]) =>
  fc.oneof(
    { weight: 12, arbitrary: fc.constant(usual) },
    { weight: 1, arbitrary: fc.constantFrom(...others) },
  );

/** A version; its text names its number, so an answer tells which version it is. */
const row = (number: number, state: VersionRow['state']): fc.Arbitrary<VersionRow> =>
  fc.record({
    number: fc.constant(number),
    origin: fc.constantFrom<VersionRow['origin']>('improver', 'staff', 'code'),
    sha256: mostly('sha-base', 'sha-other'),
    format: mostly(def.format, def.format + 1, def.format - 1),
    content: mostly<VersionRow['content']>(
      { prompt: `Version ${number}.`, strength: 0.5 },
      { prompt: `Version ${number}, see www.firma.`, strength: 0.5 },
      { prompt: `Version ${number}.` },
    ),
    state: mostly<VersionRow['state']>(state, 'returned', 'refused', 'ready', 'kept', 'trial'),
    limitsRev: mostly(4, 3),
  });

const time = mostly('2026-12-20T10:10:00.000Z', NOW, '2026-12-20T09:15:00.000Z', '', 'soon');

const states: fc.Arbitrary<AutomationState> = fc
  .record({
    stage: fc.constantFrom<1 | 2 | 3 | 4>(1, 2, 3, 4),
    numbers: fc.record({
      inUse: mostly(0, 5, 6, 7, 8),
      previous: mostly(0, 5, 6, 7, 8),
      candidate: mostly(8, 6, 7),
      against: mostly(7, 6, 8),
    }),
    // The version in use and that of the trial are the same row, or two that may say different things.
    sameRow: mostly(true, false),
  })
  .chain(({ stage, numbers, sameRow }) => {
    const four = stage === 4;
    const inUse = numbers.inUse || (four ? numbers.candidate : numbers.against);
    const previous = numbers.previous || (four ? numbers.against : 6);
    return fc
      .record({
        inUse: fc.option(row(inUse, 'in_use'), { freq: 20 }),
        previous: fc.option(row(previous, 'kept'), { freq: 8 }),
        trial: fc.option(
          fc.record({
            id: fc.constant('trial-1'),
            testId: fc.constant('test-1'),
            stage: fc.constant(stage),
            candidate: row(numbers.candidate, four ? 'in_use' : 'trial'),
            against: row(numbers.against, four ? 'kept' : 'in_use'),
            watchedUntil: time,
            full: mostly(false, true),
            place: fc.option(fc.nat(133), { freq: 4 }),
            tenants: mostly<number | null>(null, 134),
          }),
          { freq: 12 },
        ),
        freeze: mostly(false, true),
        base: mostly(false, true),
        returnedBases: mostly<string[]>([], ['sha-base'], ['sha-6']),
        now: mostly(NOW, 'now'),
      })
      .map((state) => {
        const known = [state.trial?.candidate, state.trial?.against].find(
          (r) => r?.number === state.inUse?.number,
        );
        return sameRow && known ? { ...state, inUse: { ...known } } : state;
      });
  });

const inputs: fc.Arbitrary<ChooseInput> = fc.record({
  takesPart: mostly(true, false),
  limitsRev: mostly(4, 5),
  baseSha256: mostly('sha-base', 'sha-new'),
  arm: fc.constantFrom<ChooseInput['arm']>('new', 'old', null),
  remembered: fc.option(states, { freq: 2 }),
});

/**
 * Holds `check` against 6,000 random calls; it answers whether the call was one it is about.
 * `fc.assert` answers a promise: not awaited, a failure would not belong to its test.
 */
async function always(
  seed: number,
  check: (state: AutomationState | null, input: ChooseInput) => boolean,
): Promise<void> {
  let met = 0;
  await fc.assert(
    fc.property(fc.option(states, { freq: 20 }), inputs, (state, input) => {
      if (check(state, input)) met++;
    }),
    { seed, numRuns: 6000 },
  );
  // A property that is hardly ever about something proves nothing.
  expect(met).toBeGreaterThan(300);
}

const rowsOf = (state: AutomationState | null): VersionRow[] =>
  [state?.inUse, state?.previous, state?.trial?.candidate, state?.trial?.against].filter(
    (r) => r !== null && r !== undefined,
  );
const isOut = (r: VersionRow) => r.state === 'refused' || r.state === 'returned';
/** No row of this version is out, and those `choose` may answer in a trial have a readable content. */
const readable = (state: AutomationState, number: number) =>
  !rowsOf(state).some((r) => r.number === number && isOut(r)) &&
  [state.inUse, state.trial?.candidate, state.trial?.against]
    .filter((r) => r?.number === number)
    .every((r) => r?.format === def.format && checkContent(def, r.content).ok);

describe('choose and drawOpen over random states', () => {
  it('answers a content that can be read, and never one that was refused or returned', async () => {
    await always(44105, (state, input) => {
      const choice = choose(def, state, input);
      expect(checkContent(def, choice.content)).toEqual({ ok: true, content: choice.content });
      if (choice.number === 0) {
        expect(choice.content).toEqual(def.base);
        return false;
      }
      const rows = rowsOf(state ?? input.remembered);
      const same = rows.filter((r) => r.content.prompt === choice.content.prompt);
      expect(same.some((r) => r.number === choice.number && r.format === def.format)).toBe(true);
      expect(same.filter(isOut)).toEqual([]);
      return rows.some(isOut);
    });
  });

  it('never answers a candidate that is frozen, silent, on another revision or not for this tenant', async () => {
    await always(44106, (state, input) => {
      const known = state ?? input.remembered;
      const trial = known?.trial;
      // A version that is in use already is no candidate, whatever the trial says.
      if (!known || !trial || trial.stage === 4) return false;
      if (trial.candidate.number === known.inUse?.number) return false;
      const held =
        state === null ||
        known.freeze ||
        known.base ||
        !(Date.parse(trial.watchedUntil) > Date.parse(known.now)) ||
        trial.candidate.state !== 'trial' ||
        trial.candidate.limitsRev !== input.limitsRev ||
        !input.takesPart ||
        (trial.tenants !== null && trial.place === null);
      const { number, why } = choose(def, state, input);
      if (held || input.arm !== 'new') expect(number).not.toBe(trial.candidate.number);
      expect(why === 'candidate').toBe(number === trial.candidate.number);
      return held;
    });
  });

  it('counts one arm only where it counts the other, and only with the version of the arm', async () => {
    await always(44107, (state, input) => {
      const drawnNew = choose(def, state, { ...input, arm: 'new' });
      const drawnOld = choose(def, state, { ...input, arm: 'old' });
      expect(drawnNew.counted).toBe(drawnOld.counted);
      expect(choose(def, state, { ...input, arm: null }).counted).toBe(false);
      if (!drawnNew.counted) return false;
      expect(drawnNew.number).toBe(state?.trial?.candidate.number);
      expect(drawnOld.number).toBe(state?.trial?.against.number);
      return true;
    });
  });

  it('opens the draw only where the new arm gets the candidate and both arms count, if they can be read', async () => {
    await always(44108, (state, input) => {
      const { arm: _arm, ...withoutArm } = input;
      const open = drawOpen(state, withoutArm);
      const drawnNew = choose(def, state, { ...input, arm: 'new' });
      const trial = state?.trial;
      if (!open || !state || !trial) {
        // Counted without an open draw: only units drawn before the cap was reached.
        if (drawnNew.counted) expect(trial?.full && trial.stage !== 4).toBe(true);
        return false;
      }
      expect(trial.full && trial.stage !== 4).toBe(false);
      // The draw cannot see what is unreadable, but it does see what was refused or returned.
      const { number } = trial.candidate;
      expect(rowsOf(state).filter((r) => r.number === number && isOut(r))).toEqual([]);
      if (!readable(state, number)) return false;
      expect(drawnNew.number).toBe(number);
      expect(drawnNew.counted).toBe(readable(state, trial.against.number));
      return true;
    });
  });

  it('leaves a version in use that can be read only when nobody watches it in stage 4', async () => {
    await always(44110, (state, input) => {
      if (!state || state.base) return false;
      const { why } = choose(def, state, input);
      if (why !== 'previous' && why !== 'unreadable') return false;
      // The version before the one in use and the own base are watched by nothing: no trial asks
      // about them. A unit whose own arm cannot be read gets the version in use like everybody.
      const { inUse, trial } = state;
      if (inUse && readable(state, inUse.number)) {
        expect(trial?.stage).toBe(4);
        const until = Date.parse(trial?.watchedUntil ?? '') + 45 * 60_000;
        expect(Date.parse(state.now) < until).toBe(false);
      }
      return true;
    });
  });

  it('does not change its arguments', async () => {
    await always(44109, (state, input) => {
      const before = JSON.stringify([def, state, input]);
      choose(def, state, input);
      drawOpen(state, input);
      expect(JSON.stringify([def, state, input])).toBe(before);
      return state !== null;
    });
  });

  it('does not run an older version that is tried again while it is held back', () => {
    const state = structuredClone(load('starts.json').states.trial1) as AutomationState;
    const { trial, inUse } = state;
    if (!trial || !inUse) throw new Error('the start has a trial and a version in use');
    const input = { takesPart: true, limitsRev: 4, baseSha256: 'sha-base', remembered: null };
    const unreadable = { ...inUse, format: def.format + 1 };
    const frozen = {
      ...state,
      freeze: true,
      inUse: unreadable,
      previous: trial.candidate,
      trial: { ...trial, against: unreadable },
    };
    expect(choose(def, frozen, { ...input, arm: 'new' })).toEqual({
      number: 0,
      content: def.base,
      why: 'unreadable',
      counted: false,
    });
  });
});
