# TAB3S09b · The watch of a tenant's tests

## Outcome

The hourly job of a tenant watches its own tests by the same rules: wanted returns first, then what `nextMove` says, the confirmation for 3 hours last. When the job does not run for 3 hours every unit gets the old version. And in both homes: when a limit stops the old version while an allowed winner is in use and watched, the winner is given instead of nothing.

## Read

- autobuild/steps/TAB3-common.md
- packages/server/src/experiments/{watch-input,tenant-tick,tenant-apply,tenant-store,moves,policy,touch}.ts and `steps/`; packages/server-admin/src/experiments/watch.ts and steps/{returns,watch}.ts
- packages/server-admin/test/experiments/guard/{home,watch}.ts (frozen), tenant-guard-home.ts; packages/server-admin/test/experiments/watch.test.ts
- packages/server/test/isolation-jobs/experiments.ts; the wrapper `experiment_touch_counts`
- for "When a limit stops the old version": packages/experiment-rules/src/{guard,contract}.ts, test/guard.test.ts, `guardCall` and `guardSelf` of test/cases-run.ts, the cases with `watching` in test/cases/guard.json, test/histories.test.ts; tools/kpi/experiment-rules/{judge,faults,histories}.mjs (`act` in the first and the last); packages/server/src/experiments/guard-run.ts from `openAsk` on; packages/experiments/src/page.ts; `TAB3 attack 14` in packages/server-admin/test/experiments/guard-attacks.test.ts

## Owns

- packages/server/src/experiments/tenant-watch.ts and steps/{returns,watch}.ts (new); one line each in `TENANT_TICK_STEPS`; index lines; in moves.ts only what both homes gain; what the platform's `watch.ts` has that both homes need moves into watch-input.ts or moves.ts
- packages/server/test/experiments/tenant-watch.test.ts (new); added events in isolation-jobs/experiments.ts; `watch` in tenant-guard-home.ts (story GS43 needs a lasting loss of the feature; `withoutFeature` there gives it back after one ask), the group `watch` in tenant-guard.test.ts
- for the rule: `chooseVersion` in packages/experiment-rules/src/guard.ts and the comments of `GuardInput` and `GuardAnswer` in contract.ts; **added** cases in test/guard.test.ts and test/cases/guard.json, two added histories in test/histories.json, `guardSelf` in test/cases-run.ts; tools/kpi/experiment-rules/{judge,faults}.mjs and the count of planted faults in tools/kpi/test/experiment-rules.test.ts; `pageArm` in packages/experiments/src/page.ts with **added** cases in test/page-run.ts; the comment of `run` and `runForPage` in guard-run.ts where it no longer holds; an added case each in packages/server/test/experiments/{arm,tenant-arm}.test.ts; one line in docs/DECISIONS.md

## Interfaces

```ts
/** What one tick does with one test; the hourly job and a kind may call it. Design 7.3 names `tickTenantTest` for figures and watch together. */
export function watchTenantTest(db: TenantDb, actor: Actor, testId: string, now: Date): Promise<Move['do']>;
```

- Moves, order and conditions are those of TAB3S09a, with the cases no story tells; every move is one `commitChange` with the system actor and `by: 'watch'`, `apply` with `by: 'ai'`, each with the `rev` that was read.
- The steps stand in `TENANT_TICK_STEPS` as TAB3S05 says: `returns` first of all, `watch` after `recheck` and before `resendIndexStep()`, so that a slow or absent platform does not hold up a return. A step gets `(ctx, now)` and answers `{ again }`; `again` runs every step anew a second later, so it is answered only while a full slice was done. The steps run only when `tenantWork` (work.ts) found something; an open test is enough. What is the same moves from `watch.ts` into watch-input.ts or moves.ts, never copied.
- `tickTenantTest` belongs to TAB2 and TAB3 together. When TAB2 is in the tree, call `watchTenantTest` from it after the figures. When it is not, do not make `tickTenantTest`: the job's step calls `watchTenantTest`, and one comment marks the place. The verdict is `tenantVerdictOfTest` of TAB3S08b, null until TAB2 is there.
- Refusals: `experiment_touch_counts(tenant, test, since)`; units from the tenant's own table. When the platform cannot be read (mode, list, switch, counts) nothing is decided on figures and nothing is confirmed, but a wanted return is still done: it needs nothing of the platform.
- **Telling staff.** Staff's alert rules read platform tables only, and a tenant's test shows them state and outcome through its index row. Two things are not in it: a winner of staff that turned worse, and an undo that was blocked. The watch reports them through `experiment_touch` with the reserved codes `engine.worse` and `engine.undo_blocked` (`p_never` false), once per event `worse` and once per blocked undo. They carry no figure and are no refusals, and the version they name is the winner, never `a`: a touch of `a` raises an alert of its own.
- The job ends after its one query (`tenantWork`) when the tenant has no open test, nothing moved lately and no old units, and with those two alone the new steps ask one query each at most. It watches `ctx.signal`, uses at most the share of the 20 seconds the other steps leave, and goes on at the next run where it stopped (oldest confirmation first). A run for tenant A touches nothing of B.

## When a limit stops the old version (open finding 5 of TAB3S07, taken by default)

