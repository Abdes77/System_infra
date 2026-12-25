# TAB6S05b · The kind `text`, registered with its way into use, and its goals for the staff

## Outcome

Texts are a kind of test: the engine can start a test of a group, hold its versions to the limits, count what companies paid, put the winner into use and take it back (Q43.602, Q43.607). Staff can ask for goals filled with what such companies really paid until now, as totals nobody can trace to one company. The id of a deleted company is in no row of these tests, and it still counts.

## Read

- `node autobuild/steps/tab6-needs.mjs tree` must exit 0 first
- autobuild/steps/TAB6-common.md; packages/server/src/experiments/kinds/{text-rules,text-in-use}.ts; packages/server-admin/src/experiments/texts.ts
- packages/server/src/experiments/{kinds.ts (`TestKind`, `defineTestKind`),goals/revenue.ts,index.ts}, baseline.ts (`figuresOfSample`, `figuresWithoutPayers`); packages/server-admin/src/experiments/{applies.ts,apply.ts,baseline.ts}
- packages/server/src/jobs/index.ts (`registerServerJobs`), packages/server-admin/src/index.ts (head: `registerLifecycleRestoreGuard()`)
- packages/server-admin/test/experiments/{apply-kinds.ts,apply.test.ts} (`dyingAfter`, how a test is started, applied and undone), packages/server/test/experiments/priced-kinds.ts (`saveList`)
- packages/db/migrations/platform/0644_billing_notices.sql (`tenant_id`, `kind`, `sent_at`) and 4300_experiments.sql, `experiment_units` (key `test_id`, `unit`)
- packages/server-admin/src/lifecycle/delete.ts, from `delete from platform.tenants` to the end of the transaction (as TAB2 left it: `lockTenant` first, `keepDeletedSignups` last); packages/server-admin/src/revenue/deleted-signups.ts and 4314_deleted_signups.sql; packages/server-admin/src/restore/outside.ts (~60 to 75); packages/server-admin/test/tenant-access/logged.test.ts (~560 to 585)
- the lists that name every staff procedure: autobuild/steps/TAB6S05a.md, section "Read"

## Owns

- packages/server/src/experiments/kinds/text.ts (new) with its exports in ../index.ts; one line each in packages/server/src/jobs/index.ts and packages/server-admin/src/index.ts; packages/server-admin/src/experiments/{texts.ts,text-goals.ts (new)}
- `experiments.texts.goals`: the admin contract, procedures/experiments-texts.ts and index.ts, audit.ts, its names in the lists; one statement in packages/server-admin/src/lifecycle/delete.ts and its test; packages/server-admin/src/restore/outside.ts when `experiment_units` lacks its line; packages/server-admin/test/tenant-access/logged.test.ts: **added names only** (`index.ts`, `procedures/experiments-texts.ts`)
- packages/server/test/experiments/text-kind.test.ts, packages/server-admin/test/experiments/{text-life.test.ts,text-goals.test.ts} (new); vitest.config.ts: `text-life.test.ts` in `ALONE_FILES` (TAB6-common.md, "Tests that share the texts"); what needs no commit goes into text-kind.test.ts

## The kind

```ts
{ key: 'text', family: 'text', scope: 'platform', delivery: 'drawn', watchedBy: 'engine',
  confirmsMissing: false, acts: ['send'], limits: TEXT_LIMITS, minDays: 14, maxDays: 90,
  exampleSubject: 'mail.trial_ending',
  goals: () => [revenueGoal({ days: 30, longestTrialDays: 0, currency: 'EUR', … }), paidGoal(30 * 24, …)],
  current: (read, subject) => textInUse(read.platform, subject),   // `TextContent` is an interface: it needs a cast to `Json`
  subjects: async () => TEXT_GROUPS.map((g) => g.key),
  facts: async (read, version, act, input) => textFacts(version, act, input, act === 'use' ? await forbiddenWords(read) : []),
  measure: (read, goal, units) => isRevenueGoal(goal) ? measureRevenue(read.platform, goal, units) : measurePaid(read.platform, goal, units) }
```

