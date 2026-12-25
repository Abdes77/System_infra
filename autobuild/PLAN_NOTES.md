# Plan notes of track T15U: for the orchestrating session

The steps are in `autobuild/plan.json`, the briefs in `autobuild/steps/`, the critics' findings in
`autobuild/PLAN_REVIEW.md`. This file holds what no builder or reviewer may do or can know.

## Before each step: the waiting rule

The runner (`ab.mjs`) does not read `waits_for`: it would issue a step whose needs are not in the branch, and the
attempts would be used up. So before each `ab.mjs next`, and before each `ab.mjs gate` that would issue the following
step, run

    node autobuild/steps/t15u-checks.mjs waits <id of the step that comes next>

- Exit 0: go on. A step without a wait also answers 0.
- Exit 1: do not call the command. Merge the branch the message names when it is finished, or pause the track.
- After such a merge: `pnpm install --offline` when the lock file changed, `pnpm contract:record`, an independent
  look at the merge, and compare the names in the next brief ("Waits for", "Read", "Interfaces") with the merged code.
  A name that differs is corrected in the brief; the behaviour stays.

Numbering of the needs as of 23 December 2026 (T15D has 14 steps, T15I has split steps such as T15IS04a). "In the branch" means the
step **and** its `<id>: review`.

| Step | Waits for |
| --- | --- |
| T15US01, 02, 03, 04a, 04b, 04c, 10, 13, 14 | nothing outside this track, once T15P (6af45bae0) and T14K (491485be2) are in the branch |
| T15US04 | T15K: T15KS03, T15KS06 (in the branch) |
| T15US05 | T15D: T15DS01, 02, 04 (registry, 1514), 06, 08, 09; T15I: T15IS01a (built), T15IS01b |
| T15US06 | T15I: T15IS04a, 05a (built), 05b, 06a (built) and T15IS04, the last of them |
| T15US07 | T15I: T15IS06 (in the branch since 25 December; the hook, runtime and block parts wait for T15IS13 and go into T15US11); through it T15DS03, 08, 09 and T12D's `store.allows` |
| T15US08 | T15I: T15IS08; T15D: T15DS04 (`documentStatus`) |
| T15US09 | T15I: T15IS09 |
| T15US11 | T15I: T15IS04, T15IS08, T15IS13 |
| T15US12 | T15I: T15IS12 |
| T15US15 | T14K, T15K, T15D, T15I, T15P merged into main, and main merged here |
| T15US16 | T15I's documents (T15IS20) |

**Which branch to merge.** T15I merges T15K, T12D and T15D (through T15DS09) into its own branch before T15IS01b. So merge T15I alone, never T15D beside it: at `T15IS01b: review` or later T15US05 can start, at
`T15IS04: review` T15US06, T15US07, 08 and 10 on the merged T15IS06 and 08, at `T15IS13: review` T15US09, 11 and 12 (T15IS12 comes before 13 in its plan). Fewer merges cost less: post.ts changes in T15IS06 and again in T15IS09, so do not merge between those two.

The proofs in `waits_for` look for the names the needs' briefs promise. When a need is merged and its proof still fails, compare the name first: the need may have chosen another one, and then the proof is corrected.

T15US04a, 04b and 04c were split off from T15US06 to 10 on 23 December 2026, so that the track builds while T15I works. They share no file except docs/DECISIONS.md.

T15US01 to T15US03 can be built at once. The runner goes in plan order, one step at a time. Only T15US02 may be
worked on ahead: its builder may use a second git worktree while T15US01 runs, because its own tests need no database.
Its result is applied to the main tree, and gated, only when the runner issues T15US02.

## K1 before T15US12

`kpi:k1` has a limit of 240 s inside `accept:run`, and main was already near it (readings of 211 to 254 s in other
tracks). After the merges and before T15US12: prune the closed test tenants (`pnpm exec tsx
tools/db/prune-test-tenants.mjs --all`), run `pnpm kpi:k1 --gate` alone, give the seconds to the builder of T15US12 in
the prompt, and report the number to the chain session for the keeper of main, who owns the speed of the whole suite.
No limit is raised and no case is dropped. In T15US15 a time-out is recorded as one, reported under `Not verified:`,
and the suite still has to run to its end with 0 leaks.

## Lines only the orchestrator writes

- **T15W's spec** (Q15.138): after T15US11, unless its report says T15W's step exists already, add the line under
  `For T15W's spec:` to `autobuild/specs/T15W/SPEC.md`.