**What is wrong.** A list for kinds of the tenants is not held against their tests when it is saved. When it breaks `a` and not the winner that is in use, `a` is refused after the recheck, and a unit drawn into `a`, or into a challenger that is out by now, gets nothing: one in ten, for the rest of the 14 days.

**The decision.** While a winner is watched, an act that is due to `a` and that a limit refuses for `a` is done with the winner, when the limits allow the winner that act. By the four criteria in their order:

1. *No act passes a limit*: the winner is asked with the same check for this very act; refused too, nothing is given.
2. *The watch and the return stay*: no test ends early, no share, state or time changes. A touch and a worse figure still send the winner back. Rejected for this: ending the test with the winner kept (the reviewer's idea), because nobody would take it back any more.
3. *Nobody is left with nothing while an allowed version is in use*: the winner is that version.
4. *The smallest change*: one line in `chooseVersion`. No new state, move, column or migration. Rejected as larger: a stage that gives `a` nothing (units that have `a` would still get nothing), and a new kind of end.

**The rule**, in `chooseVersion`: after the check of the version that is due failed, one other version is asked: `a` when it was a challenger's turn, as today; **the winner in use when it was the turn of `a`**, and only after lines 2 to 4 let the test through and the winner is not dropped. The answer is then the winner, `why: 'refused'`, the touch of `a` as today, `counts` the version the unit drew (design 5.1, line 7: leaving it out would thin out one side). So `check` is still asked at most twice, and never a third version. Off, returning, paused: as today `a` or nothing, because the winner may not be given then. That holds too for the time from the save to the next hourly run: a version that was not checked against the newest list is not an allowed one (design 5.7, rule 2).
`pageArm` says the same for a page, which has no rules of its own: a version that is not in `allowed` becomes `a`, when that is not in it either `current`, when neither is in it `none`; after `validUntil` still only an allowed `a`.

**What stays as it is, and is written into the decision line**: units of `a` that act with the winner make the two sides more alike, so a worse winner is shown worse later or not at all in that time; what was counted before stays. And a return puts `a` back although the list stops it: then nothing is given until staff change the list or what is in use, and `experiment_none_allowed` (critical) tells them. The return is kept all the same, because criterion 2 stands above.

**Its proof.** No existing case, history or assertion of the package changes; the gate looks (`added-only`). Tried on a copy when this was written: the 79 cases and 24 named histories hold, the 24 faults are found, and 20,000 random histories of KTB 6 reach the new line 47 times without a broken rule. Beside the cases:
- a property in guard.test.ts: while `watching`, nothing off, returning, paused or dropped, `none` is answered only when both `a` and the winner were refused, or a challenger that is not out and `a`
- `guardSelf` gets stricter by the one new pair: a second question is `a`, or it is the watched winner after `a`
- KTB 6: the judge calls it rule 7 when nothing is given although the watched winner is in use, was not taken away by one of lines 2 to 4 and no limit refuses it this act; it works that out itself, as everything there. Two planted faults, so 26: the old version refused and nothing given (rule 7), the winner standing in while the test is paused, off or going back (rule 2); each with its shortest named history in histories.json (put it before the last entry, so that git shows added lines only)
- arm.test.ts: a platform test whose act breaks a limit for `a` and not for the winner, also with `fresh`. tenant-arm.test.ts: a new list that stops `a` alone, before the recheck (nothing), after it for units of `a`, of a challenger that is out, of the winner and for nobody, each the same from `tenantArmFor` and from `tenantArmsFor` with `pageArm`, with version, `counts` and stage; a list that stops both. tenant-watch.test.ts: with such a list a worse figure still sends the winner back, and the 14 days still end as `applied`
- the line for docs/DECISIONS.md: `- TAB3S09b (taken by default; it changes design 5.1, lines 6 to 8): …` with the decision, the two rejected ways and "what stays" in your words

- The same as in TAB3S09a for an `apply` refused because somebody changed what is in use during the test: the tenant's test ends as `stopped`, code `changed_since`. With a case.

## Done when

- `needs TAB3S09b` passes; `told tenant watch …/tenant-guard.test.ts` passes (5 stories), and the groups before it still do
- `tenant-watch.test.ts` has the cases of watch.test.ts that a tenant can have, and: one audit row and outbox entry per move and none for a confirmation or `stay`; the platform out of reach with and without a wanted return; 2 hours 59 and 3 hours 1 without a run; the two reserved codes counted once; a signal that ends in the middle
- the section above is built with every line of its proof; the gate runs the tests of `packages/experiment-rules`, KTB 6 and its planted faults in any case; a rule you need is added there (TAB3-common.md, "Rules"), never written into a file of this step
- `pnpm test packages/server/test/isolation/jobs.test.ts` passes with a watched apply in A, B and C (A's run returns A's only); `pnpm test:split packages/server/test/experiments` passes
- `pnpm test packages/server/test/experiments packages/server-admin/test/experiments`, the three phases and one full `pnpm verify` exit 0
- the report has `Verify: exit 0 in <n> s`, `Verdicts:`, `Rule 14:`, `Settled details:`, `For later steps:`

## Out of scope

- Figures (TAB2), the platform's tick, alerts. No review follows: TAB3S14 reviews it.
