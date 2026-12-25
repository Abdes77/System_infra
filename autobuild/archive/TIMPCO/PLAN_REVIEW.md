# Plan review, track TIMPCO

Two agents reviewed the plan on 22 December 2026, both on opus at high (fable is not used in this chain). A: security and
completeness. B: step design together with model, effort and cost. The planner checked each finding against the code and
then changed `plan.json`, the briefs and the notes at the top of `SPEC.md`. `node autobuild/ab.mjs validate`: 0 errors,
0 warnings. Three tiers in `models`, without fable: accepted by the track session, so that no retry or review can run on it.

## A: security and completeness

| Finding | Done |
| --- | --- |
| A1 MUST a mismatch of clause and code is lost after TIMPCOS04 | S04 ends with `Clause against code: none` (gated) or is BLOCKED |
| A2 MUST replays are protected by `readAgain` only | S03's tests list lost read, deleted since, hidden field and hidden computed field, other user, support session (`key_reused`, because the staff id differs: `command-log.ts`), and `ConflictError.current` |
| A3 MUST case 73 contradicted the contract | Reworded in S02 and noted in SPEC: answer, errors, `current` and `history()` omit it; the stored audit and history rows equal those of `update` |
| A4 MUST the independent verdict was not gated | Fixed `Verdict …: approved` lines and `Repairs by the reviewer:` in the TIMPCOS05 review, gated in S05 and S06. The reviewer of S06 looks at those repairs (its own gated line); it is opus **high** now, the spec had medium |
| A5 MUST other product files could change unnoticed | S02 to S06 gate the changed files under `packages/*/src`, `packages/*/migrations`, apps, templates and e2e: at most `owner.ts`, `write.ts`, `index.ts` of records. `CALLERS` empty (S04 to S06), no line of `callers.test.ts` removed (S05, S06). The review diff includes apps, templates, e2e |
| A6 MUST stale verify evidence | See B4 |
| A7 simultaneous writes | S03: two hand-overs (`ForbiddenError` for a loser who can still read), against `remove`, against `update`, steered by a lock; mutant W16 |
| A8 text of §6.17 | S04 lists what the clause says beyond design 6a, and "nothing calls it yet" |
| A9 `via` opens child records of third persons | S02 case 74 tests them, S04's clause says it, question 1 of S05 reworded |
| A10 a repeated `commandId` with another `ownerId` | Confirmed: the claim does not hold the input. Pinned in S03, stated in §6.17 |
| A11 other writers of `owner_id`, importers of `locked` | Two more scans in `callers.test.ts` (S04) |
| A12 case 52 | The event stays; S04 writes the DECISIONS line for TIMPCP (gated), the ready message carries it (gated) |
| A13 kinds of actor | S01 lists portal user, workflow as person and as role; S02 tests both runs; S04's clause explains a portal user's id |
| A14 a `save` field that reads the owner; a linked `job` field | S03 tests both. The part "unique" is rejected, see below |

## B: step design, model, effort, cost

| Finding | Done |
| --- | --- |
| B1 MUST S02 in the old layout | Run and report line, gated; the green gate of S03 runs in both layouts |
| B2 MUST speed of each test | Under 2 s alone, `Slowest case:` and `Under load:` (5 of 5 runs) in S02's report, gated; the 1,000 cases stay |
| B3 MUST every failing test names the missing export | Gated |
| B4 MUST stale verify evidence | The gate refuses a report that is missing or older than any file under packages, apps, tools, templates, docs/contracts; the briefs say to run the verify again |
| B5 MUST the clauses each in their place | A gate for §6.8, the row of §6.12, the new clause, permissions §4.3, and that all point to one number |
| B6 mutant lines | `killed by ` and `fails ` must be followed at once by the title of a test that ran; the gate looks it up in the test report |
| B7 prefixes of report lines | List mark, `#`, `>`, backticks accepted; each brief says how to write the lines |
| B8 more mutants in S03 | W1 to W9 kept, W10 to W16 added |
| B9 git errors in `$(…)` | Every git call is checked, an empty merge base fails; each gate that reads history first makes a shallow clone whole |
| B13 `pnpm test:legacy` in S05 | Added as a gate |
| B14 the exact parallel command | In S02 to S06 |

## Rejected

- **A14, "unique":** a computed field cannot be `unique`; `packages/records/src/formula/plans.ts` refuses the schema
  (`invalid_setting`). Indexed and searchable are tested.
- **B10, S04 on sonnet:** the spec sets opus at high, and frozen clauses about permissions are the step's subject.
- **B11, the reviewer skips the full verify when nothing changed:** every run the rules ask for stays. The briefs of S03
  to S06 now say that the reviewer runs it too.
- **B12, K3 and K6 measured once:** same reason.

## How the gates were tried

All commands parse in `sh` and `bash`. In a throw-away clone with made-up reports, test results and clauses, most of the
gates that read files or git were run: they passed on good input, and those also given bad input failed. Not tried that way:
the report lines of TIMPCOS04 and TIMPCOS05 (the same helper as in S02) and the `frozen.mjs --reviewed` branch of S05. The
gates that run suites, `pnpm verify` or a KPI were not run.