- Q43.602, quoted: "unit: the company (tenant id), which keeps its wording for every mail of the group. Winner goal `revenue_30d` (what the company paid in the 30 days after the mail, `measureRevenue` for a company), shown `paid`." The unit is the bare tenant id in lower case: that is what `measureRevenue` takes for a company.
- `longestTrialDays` is 0: the days count from the mail, not from a signup. Currency `EUR`: the platform's reference currency (`REFERENCE_BASE` of money/rates.ts, the ECB's); amounts in others are turned at the day's rate.
- **`forbiddenWords(read)`**: the list saved for `text_words_never`, from `read.platform.experiment_policy('text')`, always through the reader it is given (at a start and an apply that is the open transaction, never a second connection). A read that fails throws: the engine then refuses with `fact_missing`. While a new list is being saved the reader still answers the old one; that is why the fact also holds the text's own words (TAB6S03a).
- **Built-in words changed by a deployment** while a test is open: `current` answers another `builtIn`, so `isInUse` is false, and a start and an apply answer `changed_since`. The engine asks this at a start and an apply only. The watcher therefore ends the test (`stopped`, code `changed_since`) only when it would itself put a winner into use (mode *the AI applies*). In every other case the test runs on, and its sides mix old and new built-in words; a winner that waits for staff ends as `declined` after 30 days. Do not change the engine for it: the rule for builders is in HOWTO (TAB6S08b). Prove each case with an injected catalog, and write what happens in `watching` under `Settled details:`.
- The baselines `goals()` must hold without asking a database: from `figuresWithoutPayers({ seatMinor: 2500, payShare: 0.1, days: 30, unitsPerDay: 0, n: 0 })`, with a comment that they are placeholders for a test made without goals.
- `measure` needs `erp_admin` (`revenue_of`); it runs in the platform's tick only.
- **Registering**: `registerTextKind()` is safe to call again (`testKind('text')` is asked first) and is called by `registerServerJobs()`. In the staff package one function, `registerTexts()` in packages/server-admin/src/experiments/texts.ts (a folder that tools/checks/experiments-imports.mjs allows), calls it and `registerPlatformApply('text', textApply)`; packages/server-admin/src/index.ts imports that one name from './experiments/texts.ts' and calls it, and itself names nothing of the engine. `packages/server/src/experiments/index.ts` itself "registers no kind". A failure to register is reported and never stops a process (`defineTestKind` does that).
- `textApply` gets the type `ApplyFns<SqlRunner>`.

## Baselines from the mails themselves

`textGoals(subject: string, now: Date): Promise<readonly Goal[]>` in text-goals.ts: the engine's own baseline of a revenue goal looks at people who signed up, which is another crowd than companies whose trial ends. So: the companies whose first notice of the group's kind (`trial_ending`, `payment_failed`) was sent in the last 180 days and at least 30 days ago (`platform.billing_notices`, the newest 5,000), each a unit with `seenAt` = `sent_at`; `measureRevenue` as `erp_admin`; for `trial_ending` the companies that are gone (next point); `figuresOfSample('amount', values, perDay)`; the goals of the kind with these four figures, and `paid` with the share that is not zero. 
- **The companies that left must count, or the figure is far too high.** The deletion removes the company's `billing_notices`, and every unpaid trial is deleted about two months after its signup: a sample of `billing_notices` alone would soon hold almost only companies that paid. TAB2 repaired the same fault in its own baseline (15774e4fd). So for `trial_ending` add a value of 0 for each of the `people` in `platform.deleted_signups` whose `signed_up_at` lies between 180 and 30 days ago (those whose company was deleted and paid nothing; one person stands for one company), and count them in `perDay` too. For `payment_failed` nothing is added: a failed payment never closes a company, so few of them are deleted. Both are approximations for planning a test, not for its result: say so in the comment, with what they leave out (a company that paid and was deleted; a signup some weeks before its mail).
- **Totals only**: with fewer than 50 values or fewer than 10 companies that paid, the goals of the kind as they are; the two caps, which are single companies' amounts, are rounded up to two significant digits, so that no figure in the answer is what one company paid. A notice that lapsed is marked sent too and cannot be told apart: say so in the comment.

**TAB4's hook for past figures, only when it is in the tree** (`git grep -n 'past?' packages/server/src/experiments/kinds.ts`; planned as TAB4S03d, an optional member of `Proposer`; the form in the tree is right when it differs):

```ts
past?(read: Reader, subject: string, goal: Goal, window: PastWindow): Promise<PastFigures | null>;
// PastWindow { from: Date; until: Date; rows: number }   PastFigures { n, sum, squares, hits: number; from, until: string }
```

It says whether a test of the AI is worth starting; it never reaches a verdict. **In the tree**: the sample above becomes one function for both uses, and `textPast` with this signature gives its totals: the days and rows of the window instead of 180 and 5,000, each value cut at `goal.capMinor` as the totals of a test are (a share: 0 or 1), measured values only (never `figuresWithoutPayers`), null under 50 values. The sample is staff code and the kind is not, so `registerTexts()` hands `textPast` to kinds/text.ts; a process that got none answers null. TAB6S06 hangs it into `propose`. TAB4 refuses figures over 30 days old and this goal is read 30 days after the mail: when by the comment in kinds.ts every answer would be too old, write that under `Plan changes needed:`. **Not in the tree**: the baseline stays as written above. Say which it was under `Settled details:`.

**`experiments.texts.goals`** (permission `experiments.read`, input `{ group }`) → `{ goals }`, those of `textGoals(group, now)`; an unknown group is `VALIDATION` at `group`. It joins `READ_ONLY_PROCEDURES`.

