# TAB3S09d · What staff confirmed is always compared; a fact of the wrong type refuses

Money and a hard limit: two holes in the guard, found by track TAB4 reading the code (orders 530 and 610 of the board). The first is not proven by a test yet, the second is. They are two repairs with a proof each.

## Outcome

A test of a kind that confirms amounts (a price, an offer) never starts with other amounts than those a staff member sent as confirmed, also when no code of the list of limits is missing any more. And a fact that is not of the type of its limit is no fact: the act is refused as `fact_missing`, whether the limit has a value or not.

## What is suspected

`startGate` (packages/server/src/experiments/gates.ts) ends with `if (codes.length === 0 || !kind.confirmsMissing) return passed;` before it looks at `confirm`. Staff are shown `limits_missing` with codes, `rev` and amounts; then the last missing value is saved and the amounts change without a new `rev` of the draft; the confirmation arrives: no code is missing, nothing compares the amounts, and the test starts with amounts nobody saw. `rev` guards a draft that was changed in place; it does not guard two drafts of one `rev`, nor an amount that the kind reads from somewhere else.

## Read

- autobuild/steps/TAB3-common.md
- packages/server/src/experiments/gates.ts; `startPlatformTest` and `forecastAhead` in packages/server-admin/src/experiments/store.ts; `startQuestion` and `startMove` in packages/server/src/experiments/moves.ts; `startTenantTest` in tenant-store.ts
- packages/server-admin/test/experiments/start-gate.test.ts from `describe('a kind that confirms amounts'` on; packages/server/test/experiments/priced-kinds.ts; the stories of `start` in packages/server-admin/test/experiments/guard/start.ts (frozen)
- autobuild/reports/TAB3S07.review.md, finding 1; docs/design/part-43.md, 5.5 (the paragraph with `confirm`)

## Owns

- packages/experiment-rules/src/limits.ts, added cases in its test/limits.test.ts, test/cases/limits.json and test/histories.json; tools/kpi/experiment-rules/{judge,faults,histories}.mjs and tools/kpi/test/experiment-rules.test.ts
- packages/server/src/experiments/gates.ts; the comments on `confirm` in store.ts; added cases in start-gate.test.ts and, for a kind whose amounts change by themselves, in priced-kinds.ts; one line in docs/DECISIONS.md

## How

