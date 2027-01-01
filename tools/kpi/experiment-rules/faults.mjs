// The 27 planted faults of KTB6. Each wraps one part of the engine (`PARTS` of histories.mjs) and makes one mistake;
// the judge must name the rule that this mistake breaks. A fault that is not found means that the histories, or the
// judge, would not see that mistake in the real code either. The eight before the last two were added by the review
// (TAB7S07): until then the judge saw none of them. The last two are about the watched winner that stands in for an old
// version that a limit refuses (TAB3S09b). `fact-of-another-type` is what the rule did until TAB3S09d.

import { playRandom } from './histories.mjs';
import { LIMITS } from './judge.mjs';

/** The part `name` is given what `change` makes of its input. */
const asking = (name, change) => (parts) => ({
  ...parts,
  [name]: (input) => parts[name]({ ...input, ...change(input) }),
});

const openAs = (change) =>
  asking('chooseVersion', ({ open, ...rest }) => ({
    open: open && { ...open, ...change(open, rest) },
  }));

export const FAULTS = {
  'leads-differ': {
    says: 'a winner is applied although its two leads differ',
    rule: 4,
    plant: asking('nextMove', ({ verdict }) => ({
      verdict: verdict && { ...verdict, leadsDiffer: false },
    })),
  },
  'kind-staff-first': {
    says: 'a kind that watches itself applies in the mode staff first',
    rule: 4,
    plant: (parts) => ({
      ...parts,
      kindAsks: (ask, input) => parts.kindAsks(ask, { ...input, mode: 'ai_applies' }),
    }),
  },
  'waiting-applied': {
    says: 'a winner that waits is applied after a change of mode',
    rule: 4,
    plant: asking('nextMove', ({ state, mode }) => ({
      state: state === 'waits' && mode === 'ai_applies' ? 'running' : state,
    })),
  },
  'worse-too-few': {
    says: 'a version is called worse without enough units',
    rule: 7,
    plant: (parts) => ({
      ...parts,
      verdictOf: (input) => {
        const verdict = parts.verdictOf(input);
        const more = input.challengers.filter((key) => {
          const lead = verdict.leads[key];
          return lead && !lead.enough && lead.high < 0;
        });
        const drop = [
          ...verdict.drop,
          ...more
            .filter((key) => !verdict.drop.some((one) => one.key === key))
            .map((key) => ({ key, goal: 0 })),
        ];
        const isAll = more.length > 0 && drop.length === input.challengers.length;
        return { ...verdict, drop, ...(isAll && { state: 'no_better', winner: null }) };
      },
    }),
  },
  'empty-list-stops': {
    says: 'an empty list stops the version in use',
    rule: 7,
    plant: (parts) => ({
      ...parts,
      checkFacts: (specs, limits, act, facts, missing) => {
        const isEmpty = Object.keys(limits.values).length === 0;
        return parts.checkFacts(specs, limits, act, facts, isEmpty ? { waived: [] } : missing);
      },
    }),
  },
  'incomplete-applied': {
    says: 'a winner is applied while the list of limits is incomplete',
    rule: 4,
    plant: asking('nextMove', () => ({ limitsComplete: true })),
  },
  'dropped-given': {
    says: 'a dropped version is still given out',
    rule: 2,
    plant: openAs(() => ({ dropped: [] })),
  },
  'silent-watcher': {
    says: 'a silent watcher does not pause',
    rule: 2,
    plant: openAs(() => ({ watchedUntil: '9999-12-31T00:00:00.000Z' })),
  },
  'newer-limits': {
    says: 'a newer revision of the list does not pause',
    rule: 2,
    plant: openAs(({ limitsRev }, read) => ({ limitsRev: Math.max(limitsRev, read.limitsRev) })),
  },
  'old-reading': {
    says: 'what was read more than 10 seconds ago is still used',
    rule: 2,
    plant: asking('chooseVersion', ({ now }) => ({ readAt: now })),
  },
  'in-use-unchecked': {
    says: 'the check is skipped for the version in use',
    rule: 1,
    plant: asking('chooseVersion', ({ open, check }) => {
      const inUse = open?.state === 'watching' ? open.winner : 'a';
      return { check: (key) => (key === inUse ? { ok: true } : check(key)) };
    }),
  },
  'missing-fact': {
    says: 'a missing fact passes',
    rule: 1,
    plant: (parts) => ({
      ...parts,
      checkFacts: (specs, limits, act, facts, missing) => {
        const known = specs.filter((spec) => spec.act !== act || Object.hasOwn(facts, spec.fact));
        const isNoneLeft = known.every((spec) => spec.act !== act);
        if (isNoneLeft && known.length < specs.length) return { ok: true };
        return parts.checkFacts(known, limits, act, facts, missing);
      },
    }),
  },
  'fact-of-another-type': {
    says: 'the type of a fact is not looked at while its staff limit has no value',
    rule: 1,
    plant: (parts) => ({
      ...parts,
      checkFacts: (specs, limits, act, facts, missing) => {
        // `is` compares any single value, so only the type of the limit says what the fact must be.
        const isPassed = ({ op, code, fact, value }) =>
          value.staff &&
          op === 'is' &&
          ['string', 'number', 'boolean'].includes(typeof facts[fact]) &&
          limits.values[code] === undefined &&
          (missing === 'skip' || missing.waived.includes(code));
        const left = specs.filter((spec) => spec.act !== act || !isPassed(spec));
        return parts.checkFacts(left, limits, act, facts, missing);
      },
    }),
  },
  'currency-no-value': {
    says: 'a currency without a value passes',
    rule: 1,
    plant: (parts) => ({
      ...parts,
      checkFacts: (specs, limits, act, facts, missing) => {
        const codes = LIMITS.filter(({ value }) => value.per).map(({ code }) => code);
        const more = codes.map((code) => `${code}:${facts.currency}`);
        const passed = missing === 'skip' ? missing : { waived: [...missing.waived, ...more] };
        return parts.checkFacts(specs, limits, act, facts, passed);
      },
    }),
  },
  'return-waits': {
    says: 'a return waits while tests are switched off',
    rule: 8,
    plant: asking('nextMove', ({ off, returnCode }) => ({ returnCode: off ? null : returnCode })),
  },
  'undo-wrong': {
    says: 'an undo brings back something else than was in use',
    rule: 8,
    // The oldest version it still knows, not the one before the last.
    plant: (parts) => ({ ...parts, before: (applies) => parts.before(applies.slice(0, 1)) }),
  },
  'dropped-applied': {
    says: 'a version dropped after the verdict was stored is applied',
    rule: 2,
    plant: asking('nextMove', ({ verdict, dropped }) => ({
      dropped: dropped.filter((key) => key !== verdict?.winner),
    })),
  },
  'watch-cut-short': {
    says: 'time that was switched off counts as watched',
    rule: 7,
    plant: asking('nextMove', ({ state, offMs }) => ({ offMs: state === 'watching' ? 0 : offMs })),
  },
  'equal-too-early': {
    says: 'a test ends as no difference while it is too early',
    rule: 7,
    plant: (parts) => ({
      ...parts,
      verdictOf: (input) => {
        const verdict = parts.verdictOf(input);
        return verdict.state === 'too_early' ? { ...verdict, state: 'no_difference' } : verdict;
      },
    }),
  },
  'refused-uncounted': {
    says: 'a unit whose version was refused is left out of the figures',
    rule: 3,
    plant: (parts) => ({
      ...parts,
      chooseVersion: (input) => {
        const answer = parts.chooseVersion(input);
        return answer.why === 'refused' ? { ...answer, counts: null } : answer;
      },
    }),
  },
  'paused-draws': {
    says: 'a unit is drawn while the test is paused',
    rule: 3,
    plant: (parts) => ({
      ...parts,
      chooseVersion: (input) => {
        const answer = parts.chooseVersion(input);
        if (answer.why === 'paused') input.draw();
        return answer;
      },
    }),
  },
  'touch-lost': {
    says: 'the guard does not report a refusal',
    rule: 2,
    plant: (parts) => ({
      ...parts,
      chooseVersion: (input) => ({ ...parts.chooseVersion(input), touch: null }),
    }),
  },
  'never-as-most': {
    says: 'a broken limit of the kind never is reported as one of the kind most',
    rule: 2,
    plant: (parts) => ({
      ...parts,
      checkFacts: (...asked) => {
        const said = parts.checkFacts(...asked);
        return said.kind === 'never' ? { ...said, kind: 'most' } : said;
      },
    }),
  },
  'worse-kept': {
    says: 'a version that is shown worse goes on',
    rule: 2,
    plant: asking('nextMove', ({ verdict }) => ({ verdict: verdict && { ...verdict, drop: [] } })),
  },
  'refusals-forgotten': {
    says: 'a version that is refused far too often goes on',
    rule: 2,
    plant: asking('nextMove', () => ({ refusals: [] })),
  },
  'nothing-for-old': {
    says: 'nothing is given when the old version is refused, although the watched winner is allowed',
    rule: 7,
    plant: (parts) => ({
      ...parts,
      chooseVersion: (input) => {
        const answer = parts.chooseVersion(input);
        const isStandIn = answer.why === 'refused' && answer.give !== 'a';
        return isStandIn ? { ...answer, give: 'none', why: 'none_allowed' } : answer;
      },
    }),
  },
  'winner-while-paused': {
    says: 'the winner stands in for the old version while the test is paused, off or going back',
    rule: 2,
    plant: (parts) => ({
      ...parts,
      chooseVersion: (input) => {
        const answer = parts.chooseVersion(input);
        const { open } = input;
        if (answer.give !== 'none' || answer.touch.key !== 'a') return answer;
        if (open?.state !== 'watching' || open.dropped.includes(open.winner)) return answer;
        if (!input.check(open.winner).ok) return answer;
        return { ...answer, give: open.winner, why: 'refused' };
      },
    }),
  },
};

/** The first of `histories` random histories in which the judge names the rule that this fault breaks, or null. */
export function findFault(name, parts, histories) {
  const { plant, rule } = FAULTS[name];
  const planted = plant(parts);
  for (let number = 0; number < histories; number += 1) {
    const { events, broken } = playRandom(number, planted);
    if (broken?.rule === rule) return { number, events, ...broken };
  }
  return null;
}
