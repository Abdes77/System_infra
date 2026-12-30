STATUS: DONE

# TIMPSCS01: what the plan tells and takes; the lists of codes; the attack cases first

The work was put back from `autobuild/failed/TIMPSCS01.patch` on ee8c788ab7; it applied whole (13 files). A plain `git apply` was used in place of `--3way` with a reset: the result in the tree is the same and the index was never touched. It was read against the brief again, nothing was found wrong, and no code was changed. Its lines in `docs/DECISIONS.md` were in the branch already. Everything below was run again on this tree, except where a line says otherwise.

## Done when

1. The step's tests. `pnpm test packages/server/test/intake/settled.test.ts packages/server/test/intake/open.test.ts packages/server/test/intake/codes.test.ts packages/server/test/intake/plan.test.ts packages/server/test/intake/propose.test.ts packages/api-contract/test`: `Test Files 14 passed (14)`, `Tests 403 passed (403)`, exit 0.
   `open.test.ts` has what the brief asks:
   - a type given with open columns, read again: the questions are there and a turn with the stand-in model is really asked (`askedOf(sent)` is `odd known: Quux`)
   - each refusal: 14 kinds in one table of cases, and further ones (the own id, neither changed nor open, a table that cannot be imported, too many)
   - an order of day and month nobody answered
   - another try of an item that is open
   - the save without `open`: plan, list, questions, checks and what is settled, compared with written-out expected values
2. `pnpm test packages/server/test/isolation/intake.test.ts packages/server/test/isolation/procedures-valid.test.ts`: `Test Files 2 passed (2)`, `Tests 275 passed (275)`, exit 0. The cases of `suggest` are not mounted in this run; one test stands in their place.
3. `node autobuild/steps/timpsc-gate.mjs red`: `timpsc-gate red: ok`, exit 0. Cases 1 to 7 are there and fail for the missing procedure only. What they assert beyond the owner's first valid call has never run against a real `plan.suggest`: that is seen in TIMPSCS02.
4. `node tools/verify.mjs --only typecheck`: exit 0, but all 58 tasks came from the cache; so it was forced for the packages concerned, `pnpm exec turbo run typecheck --force --filter=@erp/server --filter=@erp/api-contract --filter=@erp/client`: `35 successful, 35 total`, `0 cached`, exit 0. `--only lint`: ok in 19.1 s, exit 0, with 62 warnings and 45 infos. `--only check`: ok in 103.9 s, exit 0.
   The gate: `untouched` ok, `groups` ok, exit 0; `owns TIMPSCS01`: ok on this report, exit 0.
5. `Codes:` and `Rule 14:` are below.
6. The full run is started by this step's last command, `node autobuild/steps/timpsc-gate.mjs run-verify TIMPSCS01 --detach`. It had not run when this was written; the tool adds its result at the end.
7. The reviewer's faults. Each was planted alone, `settled`, `open` and `codes` were run (81 tests), and it was taken out again; the sources are byte for byte as before (sha256).

| Fault | Red | One test that saw it |
| --- | --- | --- |
| `by` in the answer | 3 | settled: names table and column and nothing else, in every answer of the plan |
| an item for an unchanged column accepted | 2 | open: what is true of the plan, but not changed by this save nor open any more |
| a `date_order` settled by the save | 1 | open: is open and not settled, and the model may turn it round |
| the table not back in the list to ask | 8 | open: a type given with open columns: read again they are there, and the model is asked |
| the table back without `type` | 3 | open: a table taken out with its type open: the model is asked for the type, and may give one |
| a table left out on purpose still asked about | 3 | settled: one without a type: it is settled, and no turn asks about it or sends a word of it |
| every column `withType: false` | 1 | settled: withType: what came with a type, until the column is changed by itself |
| a word out of a list (`stalled`) | 1 | codes: the refusals of a run |

## What was built

