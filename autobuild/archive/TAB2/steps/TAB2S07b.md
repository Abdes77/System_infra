# TAB2S07b · The tenant's tick, and the whole path in both homes

Needs in the tree: tracks TAB1 (as far as the chain session named a commit) and TAB7, both merged at the commits the chain session named. Prove it first: `node autobuild/steps/tab2-checks.mjs tree TAB1S08 TAB7`. Names quoted from TAB1 come from its briefs, written before some of its steps were built; they are to be checked against the code first; the code wins.

## Outcome

The hourly job of a tenant measures its due units and keeps its verdicts, and a kind can run one test's tick itself. Then the whole path runs once in both homes, from a drawn unit to a report, and what does not fit together is repaired here.

## Read

- autobuild/steps/TAB2-common.md, autobuild/steps/TAB2-figures.md
- packages/server/src/experiments/{tenant-tick,tenant-measure,tenant-report,totals,index}.ts and steps/*.ts (`TenantTickStep`, `TENANT_TICK_STEPS`); packages/server-admin/src/experiments/figures.ts (the other home)
- docs/HOWTO.md: "Do bulk work in slices"; packages/server/test/isolation-jobs/{README.md,experiments.ts}
- packages/server/test/experiments/{tenant-tick.test.ts,measured-kinds.ts}

## Owns

- packages/server/src/experiments/figures.ts, one or two entries in `TENANT_TICK_STEPS`, index lines; packages/server/test/experiments/tenant-figures-tick.test.ts, packages/server-admin/test/experiments/whole-path.test.ts (new); the entry `experiments.tenant-tick` in packages/server/test/isolation-jobs/experiments.ts (units with results, totals)
- repairs of seams in the files of TAB2S03a to TAB2S07a, each with a test
- when TAB3's watch is in the tree: one connecting line per home (below)

## Interfaces (design part 43, 7.3)

```ts
export const tenantFiguresStep: TenantTickStep;   // name 'figures'
/** One test, now: due slices while the time lasts, then its verdict. A kind may call it after it handed in totals. */
export function tickTenantTest(db: TenantDb, actor: Actor, testId: string, now: Date, opts?: { commit?: typeof commitChange; signal?: AbortSignal }): Promise<TestReport>;
```

- The job still ends after **one** query when the tenant has no open test and no old units (TAB1's test counts the statements; it stays green).
- The step goes over the tests of `dueTenantTests` (only kinds with `measure`), the one that waits longest first, one slice each in turn, at most 10 seconds and until `ctx.signal` ends; a test whose slice failed is left out for the rest of the run and reported by its kind and a code. Then `keepTenantVerdict` once per open test, also when no total changed (a day may have passed or a version been dropped), and once for one that ended.
- It answers `{ again: true }` **only when this run settled or postponed at least one unit and a test that did not fail still has due units**. The units themselves say where to go on, so no position is kept. Without that rule a kind that always throws would run the job again without a pause, for ever.
- **Missing results are told here too** (Q43.202): when a tenant's test has more than 2 % missing, the step reports it with `throttledReport`, the kind and the code `experiment_figures_missing`, once per test and day. No figure, name, unit or tenant is in it. There is no fleet alert for a tenant's test, because the platform holds no figure of a tenant; write that as a decision.
- `tickTenantTest` measures at most 10 slices, keeps the verdict and answers `tenantReportOf`. Track TAB3's watch belongs after the verdict: leave one clear place there and in the platform's verdicts step.
- **When `packages/server-admin/src/experiments/watch.ts` is in the tree** (TAB3 merged first), read that file and its twin in packages/server, and connect them: one line per home at that place that hands the newest verdict to the watch in the way TAB3's code asks for it, unless TAB3's own step in the list of the tick does it already. Change no file of TAB3. One case per home: figures that turn worse bring the previous version back. If a change inside watch.ts would be needed, write it under `Plan changes needed:` instead. When it is not in the tree, TAB3 makes the connection; write the name of the place under `For later steps:`.
- In `tickTenantTest` a test of another tenant is `not_found`; a tenant without `experiments.core` is refused by the caller, not here.
- `whole-path.test.ts`, once for each home with the measured stand-in kinds: create, start, draw 1,000 units, give them results after their time (some late, some never, some refused `a`), grow the shares, ticks in between and two at once, handed-in totals for a second goal, until `winner`; the report's numbers equal a plain count over the planted results, made in the test.

## Done when

- `node autobuild/steps/tab2-checks.mjs named 'tenant tick: a verdict|goes on with the rest|a kind that always throws ends the job|an open test without measure ends the job|missing results are reported once a day|one query when nothing is there|tickTenantTest answers the report' packages/server/test/experiments/tenant-figures-tick.test.ts packages/server/test/experiments/tenant-tick.test.ts` and `node autobuild/steps/tab2-checks.mjs named 'whole path on the platform|whole path in a tenant' packages/server-admin/test/experiments/whole-path.test.ts` pass
- `pnpm test packages/server/test/isolation/jobs.test.ts` passes: the job for A with events naming B and C, the same kinds of rows with due units in A, B and C; only A's totals change
- `pnpm test packages/server-admin/test/experiments packages/server/test/experiments packages/server-admin/test/fleet`, `pnpm test:split packages/server/test/experiments` pass
- the three phases and one full `pnpm verify` exit 0
- the report has `Verify: exit 0 in <n> s`, `Repaired:` (each seam, or "none"), `Plan changes needed:`, `Rule 14:`, `Settled details:`, `For later steps:`

## Out of scope

- Procedures (TAB2S08); speed at full size (TAB2S11).

## For the reviewer

You review TAB2S07a and this step together, for correctness (isolation is TAB2S09's): `git log --oneline -E --grep='^TAB2S07[ab]: '` names both commits, autobuild/steps/TAB2S07a.md is the other brief.

- Follow one unit from the moment it falls due to the verdict that counts it, on the platform: is five minutes true when 200 tests are due, when one kind is slow, when the cron route gives 12 seconds?
- The cursor of the verdict pass and its `seen`: a tick that is killed between keeping a verdict and moving the cursor; a test that starts, ends or gets a stage in the middle of a pass; two processes.
- Fairness: which test could wait for ever? What does a kind that throws, answers null for everything or never answers do to the others, to the budget and to the job's `again`?
- `whole-path.test.ts`: does the plain count share code or a mistake with the engine?
- The alert at the edge of 2 %, and that it goes away.
