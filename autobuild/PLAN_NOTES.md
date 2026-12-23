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

| Step | Waits for |
| --- | --- |
| T15US01, 02, 03, 10, 13, 14 | nothing outside this track, once T15P (6af45bae0) and T14K (491485be2) are in the branch |
| T15US04 | T15K: T15KS03, T15KS06 |
| T15US05 | T15D: T15DS01, 02, 04; T15I: T15IS01a |
| T15US06 | T15I: T15IS04, T15IS05; T15K: T15KS03 to T15KS05 |
| T15US07 | T15I: T15IS03, T15IS06, T15IS13 (with T12D's `store.allows`) |
| T15US08 | T15I: T15IS08 |
| T15US09 | T15I: T15IS09 |
| T15US11 | T15I: T15IS04, T15IS08 |
| T15US12 | T15I: T15IS12; T15K: T15KS07 |
| T15US15 | T14K, T15K, T15D, T15I, T15P merged into main, and main merged here |
| T15US16 | T15I's documents (T15IS20) |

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
  reviewed on opus at high: **T15US01, T15US03, T15US04, T15US07, T15US08, T15US12, T15US13**, and no other step.
  `autobuild/COORDINATION.md` section 13 says when such a line is worked off.

## Known risks

- T15P no longer needs a hosting variable before its merge: since its repair (29184e453, merged here) an app without
  `STRIPE_TAX_API_KEY` starts, logs that the tax provider is off, and every call answers `unavailable` (`key_missing`). This
  track still reaches main only after T15P does. T15US13 reports how the merged check behaves (`Deploy:`).
- T15I, T15D and T15K were not finished when the plan was written: names of their code come from their specs and design.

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