- `settled` in the answers of `intake.plan.*`: table, column and `withType`, without who and when.
- `open` of `intake.plan.save`, handed on as `leavesOpen` and judged inside the commit; `checked` with `column` null; a table left out or taken out leaves the list to ask.
- `@erp/api-contract/intake-codes`, constant lists without an import.
- The attack cases of `intake.plan.suggest`. They are mounted once the contract has the procedure, or with `TIMPSC_CASES=all`; until then one test stands in their place. TIMPSCS02 takes the switch out.

Codes: each list of `packages/api-contract/src/contract/intake/codes.ts`, and what `codes.test.ts` holds it against:
- `INTAKE_FILE_EXTENSIONS`: the keys of `SOURCE_TYPES`
- `INTAKE_FILES_MAX`: `MAX_SOURCES`
- `INTAKE_FILE_BYTES`: `intakeLimitsOf`, its default and its ceiling
- `INTAKE_NOTICE_CODES`: the type `ReadNoticeCode`, and the two words `intake/collect.ts` adds
- `INTAKE_SOURCE_CODES`: the type `ReadErrorCode`, and the words of `intake/collect.ts`, `stage.ts` and `uploads.ts`; the test also holds that only `collect.ts` and `uploads.ts` write the column
- `INTAKE_RUN_CODES`: the words of `intake/collect.ts` and of the jobs `intake-*.ts`
- `INTAKE_ISSUE_CODES`: the type `PlanIssueCode`, and the server's three of `IntakePlanIssue`
- `INTAKE_CONFLICT_REASONS`: the words of the store, procedures and jobs; `project_<state>` and `object_<state>` by the values of the states
- `INTAKE_VALIDATION_CODES`: the words of the same sources
- `INTAKE_DROP_CODES`: the type `DropCode`, and the three of a turn (`not_finished`, `settled_by_person`, `table_kept`)
- `INTAKE_ASK_CODES`, `INTAKE_CANNOT_CODES`: the spec only (Q40.729), for the server has no source yet. The test says so and turns red when `intake/suggest.ts` appears, so that TIMPSCS02 holds them against it.

Rule 14: nothing here is generic or a standard, so nothing was searched outside. Reused: `stillOpen`, `changedParts`, `freedByType`, `amongOf` and `readyTables` of the store, the shape `ToAsk` of the request to the model, the fixtures of the existing intake and isolation tests, the way `./schedule` is exported. No package and no copied file.

Outside Owns: packages/server/test/intake/plan.test.ts, one line: its exact comparison of a whole answer names the new member `settled: []`.

Deviations:
- `INTAKE_CONFLICT_REASONS` and `INTAKE_VALIDATION_CODES` leave out words only a job throws and nobody is answered (`run_ended`, `run_cancelled`, `object_ready`; `too_large` of a run's state, `columns_changed`). The test names each with its reason.
- The existing case "a table they took out" of `settled.test.ts` puts the table back into the list to ask before its turn, because a save that takes a table out now takes it off that list, as the brief asks. Its assertions are unchanged.
- An item for the source's own id or for a column that gives a currency is refused although no field reads it: `stillOpen` would drop it at the next reading.
- Where `open` and `checked` name the same thing the brief left the order open. The choices are in `docs/DECISIONS.md`, "Final build, track TIMPSC".
- The full run is started after this report, as the brief and `autobuild/steps/_common.md` say, although the prompt of the step calls the report the last action.

Skipped: none. The step has no live check.

For S10:
- `docs/ARCHITECTURE.md`: `settled` of the plan's answers and what `withType` can and cannot tell; `open` and `checked` (`column` null) of `intake.plan.save` with `unknown_open`; the path `@erp/api-contract/intake-codes` and that a new code of the server goes into its list.
- `tools/test/count-baseline.json` is unchanged; it lacks the new test files `codes.test.ts` and `open.test.ts` and the cases added to `settled.test.ts` and the isolation suite.
Tenants: 112 -> 111
Verify: exit 0 in 4746 s, 154115 tests
