# Plan review of track TS6E (22 December 2026)

Three critics (opus, high) read the spec, the design, the plan and the briefs; one round: architecture 13 findings, step
design 15, model and cost 14. The planning agent checked each against the code of this branch, the checkouts of TS6B, TS6D,
T11F and TS6A, and `ab.mjs`. The plan went from 13 to 15 steps: TS6ES06 became 06a and 06b, TS6ES11 became 11a and 11b.
"Applied" names where. No finding was rejected; three were met in another way than proposed (A6 in part, S3, S12), each
with its reason.

## Architecture

| # | Kind | Finding | Result |
| --- | --- | --- | --- |
| A1 | MUST | One living copy shrinks the restore window for every tenant | Applied: TS6ES05 point 1, `window(databaseIds?)`, kind `restore` never looked at, `platform: false`; `requestRun` passes its database; cases (packages/server-admin/src/restore/neon.ts:393-408 confirmed) |
| A2 | MUST | `online_step_since` finds nothing in a database that is not the platform's | Applied: TS6ES06b `onlineStepsSince`, read from the live platform by `updated_at > at`. `running` counts only while the step has a file: the runner never clears an old row without one (packages/db/src/online.ts:5-6) |
| A3 | MUST | An online step after the copy was made is never noticed | Applied: TS6ES07 before `reporting`, TS6ES08 in the repeated check, cases |
| A4 | MUST | The state table cannot be carried out: foreign key, and a ref that does not exist yet | Applied: foreign key kept, id saved in `onRegistered` (TS6ES06a, TS6ES07); only the source's kind is saved before `open`; closed by run id wherever no ref is stored (TS6ES05, 07, 09), and the deletion waits for it (`hasLivingCopy`, TS6ES04) |
| A5 | MUST | "Only a caller that may use `systemPolicy()`" is false, and would go into a contract | Applied: TS6ES01 exports from `src/system.ts` only, with a case against a relative import around it (the frozen scan would pass one by); wording in TS6ES01, 03, 08. See "Group 1" below |
| A6 | MUST | `main` stands as host `postgres` in the registry | Applied: `exportSourceFor` keeps T11F's answer for an id the environment names (TS6ES05), regression case, runbook line (TS6ES13). Differently: no refusal when Neon opens but the row says `postgres`; the source that opened decides the copy's host (TS6ES07), so a copy for a tenant in `main` works without an operator's edit, and the adapter's region check still refuses a wrong region |
| A7 | MUST | A half-made copy cannot be removed, a paid project stays | Applied: table in TS6ES06a, `removeDatabase` extended for copies only, each stage on both hosts |
| A8 | MUST | Nothing checks that the source is the right database at the right moment | Applied: `wrong_source`, `source_newer` in TS6ES06b; a past without schema `hosting` allowed |
| A9 | SHOULD | Copy-back and the in-place restore do not exclude each other | Applied: `restore_open` in TS6ES04 and 08, restore guard `restored_copies.copy_back_open` in TS6ES08 |
| A10 | SHOULD | The orphan rule removes again each day and may take a fresh row | Applied: TS6ES09 part 4 (state, derived id, 24 hours); the tenant is read from the copy (TS6ES06a) |
| A11 | SHOULD | T12I will switch the feature off, and nobody there is told | Applied without the board, as decided: the text for the chain session is in the planning agent's final message; the interim rule is in TS6ES11a (threat model) and TS6ES13 (runbook); the merge check and the plan notes say what to do when T12I is merged first |
| A12 | SHOULD | Needed variables are missing | Applied: `assertCanMakeCopy` before a branch (TS6ES06a, 07), the line `Operator:` (TS6ES12), TS6E-1 (TS6ES13) |
| A13 | SHOULD | The audit of `list` and `get` was dropped without a correction | Applied: `get` is audited (TS6ES04); `list` is not, as every list of main; SPEC.md says so |

## Step design

