# TIMPCS03 · Review

Verify: tests of the changed parts, typecheck, lint, check exit 0

The work is sound. Four gaps in the cases are repaired. In each, a check could have been left out by a later step and every case would still have passed. No case that was there was
loosened. Nothing outside the step's own files and `docs/DECISIONS.md` was changed.

## How it was tried

A temporary stand-in of `propose`, `get`, `save`, `ops` and `settle` in front of the test app, now deleted. It was written anew, not from the builder's report. It used the real functions
wherever they exist: `accessFor`, `targetsFor`, `wishesOf`, `proposeSetup`, `reviseSetup`, `setupOps`, `placesOf`, `checkPlan`, `savePlan`. With it all 23 cases passed, so they can be met by
code that keeps to the interfaces of TIMPCS04 to TIMPCS06. Then 33 variants with one thing left out or added were run. Before the repairs 28 of the first 30 turned a case red. The two that did
not are problems 1 and 2. Problems 3 and 4 were found by reading, and the three variants for them were run after the repair. All 33 now turn a case red.

## Problems found

1. **Medium, case 56, `settle.ts`: the target of a mapped item was never attacked.** Only its options were. A `settle` that does not look at `mapTo` at all passed every case, although the case
   speaks of "an object of the same id but another kind or type". Added: a new type mapped to a role and to a field; a new field mapped to a record type, to a number field, to a text field of
   another record type and to an id that stands nowhere. Each is `not_published` with that item's key.
   Without the check, `checkPlan` still refuses the ones tried, but as `VALIDATION` and without saying which item it is.
2. **Low, case 53, `ops.ts`: a rule taken back by a later operation was not seen.** `roleFaults` added up the rules of all updates of a role, but an update replaces the whole body. Operations
   that give a role the new type's rule and then write the role without it passed. Now the last update counts.
3. **Medium, case 54, `ops.ts`: a missing feature together with a problem was not asked.** The brief wants "the same" for an item with a problem and for a set-up that is too large, but both were
   tried with missing grants only. `ops` that works out the grants from the items and forgets the feature `builder` (D34) would have told such a person of the problem. Added to both tests.
4. **Low, case 54, `ops.ts`: a look that does not fit was not asked.** The grant `config.edit.pages` was only tried on a set-up without a problem. Added to the test of the set-up that is too large.

One line in `docs/DECISIONS.md`, in the section of the track: the answer for a mapped item with a wrong target.

## Checked, no change needed

- `world.ts`: the row has the sentinel and comes back the same when seeded again; the table is emptied first.
- The mount file filters nothing and has no case of its own; the name of the switch stands only there and in `.env.example`.
- Case 57: whole views are compared, `get` too; `full` shows that the hidden things do meet the plan. Case 58: the answer, the view and the row. Case 55: draft, published version and all tenant rows.
- `save`: unknown, hidden and read-only targets are compared byte for byte, and nothing of a refused save is kept.
- No secret, no copied file, no new dependency. No frozen contract file and no path under "Do not change" is touched by the step's commit. The other files in the range of the diff come from the
  merge of main (3e1a8d58bc) and were not reviewed here.

## Commands run after the changes

- `pnpm test` on `intake-setup.test.ts`, `intake.test.ts` and `tables.test.ts` of `packages/server/test/isolation`: 3 files, 708 tests passed.
- `node autobuild/steps/timpc-checks.mjs red`: exit 0, `timpc-checks red ok`.
- `pnpm kpi:k1 --gate`: exit 0, `K1: 0 leaks (4649 cases, 0 failed; tenant tables covered 158 of 158; tenant procedures covered 354 of 354; tenant jobs covered 79 of 79)`.
- `node autobuild/steps/timpc-checks.mjs static`: typecheck, lint and check exit 0. Run once, last.
- The whole `pnpm verify` was not run here; the brief leaves it to GitHub.

Changed after the whole run:
- packages/server/test/isolation/intake-setup-cases/ops.ts
- packages/server/test/isolation/intake-setup-cases/settle.ts
- docs/DECISIONS.md
