# Review of TADPS02a

No present case is wrong. One recorded rule was unsafe, and 14 cases were missing whose absence would have let wrong code pass. All added; no present case was changed.

Changed after the full run: `packages/server/test/advertising/policies/cases.test.ts`, `packages/server/test/advertising/policies/cases/pace.json`, `packages/server/test/advertising/policies/cases/pace-state.json`, `packages/server/test/advertising/policies/cases/pace-sums.json`, `packages/server/test/advertising/policies/cases/pace-verdict.json`, `packages/server/test/advertising/policies/cases/pace-launch.json`

Also changed: `docs/DECISIONS.md` (4 lines at the end). No frozen contract file changed.

## How it was checked

- I wrote the functions from Q41.1301 to Q41.1306 and TADP-types.md section 2 before I looked at any `expect` or `why` (a throw-away script outside the repository), and compared: 240 cases, 0 differ. The two of `fullDaily` were compared with NOTES.md section 8 only. Then I read each case with its `why`.
- I planted about 40 faults, one at a time, in that script. Those no case found are the list below.
- `types.ts` equals section 1 of TADP-types.md but for line breaks. No secret, no placeholder, no scope of another step.

## Found and changed

1. **Serious (limits money): the rule for more than 200 entries was unsafe after a 0.** The decision dropped "the first entry that is higher than the one before it". Of 1,000, 0, 500 that is the 500; then 1,000 is the last sum above 0 for longer and the account may reach 1,200 instead of 600. Every swap leaves a 0. Now: higher than the last one *above 0* before it. A DECISIONS line replaces the old one; case PM-33. PM-24 and PM-25 hold under both rules.
2. **Serious (missing case): `mayRun` for a running campaign asked with more than it has.** Code that answers yes to everything that runs passed all cases. P-64.
3. **Serious (missing cases): `judgeLaunch`.**
   - PL-20: a paused campaign that comes back with 40 % more. The claim refuses that raise, so the launch would be begun and not finished.
   - PL-21: a new campaign that is not among the items, the usual launch. Every present case had it there.
   - PL-22: the account is above its pace already; the largest is 0, never less.
   - PL-23: `until` when more fits, but not all.
4. **Medium (missing cases): `judgePace`.** PV-95 a raise of a paused campaign is held to the sum; PV-96 the largest is never below 0; PV-97 an undo is overtaken too; PV-98 and PV-99 a past end day is overtaken and cancelled by `rules_off` like a start; PV-100 neither instant passes and both are ahead (in PV-24 one of them is past).
5. **Minor (missing cases).** PS-34 an end day in flight that is past by now; PS-35 an unknown budget of a campaign that has ended; PM-32 an unchanged sum still lets old entries go.

`cases.test.ts` has a condition for each kind added; with the old case files 5 of its tests fail.

PL-20, PL-21 and PL-23 settle readings the plan leaves open; each has its line in DECISIONS.

## Open, for TADPS05a and its review (no case; neither the spec nor the plan settles it)

- **"Would fit later" with a change in flight** is tried with `pace.items`, as the text says. A start beside a pause in flight can then be `refused` for good though it would fit later without the paused campaign.
- **`PaceQuestion` has no `known`.** A running campaign with an unknown budget stands as 0, so `judgePace` alone would let a start pass beside it. TADPS05c must rely on the guard (`unknown_budget`) and should prove it for a start, not only for a raise.
- "Entries in another order give equal bytes" cannot hold for two entries of one instant, whose order is what counts (PM-12, PM-19).
- The open readings in the builder's report stand.

## Checks after the changes

- `node autobuild/steps/tadp-checks.mjs tests packages/server/test/advertising/policies/cases.test.ts`: 18 passed, ok.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each. `tsc` over the tests of `advertising` with a temporary config (removed): no error.
- `node autobuild/steps/tadp-checks.mjs scope`, `free`: ok.
- The full `pnpm verify` was not run (contract section 1: a reviewer does not).

Rule 7: no copied file, nothing for `THIRD_PARTY.md`.
