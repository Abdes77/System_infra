# Plan review of track T09F

Three read-only critics read the plan, the briefs and `autobuild/steps/t09f-checks.mjs`, each on
opus at high (no agent runs on Fable; the owed second look is a line in `autobuild/FABLE_OWED.md`):
A completeness, architecture and security; B step design; C model, effort, cost and time. One round:
36 findings, 9 MUST and 27 SHOULD. The planning agent checked each against the code; every one was
right about the code. 33 are applied, 3 are applied in part, none was refused. Where a finding left a
choice, the coordinator decided (A3, A5, A8/B2, B7, C3, C4, C5, C10, C14).

## A: completeness, architecture, security

| Finding | Outcome |
| --- | --- |
| A1 MUST match value not normalised | applied: `normalizeValue` before every lookup (T09FS06, F6-01, F6-08). Its last point needs no `INDEX_FIELD_TYPES`: the types with the operator `in` are exactly those types (checked by script), and money or boolean is `match_unusable` |
| A2 MUST two firings start two imports | applied: `last_import_id` and its state judged again under the row lock (T09FS08 step 8, F8-05) |
| A3 MUST the pin can be passed by | applied: any difference pauses; compared again in the commit under `lockConnection`; the same in `create`, `update`, `resume`; the OAuth gap is written down for T19 (T09FS02, 07b, 08, F8-07) |
| A4 MUST second cleaning misses bearer and header keys | applied: cleaned of every secret the request sent, inside one guard with `read`; with `read` no raw body is handed on (T09FS02, F2-04, F2-12) |
| A5 SHOULD unchanged records rewritten | applied: such a matched row writes nothing (T09FS06, F6-12) |
| A6 SHOULD support session leaves a schedule | applied: `FORBIDDEN` for `create`, `update`, `resume`, `runNow` (T09FS07b, F7b-03) |
| A7 SHOULD path-param claim false | applied: `/`, `\` and `..` are `invalid_param` and nothing leaves (T09FS02, F2-14) |
| A8 SHOULD draft rows without `config.publish` | applied: both grants needed, configuration.md §8.2 not changed (T09FS03, F3-14, F3-15; T09FS11 adds the limit to UI_DEFERRED) |
| A9 SHOULD a dead firing is silent | applied: a 15 s deadline, `timeout` and `failed` on the last attempt, `importSchedules.arm` marks a dead job (T09FS08, F8-19) |

## B: step design

| Finding | Outcome |
| --- | --- |
| B1 MUST ARCHITECTURE §10 table | applied: its row is part of T09FS03, 07a and 07b |
| B2 MUST F3-15 against the preview code | applied with A8 |
| B3 MUST the T09FS09 gate proves too little | applied: subcommand `attacks` (thirteen numbered items with an existing test file, the form of the findings) |
| B4 SHOULD `read` can still throw | applied with A4 |
| B5 SHOULD order of `prepareImport` | applied: `openImport` stays in `csv.ts`; `too_large` out of F6-11 |
| B6 SHOULD KC8 read from the report | applied: `cases T09FS08` reads the line from the tests' own output |
| B7 SHOULD two steps too large | applied in part: T09FS07 is split; T09FS01 stays one step, its size accepted in docs/DECISIONS.md |
| B8 SHOULD unnamed files in T09FS01 | applied: `builder-grants.test.ts` named, the key check in "Done when" |
| B9 SHOULD weak `contract` check | applied: each clause asked for in its own numbered line |
| B10 SHOULD T09FS11 against rule 11, counts | applied: the brief overrides rule 11 for UI_DEFERRED; six rows, three named threats |
| B11 SHOULD T09FS09 lacks instructions | applied: worker firings, the restore test file, `cases` of the earlier steps |
| B12 SHOULD wrong dependency on T09FS04 | applied: T09FS09 needs S03 and S08; T09FS10 needs S04 and S09 |

## C: model, effort, cost, time

| Finding | Outcome |
| --- | --- |
| C1 MUST named room not there | applied: `rehearse:restore`, then `test:pwa`; `kpi:k1:selftest` never; only runs that exit 0 count |
| C2 MUST `report.mjs --extras` | applied: a check of T09FS11, the suite rows in its brief |
| C3 SHOULD `kpi:k1` may pass 240 s | applied without raising the limit (coordinator): K1 steps report the time; a documented end by time only is accepted when K1, run again by the gate without the limit, exits 0 with everything covered |
| C4 SHOULD reviewer's verify unproven | applied: subcommand `verify` asks for the line in the review report when the review changed code |
| C5 SHOULD no way out of a foreign failure | applied: after the second one `STATUS: BLOCKED` with the test and the error |
| C6 SHOULD 160 KB of diffs in T09FS01 | applied: source diffs only, line ranges |
| C7 SHOULD K4 not proven for these migrations | applied: subcommand `k4` asks for both files as applied under load (T09FS05, T09FS10) |
| C8 SHOULD `tee` erases the gate log | applied: a file under `.tmp` |
| C9 SHOULD re-run of earlier cases | applied in part: S01, 02, 03, 05, 06, 07a, 07b, 08; not S04, whose files T09FS09 may not touch (protected) and on which it no longer depends (B12) |
| C10 SHOULD "Plan changes needed" does not stop the run | applied: T09FS09 is kind `integrate` |
| C11 SHOULD order of the checks | applied: report lines and static checks, typecheck, lint, check, cases, folders, then K7, K2, K1, K4 |
| C12 SHOULD suite run twice | applied: dropped from the gate of T09FS10 |
| C13 SHOULD T09FS11's reading and review | applied: narrow reading; an opus review at medium of the threat model and the runbook only |
| C14 SHOULD RULES.md | applied in part: RULES.md is not edited (coordinator); each brief states the real verify time and the reviewer's exception, and says that it holds over RULES.md |
| C15 SHOULD duplicate checks | applied: only `owner-docs`, which `pnpm check` does not run, stays |

## Warnings of `node autobuild/ab.mjs validate`

- *no step of kind "harden"*: T09FS09 is the security and reliability pass (thirteen attacks). It is of
  kind `integrate` because only that kind makes the orchestrator read its "Plan changes needed".
- *the last step should be kind "accept"*: the spec's order is acceptance, then documents, because the
  documents quote the readings and `report.mjs --extras` needs a row for the suite the acceptance adds.
- *milestone M1 / M2 has no "integrate" step*: every step of both has an independent review, each step
  builds on the one before it, and T09FS09 reads and runs both together. A step of its own would cost two more
  full verifies of about 25 minutes.