- **`autobuild/UI_DEFERRED.md`:** after T15US16, bring the two T15U rows to the text under `For autobuild/UI_DEFERRED.md:`.
- **`autobuild/FABLE_OWED.md`:** at closing, one line with the commits for each step on tenant isolation or permissions,
  reviewed on opus at high: **T15US01, T15US03, T15US04, T15US04b, T15US07, T15US08, T15US12, T15US13**, and no other step.
  `autobuild/COORDINATION.md` section 13 says when such a line is worked off.

## Known risks

- T15P no longer needs a hosting variable before its merge: since its repair (29184e453, merged here) an app without
  `STRIPE_TAX_API_KEY` starts, logs that the tax provider is off, and every call answers `unavailable` (`key_missing`). This
  track still reaches main only after T15P does. T15US13 reports how the merged check behaves (`Deploy:`).
- T15I and T15D are not finished. On 23 December 2026 the briefs were compared with T15D through T15DS03 (69fa083e2) and T15I through T15IS01a (5b77fb8d8) as built, with
  T15I's side work, and with the briefs of both for the rest. Their corrections still to come are listed in `autobuild/side/side-PLAN-NOTES.handback.md` and `side-T15IS16a.handback.md` on T15I's branch.
- T15I's `computeInvoice` calls the tax engine inside the posting change, more than once and without the address, and its rows are one per category and rate. T15US06 therefore asks the provider beside it, before the change
  (`askTaxProvider`), and computes from the kept answer inside it (`computeProviderInvoice`). If T15I changes that function, look at T15US06 again.
- What T15I answered on 23 December 2026 is in the briefs, but not yet in its code: `preparePosting` and `writePosting` with room between, `tax_engine_missing` for any engine but `pack`, the command claimed only inside the change, `taxRowKey` and `basesOf` in a new rows.ts (its place is assumed to be
  packages/server/src/invoicing/), one caller of `creditAmounts` in compute.ts, buyer fields of a credit note from the invoice, `credit_mismatch`, `hidden_field`, locks in ascending id order. The proofs of T15US07 and T15US09 test these names. Compare them at the merge.
- Order 79 of the board (23 December 2026): the rule "no new UI until the mock-ups" is over. Rows already in `autobuild/UI_DEFERRED.md` stay and are built by part 59. Nothing changes here until the chain session writes that pull request 159 is in main; from then on steps not yet built build their screens with the feature and add no new rows. The "ready" message lists this track's deferred rows.
- **At the next merge of main** (0f71ee65 or later): `pnpm lint` refuses a promise in test code that is neither awaited nor returned (`fc.assert` included): await it; `FIELD_TYPE_KEYS` holds `legalEntity`, so every list or switch over field types needs its entry, and the WHOLE of packages/server's tests runs after the merge; K1 has its own configuration, a new isolation file goes into a list of tools/kpi/k1-selftest.mjs or into `LEFT_OUT` with a reason (docs/HOWTO.md); `.dependency-cruiser.cjs` has one rule per folder: keep main's structure.
- `t15u-checks.mjs verify` rebuilds `erp_test` first (board orders 165 and 166). Before that a full verify took 1,632 to 2,232 s here, and 1,857 s on the new database of 24 December.
- **A test clash that is not ours:** `packages/db/test/generated/apply.test.ts` "skips platform rows without a placement" fails when `packages/db/test/migrate/invalid-index.test.ts` runs at the same moment: that file's `migrate({ target: 'test' })` passes no tenant ids, handles the other test's row first and clears `ddl_pending`. Seen once (23 December), reproduced with a script. Change neither test here; record it and run the verify again.
- Parked on 24 December 2026 after T15US04c: every step left waits for T15I (T15US05 for T15IS01b). First full verify on a rebuilt `erp_test`: 1,602 s.

## Points only the owner could settle, with the default that is built

1. A buyer without a country on a US company's invoice counts as a buyer in the US.
2. With `finance.tax_provider` off, a US company cannot post invoices (it is refused, never posted without tax). Credit notes
   of invoices already taxed by the provider still post.
3. A US credit note holds only lines of the invoice it credits, with that invoice's tax.
4. Tax quotes on drafts: 2,000 per workspace and day, changeable per workspace. Posting is never limited.
5. A draft edited while it waits ends its wait without a message; the person posts it again.

## Edits of briefs and merges: only while the run is paused

The gate restores every file under `autobuild/steps/` that changed while a step was open and counts a failed attempt
(T15US03, attempt 1, was lost that way on 23 December 2026 and not through its builder). So run
`node autobuild/ab.mjs pause <reason>` before the review gate that ends a step, then gate, merge or edit, commit, push,
`resume`, `next`. Compact the test database before a full verify, while no test runs:
`su postgres -c "vacuumdb --full --analyze -q -d erp_test"`.