| # | Kind | Finding | Result |
| --- | --- | --- | --- |
| S1 | MUST | The frozen test beside the allow file is not named | Applied: third file in TS6ES08 with its record line (its gate looks for all three), TS6ES13, SPEC.md, merge check |
| S2 | MUST | One Neon copy breaks every later restore | Applied, as A1 |
| S3 | MUST | The first state change of a run cannot be written | Applied by A4's way, as decided: the foreign key stays, the id is derived by `copyDatabaseId` and saved when the registry row exists. `closeRun` is part of the common source type, for the fake source too |
| S4 | MUST | records.md §6.15 is taken, §6.13 stands twice | Applied: §6.16 and "the second §6.13, History" in TS6ES03, 13, SPEC.md, prompt, merge check. §1.8 was read: it still holds and is not changed |
| S5 | MUST | `closeToApps` lacks the tenant | Applied: signature in TS6ES06a and 07; `loadPast` refuses `not_closed` (TS6ES06b) |
| S6 | MUST | "Removed after each stage" contradicts TS6B | Applied, as A7 |
| S7 | MUST | No shared rule for "this copy's database is gone" | Applied: `hasLivingCopy`, `livingParts` and the list of cursor keys in TS6ES04, used by 07 and 09; it covers a registry row nobody saved in the copy and a past opened without a ref |
| S8 | SHOULD | `test:legacy` with a path runs its whole suite | Applied: `RECORDS_TEST_LAYOUT=legacy pnpm test …` in TS6ES01 and 02; suite `test:legacy` in TS6ES12 and in the check `suites` |
| S9 | SHOULD | TS6ES06 is two steps | Applied: TS6ES06a and TS6ES06b |
| S10 | SHOULD | The daily `expire` gives up what the daily `run` should take | Applied: 72 hours by `updated_at`, never `requested`, `run` before `expire` (TS6ES09, 13), cases |
| S11 | SHOULD | The check script is not protected during reviews | Applied: first check of every step: nothing under autobuild/steps differs from HEAD; TS6ES13 also checks that no code changed |
| S12 | SHOULD | Section 13 is not on this branch, and older rules say no Fable | Applied by the first of the two ways offered: the plan notes quote the rule, its branch, commit and lines, and say what it replaces |
| S13 | SHOULD | Part 4 of `expireCopies` never ends | Applied, as A10, with the case "a second run does nothing" |
| S14 | SHOULD | `kpi:k1 --gate` does not run the new cases | Applied: KPI K1 in the plan, two rows in TS6ES12, a sentence in TS6ES11a |
| S15 | SHOULD | `emptyTenant` changes without a stated proof | Applied: clean.test.ts and two cases in TS6ES06a |

## Model, effort and cost

| # | Kind | Finding | Result |
| --- | --- | --- | --- |
| C1 | MUST | The Fable review runs as an `ab.mjs` review, so Fable builds and may run three times | Applied: one hand-started, read-only agent with its own prompt (`steps/TS6E-security-review.prompt.md`) at a pause after TS6ES11a; TS6ES11b (opus) repairs, opus reviews, check `findings` |
| C2 | MUST | Fable is kept out of building only by notes | Applied: `models` is haiku, sonnet, opus |
| C3 | MUST | The reading list leaves out the permission | Applied: closed list in the prompt with every file named; no `world.ts`, no brief; five lines on what the track adds; `findings` fails when ten central files are not named as read |
| C4 | MUST | A failed sonnet step is tried again on sonnet | Applied: written exception in the notes, attempt 2 on opus, high |
| C5 | MUST | Room for the suite planned against the wrong cap and too late | Applied: entry, 400 s budget, both caps and named core entries in TS6ES11a, with the check `room`; TS6ES12 changes no entry |
| C6 | SHOULD | One builder step holds three jobs | Applied: TS6ES11a and 11b; the hard look keeps only what no earlier step tests |
| C7 | SHOULD | Sonnet may repair concurrency code | Applied: TS6ES10 protects those files while it is built; the reviewer repairs, and the gate then runs their tests |
| C8 | SHOULD | TS6ES02 is too weak on sonnet | Applied: opus, high |
| C9 | SHOULD | Up to two full verifies for documents | Applied: TS6ES13 has none; CHAIN_C.md difference 8 asks for it for build steps, acceptance and closing. The gate proves that no code changed |
| C10 | SHOULD | The same slow files run too often | Applied: in TS6ES10 only after a change below the command; TS6ES11a runs its own file and the suite once, TS6ES11b all of them once after the repairs |
| C11 | SHOULD | Gates repeat ordinary tests the verify has just run | Applied: whole-package runs removed from TS6ES01, 03, 04, 06, 08, 09; named files with least counts, slow, legacy, contract and KPI runs stay |
| C12 | SHOULD | Bad order of checks, a timeout without basis | Applied: report lines, KDB8, room, frozen, lint, typecheck, check, K2, K1, slow files; a line `Slow files:` in every report and a note to set TS6ES11b's timeout from their sum |
| C13 | SHOULD | The usage is read hours too early | Applied: read directly before the agent starts |
| C14 | SHOULD | The cited rule is not on this branch | Applied, as S12 |

## Group 1 stays inside files no unmerged track changes

Exporting from `packages/records/src/system.ts` keeps TS6ES01 inside `packages/records/src` and `packages/records/test`. Checked on
22 December 2026: `git diff --name-only origin/main...origin/claude/final-build-<x>` names no file under `packages/records/` for
ts6a, ts6b, ts6d and t11f, and no open brief of TS6B or TS6D owns one (TS6DS05 reads one test there). The frozen scan
passes unchanged: it looks for importers of the module, not for what it exports. `store/computed.ts` imports `system.ts`, so
the new export closes an import cycle (system, write-back, computed); there is no rule against cycles
(`.dependency-cruiser.cjs`, `biome.json`), and `systemPolicy` is a function used only when called. The merge procedure is
unchanged.

## Warning of `ab.mjs validate`

- "the last step should be kind accept": the documents follow the acceptance run, as `autobuild/CHAIN.md` orders the last steps.
