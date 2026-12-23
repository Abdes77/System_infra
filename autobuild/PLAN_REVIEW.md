# Plan review of track T18A

Three read-only critics on opus at high (this run puts every review on Opus): completeness and architecture; step design; model, effort and cost.
They read the planning guide, the spec, the design, the plan and the briefs, and checked them against the code. The coordinator chose what to
apply. `node autobuild/ab.mjs validate`: valid, 0 errors, one warning (below). 19 steps, 4 of them buildable before T18L and T15I merge.

## Round 1

| # | Finding | Outcome |
| --- | --- | --- |
| A | Fable reachable by escalation; the spec still names it | Applied: `models` sonnet and opus; the three cells and the sentence of `SPEC.md` say opus, and that the plan supersedes the outline |
| B | A builder cannot correct briefs; the name comparison does not belong in a step | Applied: `steps/AFTER_MERGE.md` (guarded like the briefs, accepted by `validate`) for the orchestrator's agent; T18AS03b is the registry only |
| C | One step runs at a time, one database for all worktrees | Applied: no side-by-side marks; order of the open steps T18AS02, T18AS03a, T18AS01, T18AS06a |
| D | Tiers; a step for one measurement | Applied: T18AS02, T18AS03a, T18AS10 sonnet medium; T18AS11 opus high; T18AS15 dropped, K4 in T18AS16 |
| E | Dependencies: template field before its first reader, sweep before `reconcile` | Applied: T18AS10 after T18AS03b, T18AS04 after T18AS10, T18AS08a after T18AS07, T18AS09 after T18AS10; the archived-account case in T18AS06b |
| F | Reviewers would repeat full runs | Applied: every reviewed brief replaces reviewer rule 4 |
| G | vitest passes when a named file is missing beside an existing one | Applied: `[ -f ]` for the main test files, also in T18AS05, T18AS06a, T18AS06b, T18AS07, T18AS09 and T18AS16; T18AS02 checks that the contract folder did not change |
| H | Reading lists too wide | Applied: T18AS13, T18AS14, T18AS17 read this track's files and grep report lines; the sentence of COORDINATION 15 is quoted |
| I | Three lines for one owed review | Applied: one line, in T18AS12's report |
| S01 | A corrected migration is refused by `migrate` | Applied: exact commands to rebuild the local databases (those of T04S05); T18AS07 points to them for 1812 |
| S02 | No helper for days and ids | Applied: written out; ids sent are `z.uuid()`, ids answered `z.string()` |
| S03a | Two false properties; rounding skips not told from other skips | Applied. Found while correcting: a voided payment that was never posted must not keep a document open, so the void (or whoever posts last) settles; rule and case added |
| S03b | `import type` of the system module trips the importer test; two meanings of "missing" | Applied: `SourceCtx`; two modes; the K6 start reading has no gate |
| S04 | Order of reads against a payment recorded in between; silent booking on the wrong VAT account | Applied: open amount first, two-connection test, `account_missing` with the tax code, closing lines booked alone |
| S05 | A second `payment_void` entry breaks the unique key; payments on credit notes | Applied: `extraLines`; issue `payment_on_credit_note` when the merged code allows such a payment |
| S06b | `commitChange` always writes; a void of a posted payment before a moved start date | Applied: `NoChange` as in `inbox/signals.ts`; `followsPosted` |
| S07 | The claim against `ctx.commit` was wrong | Applied; checked in `packages/jobs/src/run.ts` (`ref` null records no "done") |
| S08b | A step may not edit the owner's questions; accounts found by name | Applied: line `Owner question:`; optional chart member `oss` (checked: format, schema and validator of `@erp/country-packs` only, no frozen contract), with the fallback the coordinator named |
| S09 | Open invoices with credit notes at another rate; the slow-suite sentence | Applied |
| S14 | `frozen.mjs --reviewed` needs the step's own review | Applied: plain form there, reviewed form in T18AS16 |
| S16 | The K1 fallback hid real failures | Applied: only when `docs/acceptance/suites.json` says `timedOut` |

Not applied, by the coordinator's decision: Fable reviews before the merge (the owed line covers them); a separate slow test for KA1 (the 500
documents stay in the normal suite); joining T18AS10 and T18AS11 (different needs and tiers). Nothing was refused by the planner.

## Warning

"the last step should be kind accept": the documents step follows acceptance because it writes its readings, as the spec orders it.
