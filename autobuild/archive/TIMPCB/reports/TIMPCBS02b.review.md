# Review of TIMPCBS02b · Matching: proposing and revising

Three problems found and changed; none blocks the step.

1. **Medium: an options item could point at an old field.** On a revision an options item kept its `objectId` also when the
   wish with its key now names another field (a new plan), while `optionIds` and `mapTo` followed the new one. TIMPCBS04 would
   have added the options to the old field. The `objectId` is now always the field the wish names, as the brief says.
   `match.ts`; test `revise: ... gives a set of options the id of the field its wish names now`.
2. **Low: `detail` named options that are not added.** An options item the person set to `map` without `order` listed the missing
   labels as if they were added. It is now empty. `match.ts`; asserted in `keeps a chosen set of options, ...`.
3. **Low: slow on many choice fields of one name that have no room for each other.** 500 wishes against 500 live fields, 101
   options each, took 17.8 s, most of it normalizing the same labels again. `hasRoom` in `fields.ts` now keeps the key of
   each wished option: 3.9 s. No test: a time limit in one would be unreliable, and the result is unchanged.

A line in `docs/DECISIONS.md` records 1 and 2. No frozen contract file was changed.

## Left as it is

- Case 3 is still quadratic (every wish asks every field of its name for room), which "linear work" in the brief does not
  allow. It needs hundreds of choice fields with one name on one type and over 100 options each. 1,000 wished types of
  one name with such a field each: 4.5 s. TIMPCBS05 (hardening) or a limit on the wishes in TIMPC should settle it.
- For TIMPCBS04: an options item set to `map` with a `mapTo` other than its `objectId` keeps it, and its `optionIds` are those of
  `objectId`. `setupOps` must refuse it (`not_fitting`).

## Checked

- The diff against the brief, P4, P6, P10, P11 and the plan review's lines 1 to 4; the tests of every "Done when" item, read in full.
- A generator of my own, not kept: 30,000 set-ups with up to four random choices each. Every revision made twice gave an equal
  result without a new id; no `map` without `order` named an unknown option; no proposed field `map` pointed at nothing; no
  field got more than 200 options. It ran on the final code.
- `node autobuild/steps/timpcb-checks.mjs tests 70 'matching:>=15' 'revise:>=9' 'hostile:>=10' 'review 5:'` -> `104 tests passed`, ok;
  `types` and `pure` ok.
- `pnpm verify`, one full run on the final code -> `verify: ok in 1591.6 s`, `exit 0`; typecheck, lint and check ran as phases of it;
  50,844 tests passed, none failed, 46 skipped.
- Rule 14: no file copied, no package added, so no row in `THIRD_PARTY.md` is due.

Verify: exit 0