## A company that is deleted

The unit of this kind is a tenant's id, so `platform.experiment_units` names tenants. The deletion's transaction takes the **id** out and leaves the **row**: after the tenant's own row and before `keepDeletedSignups`, which stays last, each row with `unit = $1::text` of a test whose `kind` is `text` gets a fresh id of `newId()` as its unit (its version, days and `due_at` stay). `measureRevenue` finds no entry under the new id and answers 0, exactly what it would answer for the deleted company.

**Do not delete the rows.** Companies whose trial ends unpaid are the ones that get deleted; without them each side would hold only those that paid, and the wording that keeps more companies would look worse, because the other side loses more of its zeros. Write this into the comment. A draw that runs at the same moment may leave one row with the old id; it goes with the others 30 days after the test's end.

- **From main 6dac108cf**: packages/server-admin/src/tenant-lock.ts (`lockTenant`) states the lock order (the tenant's row first, then what names it), and lifecycle/delete.ts takes it first and may undo the whole transaction with `SHELF_BUSY`: what this step adds to a deletion keeps that order. `defineSchedule` has an optional `mayWait`: a schedule that sends mail or watches a test never sets it.

## Done when

- `text-kind.test.ts` (commits nothing): the kind is accepted; registering twice; `current` for both groups, with and without a stored version, equal to version `a` as `experiments.texts.groups` gives it; `isGuarded` holds (a start is not `no_guard`)
- **the group always reaches `textFacts`**: without `group` in its `input` a version of the other group has no fault. `facts` gives it the test's subject in every call the engine makes (start, apply, before each mail), and a missing group refuses; a test for each call
- `text-life.test.ts` on the real engine: a test is made, started, applied, undone; the start is refused for each fault of a version with that fault's code (`text_size` needs a row written by hand: `experiments.create` refuses such a content first, code `size`); staff save `text_words_never` with a word of version `b` while it runs: the version is no longer given; a word that the words in use hold is refused at the save (`in_use_breaks`); a phrase, a word with a hyphen and `iPhone` against `IPHONE` refuse the next start; after a built-in word changed: a start and a staff apply answer `changed_since`; a look of the watch with a clean winner in mode `ai_applies` and a complete list ends the test as `stopped`, `changed_since`; a look without a winner leaves it running; an apply whose process dies after each of its writes (`dyingAfter`) leaves words, record and test as before, and works when it is done again; a return after somebody changed the words: `changed_since`
- `text-goals.test.ts` (the sample is everybody's in the shared database, so its companies lie in years no other test uses, as in baseline.test.ts beside it): figures worked out by hand for 60 companies; the same with 40 of the unpaid ones deleted by the real `deleteTenant` gives the same mean and share; 49 values, 9 payers, none paid: the kind's own; with the hook in the tree: `textPast` by hand for both goals, the cut, the window's days and rows, 49 values, and null in a process without the staff package; **no number of the answer equals any single company's amount** in ten seeded samples; the procedure as owner and support, and refused without `experiments.read`
- loading `@erp/server-admin` registers the kind and its apply functions exactly once, also when `registerServerJobs()` ran before; a deleted tenant's id is in no unit row, the row still counts as 0 for its version when its goal is read, one read before keeps its total, another tenant's row is untouched (the id and the other tenant in `packages/server-admin/test/lifecycle`, with an ended test, which holds no subject; the goals in text-life.test.ts, because the engine reads those of open tests only)
- `pnpm test packages/server/test/experiments packages/server-admin/test/experiments packages/server-admin/test/{lifecycle,tenant-access,gate,restore,staff-roles} packages/server-admin/test/coverage.test.ts packages/server-admin/test/overrides/no-record-data.test.ts packages/api-contract-admin packages/server/test/jobs/registry.test.ts packages/server/test/billing` passes; `node tools/checks/experiments-imports.mjs` and `pnpm kpi:k2 --gate` exit 0
- `node autobuild/steps/tab6-checks.mjs phases` exits 0; one full `pnpm verify` ends with exit 0 (TAB6-common.md); the report has `Verify:`, `K2:` and `Settled details:`

## For the reviewer

Is what is in use after an undo exactly what was before, in every order of two staff members and the watcher? Does the kind start or act anywhere without its limits, or with a list of the staff that is not the one saved? Is the goal measured for the company and nobody else, over the right 30 days? Can `experiments.texts.goals` tell what one company paid, by its answer or by the difference of two answers on two days? Is it refused without `experiments.read`? Does what is said of a built-in word that changes hold in the engine, for each mode? TAB6S05a was read in TAB6S11; look here at what the registration makes of it.

## Out of scope

- The job (TAB6S04b), `propose` (S06), what the page does with the goals (S09b).
