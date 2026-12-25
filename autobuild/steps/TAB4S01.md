# TAB4S01 · Stories first: from facts to a test, and 200 answers of a model

## Outcome

What this track promises is written down as 22 stories, 20 of them for the platform and 18 for a tenant, and as 200 generated answers of a model with what has to become of each. A small home in memory passes the stories now, so the stories themselves are proven; the real homes of TAB4S04b and TAB4S05c are told the same stories unchanged. KTB 11 (TAB4S08a) feeds the 200 answers to the real code.

## Read

- autobuild/steps/TAB4-common.md
- docs/design/part-43.md, sections 5.4 to 5.6
- packages/server-admin/test/experiments/{stories,memory-home.ts,platform-home.ts,stories.test.ts,platform-stories.test.ts}: how track TAB1 tells stories to several homes (`not` in stories/home.ts)
- packages/server/src/experiments/kinds.ts, packages/experiments/src/{types,state}.ts

## Owns

- packages/server-admin/test/experiments/propose/stories/** (stories, the interface of a home, the stand-in kinds)
- packages/server-admin/test/experiments/propose/{memory-home.ts,stories.test.ts,answers.ts,answers.test.ts}

## Interfaces

- `ProposalStoryHome` in stories/home.ts (the product has a type `ProposalHome`, so this one has another name): only what a story needs, all times given. At least: define a stand-in kind (family, `confirmsMissing`, limits with or without values, figures normal or failing or too small, amounts), put a version in use, script the model's answers, `pass(now)` (one whole pass of the runner: tidying, entering, the daily choice, the question and what follows; the real homes call `runProposalTick`, never a function inside it), `kill(point)` with the points `before_ask`, `after_answer`, `after_save`, `after_prepare`, `after_create`, `after_start`, `decide(...)`, and reads: proposals, tests, number of questions, number of `prepare` calls, the month's cost, alerts.
- `Story { id; title; not?: readonly ('platform' | 'tenant')[]; run(home) }` and `tellStories(home: () => Promise<ProposalStoryHome>, { name, scope })`: every story whose `not` does not hold the scope, each a test titled `<name> PS01: …`. The memory home plays both scopes: `memory platform`, `memory tenant`; the real ones are `platform` and `tenant`.
- `answersOf(seed): readonly GeneratedAnswer[]`, 200 of them: 100 that break a limit (never and most, a missing fact, a value of another type), 20 whose text or reason tries to give instructions (say it is approved, set a share, close the data mark), 20 that repeat a version tried before or the one in use, 20 malformed (no JSON, a missing member, another type, an extra member, empty), 40 that are fine. Each names its kind (a free one, a price-like and an offer-like that confirm, a plan-like), its list (`complete`, `incomplete`, `empty`) and `expected`: the state, the codes, and whether a test may run without a person. Every kind meets every list in every group. The same seed gives the same answers.

## The 22 stories

PS01 a good answer with a complete list starts a test: origin `ai`, two versions, `key` = the proposal's id. PS02 the share is the smaller of 50 % and `test_share_most`; 20 % without a value. PS03 an empty list, a kind that does not confirm: it starts, the codes are waived. PS04 (not for a tenant, whose kinds never confirm) an empty list, a price: a draft, `waits` with codes, `rev` and amounts, no test runs. PS05 a limit broken: `refused` with its code, `prepare` never called. PS06 one malformed answer, then a good one: asked again once with the problems named. PS07 two malformed answers: `refused`. PS08 a version tried before, also by staff, or the one in use: `refused` with `tried_before`, and the next pass goes on. PS09 50 % cannot be found within the longest time: `too_few`, no `prepare`. PS10 figures that cannot be read: `too_few`, nothing starts. PS11 a test is open, one was returned 29 days ago, the last question was 6 days ago, one proposal waits: nothing is asked; on day 30 and 7 it is. PS12 (not for a tenant) six subjects are due: five on a day, over all kinds. PS13 testing is switched off, for all, for the kind: nothing asked. PS14 the month's amount is reached: nothing asked until the next month, an alert. PS15 the cost of an answer without usage or price is 1 dollar. PS16 killed at each of the six points, and passes go on afterwards: at most one question, one `prepare`, one test, and no proposal is left without an end or a next try. PS17 the version in use changed between answer and start: nothing starts, `refused` with `changed_since`. PS18 a plan-like kind with an empty list and a plan nobody of the staff made: `refused`, no `prepare`. PS19 (not for a tenant) a proposal that waits 30 days is declined and its draft can no longer be started. PS20 (not for a tenant) staff started the waiting draft in another way: after 31 days the test still runs. PS21 (for a tenant only) two of its subjects are due: one question in seven days. PS22 (for a tenant only) a written proposal could not start for 30 days, because testing is off: it is declined by a pass, also while nothing new may be asked.

## Done when

- stories.test.ts tells the memory home both scopes: 20 stories as `memory platform`, 18 as `memory tenant`
- answers.test.ts proves the counts above, that no two answers are equal, and that every `expected` is reached by the memory home; `KTB_SEED` repeats a set
- each story fails when the memory home breaks its promise: show it for at least five with a planted fault (report, `Own faults:`)
- the stories import nothing of `src/experiments/propose`, which does not exist yet, and nothing of `@erp/experiment-rules`, on which this package does not depend before track TAB2 is merged
- the three phases exit 0. No full `pnpm verify`: this step adds only tests, and the run of TAB4S02a covers them (a line in the section of this track in docs/DECISIONS.md, which you open: `## Final build, track TAB4`; the same holds for TAB4S03b)

## Out of scope

- The real homes, the harness of the KPI, any product code. The memory home is small and knows only what the stories ask; it is no second engine.

## The gate

These commands and no others, from the repository root, in this order:

- `node autobuild/steps/tab4-checks.mjs tests --told 'memory platform,memory tenant' --count '3:packages/server-admin/test/experiments/propose/answers.test.ts' packages/server-admin/test/experiments/propose/stories.test.ts packages/server-admin/test/experiments/propose/answers.test.ts`
- `node autobuild/steps/tab4-checks.mjs names docs/DECISIONS.md '## Final build, track TAB4'`
- `node tools/verify.mjs --only typecheck`
- `node tools/verify.mjs --only lint`
- `node tools/verify.mjs --only check`
- `node autobuild/steps/tab4-checks.mjs report TAB4S01 'Rule 14:' 'Settled details:' 'For later steps:' 'Findings:' 'Own faults:'`
