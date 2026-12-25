# TAB4S05a · When: what may be asked, what may be entered, and the daily choice

## Outcome

Once a day the platform chooses at most five of its own things worth a question. The rules of when are pure functions with exact borders, one for asking and one for making a test of an answer, so that no later step invents a rule of its own.

## Read

- autobuild/steps/TAB4-common.md; packages/server-admin/src/experiments/propose/{home,store}.ts
- packages/server-admin/src/fleet/cursors.ts (`claimSlot`, `dayOf`); packages/server-admin/src/experiments/{store,tick}.ts

## Owns

- packages/server-admin/src/experiments/propose/choose.ts, its exports in packages/server-admin/src/experiments/index.ts
- packages/server-admin/test/experiments/propose/choose.test.ts; a member that `ProposalHome` lacks, in home.ts and store.ts

## Interfaces

- `SubjectFacts`: what is known of one subject: whether testing is off for the kind, whether a test of it is open (`running`, `waits`, `watching`), when a test of it was last `returned`, and its proposals (id, state, codes, `asked_at`). `factsOf(home, kind, subject)` reads them with `testsOf` and `of` of the home; testing is off by `platformApi('admin').experiment_off(kind, tenantId)` with the tenant of `home.read`, null for the platform; the two rules below are pure.
- `mayAsk(facts, now, claimed?: string): null | 'off' | 'open_test' | 'unanswered' | 'rests'`, before a question. `unanswered`: a proposal in `due`, `asking`, `written` or `waits`, without the one whose id is `claimed`: the runner asks once more right before it claims a `due` row, and that row must not refuse itself. `rests`: a test `returned` in the last 30 days; a question in the last 7 days, one that ended `unavailable` excepted; `too_few` in the last 30 days; `unavailable` in the last day. A row closed as `amount_used` or `not_asked` was no question and counts for none of these.
- `mayEnter(facts, proposalId, now): null | 'off' | 'open_test' | 'unanswered' | 'rests'`, before a proposal becomes a test, by the AI or by staff. It never looks at the proposal it is asked about: `unanswered` is another proposal of the subject in `due`, `asking`, `written` or `waits`; `rests` is only a test `returned` in the last 30 days. The rests after a question and after `too_few` do not hold here, because they come from this very proposal.
- Borders are exact: 7 × 24, 30 × 24 and 24 hours; at the border it may.
- `chooseSubjects(home, kinds, now, most): Promise<Subject[]>`: kinds with `propose` of the home's scope, family `automation` left out (parts 44 and 41 write those); `proposer.subjects(read)`; of what may be asked, the longest not asked first, the kinds in turn, **beginning with the kind whose last question is the longest ago** (never asked first, then by key; the facts of its subjects say it, nothing else is stored), so that one kind with many subjects does not take all places. Of those it would take, in that order until the places are full, it asks `current` and `propose.facts`, each through `answerOf` (../walk.ts, 5 s): a subject with nothing in use, or where one of the two is silent or throws, is passed by and the next takes its place. (Else it would leave no row, stay "never asked" and come first again every day.) A kind's list is made unique; a subject that is no storable text (`unstorableText`) of 1 to 200 characters is reported by a code and passed by. A kind that throws or does not answer is reported by a code and passed by for this choice.
- `chooseToday(home, now, { cursorPrefix = 'fleet' } = {}): Promise<number>`: nothing and no query without a kind that has `propose`; `claimSlot(`${cursorPrefix}.experiment-proposals`, dayOf(now))`; then `addDue` for at most `5 − chosenOn(day)`, all kinds together (every row of the UTC day counts, `due` ones too). A test gives a prefix of its own. A process that dies between the slot and the rows costs that day's choice, nothing else.
- It is called by the runner of TAB4S05d only, never by the fleet tick: the fleet tick also runs where there is no model and no staff worker, and would write rows nobody asks.

## Done when

- choose.test.ts: each code of `mayAsk` and of `mayEnter` at its border, one minute before and after; a `too_few`, a `written` and a `waits` proposal each may be entered itself although `mayAsk` says no; `amount_used` blocks nothing; `unavailable` blocks 24 hours and not 7 days; a `due` row alone is `unanswered`, with its id as `claimed` it is null
- six kinds and twenty subjects: five on a day, in turn; a second call on the day adds nothing; the next day it does; a kind that throws, one that is silent, a subject whose `current` is null: the next one takes its place; five subjects whose `facts` throw and a sixth that works: the sixth is chosen, also with `most` 1; two kinds of ten subjects with `most` 1, twice, a week apart: both kinds; the sixth kind is chosen on day 2; an empty name, one of 201 characters and one listed twice: the others are chosen; two calls at the same moment choose once
- `pnpm test packages/server-admin/test/experiments` passes
- docs/DECISIONS.md: "30 days of rest after a proposal that was too few" (the gate's words), because the forecast depends on the subject and not on the text; the runner chooses, not a fleet part (the spec says fleet part), with the reason above
- the three phases and one full `pnpm verify` exit 0

## For the reviewer

Is a border off by one? Can a subject be asked that rests, or a proposal never be entered because of itself?

## Out of scope

- The loop, the question, tenants, making a test.

## The gate

These commands and no others, from the repository root, in this order:

- `node autobuild/steps/tab4-checks.mjs tests --count '12:packages/server-admin/test/experiments/propose/choose.test.ts' packages/server-admin/test/experiments`
- `node autobuild/steps/tab4-checks.mjs names docs/DECISIONS.md '30 days of rest after a proposal that was too few'`
- `node tools/verify.mjs --only typecheck`
- `node tools/verify.mjs --only lint`
- `node tools/verify.mjs --only check`
- `node autobuild/steps/tab4-checks.mjs verified TAB4S05a`
- `node autobuild/steps/tab4-checks.mjs report TAB4S05a 'Rule 14:' 'Settled details:' 'For later steps:' 'Findings:'`