1. **The test first.** In start-gate.test.ts: staff get `limits_missing` with the amounts; the list becomes complete; the amounts change (a: the kind's `amounts` read another value, the draft and its `rev` stay; b: another draft with the same `rev`); staff send the old confirmation. Run it on the code as it is and write its real result under `Red first:`, green or red. When both are green, repair nothing, keep the cases, say what stops it, and finish.
2. **The repair, by its cause:** what a staff member sent as confirmed is compared whenever it was sent, before the gate says `passed`. For a kind that confirms:
   - amounts were sent and differ from those of the draft now: refused as `changed_since` with `{ codes, rev, amounts }` as they are now (the codes may be none), nothing written
   - the list is complete, and the sent amounts are those of now: the test starts; codes that were confirmed and have a value now are no obstacle, because the versions were just held to that value; `waived` holds only what is missing now
   - a code is missing now that nobody confirmed: `limits_missing`, as today
   - nothing was sent and nothing is missing: starts, as today ("starts without a confirmation as soon as no value is missing")
   - the word of the AI, a kind or the watch confirms nothing, as today
   `waived_by` keeps its meaning (who confirmed missing codes): say in the report what is stored when the amounts were compared and no code was missing.
3. Look for the same gap in the other ways: `withConfirmation`, `forecastAhead`, a second start at once with a save of the list, the tenant's home (no kind of a tenant confirms: show that `confirm` cannot reach it).

## The second hole: a fact of the wrong type

`checkFacts` (packages/experiment-rules/src/limits.ts) asks `canTake(op, fact)`, which knows the `op` and not the type of the limit. For a switch limit (`op: 'is'`, `value: { staff: true, type: 'switch' }`) without a value, the facts `'no'` and `0` answer `{ ok: true }` when the code is waived and with `'skip'`; a missing fact answers `fact_missing`, and with a value set the wrong type is refused. Seen by running it on 25 December 2026. The judge of KTB 6 (`FITS` and the table beside it in tools/kpi/experiment-rules/judge.mjs) has the same rule, so KTB 6 cannot see it.

- **Red first**: a property in limits.test.ts (a fact that is not of the type of a staff limit is `fact_missing`, for every `op`, with a value, without one, waived, with `'skip'`) and named cases in cases/limits.json for switch and number with `is`. Their result on the old code goes under `Red first:` too.
- **The repair** is one place in limits.ts: a staff limit's fact is held to the limit's type as well as to the `op`. A limit fixed in code: is a fact of another type than the fixed value refused today, and with which `kind`? Say it, and change it only when something passes that should not. Look at the other pairs of `op` and type that `defineTestKind` lets through (kinds.ts, `limitFaults`: read, not changed), and at `heldTo`, `useRefusal` and `reportTouch`, which take what `checkFacts` answers.
- **The judge** gets the rule worked out by itself, from the design and not from limits.ts; a planted fault (the type of the fact not looked at), found by a named history, joins the others in faults.mjs, with the count in tools/kpi/test/experiment-rules.test.ts.
- A stand-in kind whose fact is of the wrong type is a fault of that kind: repair the kind in the test, never the rule. An existing case that states the old answer is changed only by itself, with a line in docs/DECISIONS.md that names it.

## Do not change

- existing cases, the frozen stories, `packages/server/src/experiments/kinds.ts` (track TAB4 is about to change `Proposer` in it), the contract of `experiments.start` (TAB3S10a adds `confirm`)

## Done when

- the cases of 1 and one for each line of 2 pass, and each refusal leaves the draft, its events and the audit as they were; a save of the last value and a change of the amounts at once with the confirmation, 50 times in both orders: never a test that runs with amounts nobody sent
- with the repair taken out by hand the cases of 1 fail; the file is put back
- the second hole is closed with its proof; `pnpm test packages/experiment-rules packages/experiments tools/kpi/test/experiment-rules.test.ts`, `node tools/kpi/experiment-rules.mjs --only KTB6 --gate` and `--plant all --gate` pass
- `pnpm test packages/server/test/experiments packages/server-admin/test/experiments` passes, all stories pass (`told platform list,start,arm,touch,apply,watch …/platform-guard.test.ts`)
- the three phases and one full `pnpm verify` exit 0
- the report has at the start of a line `Verify: exit 0 in <n> s`, `Red first:`, `Rule 14:`, `Settled details:`, `For later steps:` (for TAB3S10a: what the answer of a refusal holds now)

## For the reviewer

An independent review of code that decides whether a price is charged (COORDINATION.md section 13, point 2). You did not see the work. Read gates.ts and every caller of `startGate` yourself, then try to start a test with an amount that no staff member saw: a complete list, an empty one, a list saved, emptied or extended by a currency between showing and confirming; two drafts of one `rev`; amounts in another order, another currency, a missing version, an extra one, `amounts` left out; a kind whose amounts cannot be read; two calls at once. Write a case for each way that no case holds yet, and run the step's tests. Then limits.ts: try every type of fact against every type of limit and `op`, with a value, without one, waived, `'skip'`, per currency; does the judge know the rule by itself, or was it copied? Is a refusal ever a way to write something? Does anything start that was refused before the repair and should be? The report autobuild/reports/TAB3S09d.review.md has at the start of a line `Model: fable` or `Model: opus` and `Own fault: …` (a fault you planted, what saw it; take it back). If you changed a file outside docs/ and autobuild/, run one full verify: `bash autobuild/steps/tab3-verify.sh start TAB3S09d.review`, then `… wait TAB3S09d.review` until exit 0, and write `Verify: exit 0 in <n> s`.
When the review runs on Opus, add at the end of autobuild/FABLE_OWED.md: `| TAB3 | TAB3S09d (review) | independent review of the comparison of confirmed amounts at a start and of the type of a fact (money, hard limits; done on Opus at high) | git log --oneline --grep '^TAB3S09d' |`

## Out of scope

- The staff procedure (TAB3S10a), proposals (TAB4).
