# Plan review of track TIMPU2

Three critics read the first plan (commit 248d661f4, 11 steps): **A** completeness, **B** step design, **C** cost. The coordinator ruled on the findings
that disagreed; the planning agent applied them. The plan has 12 steps now. "Decision n" is the coordinator's ruling of that number.
Tried again by the planning agent before writing: the pieces and the number rules on the 24 made-up `text` documents, the type check of test files, Vitest's `--exclude`, the log check.

## Critic A

| # | Finding | Outcome |
| --- | --- | --- |
| A1 | Halved and joined pieces are asked again | Applied. S04 subtracts by lines, joins `unread` within one page only; two `resumes:` tests. |
| A2 | Text of pages not chosen can be sent | Applied (decision 11). `chosenLines` in pieces.ts (S02); S04 uses nothing else; tests in both with `pages: [3]`. |
| A3 | An outage uses up budget and allowance | Applied (decision 11). S04 "A turn without usage"; one `money:` test each. |
| A4 | A check fails correct answers (shared places) | Applied. S06A: no two rows whose values all have the same places. |
| A5 | Passing the page or text limit is silent | Applied. `over` entries carry `why` (S01, S02); S04 puts them into `unread` once with the notice; tests for page 51 and character 200,001. |
| A6 | Acceptance hangs on TIMPU1 | Applied (decision 9). S09 depends on S08 and has the wordings `Edits made:` and `Edits owed:`; its check picks the one that fits the code. |
| A7 | Part of a number passes | Applied as decision 4 says, so without the new notice code the critic proposed: a refused value is `null` with `value_not_in_document`. S03, `number:` tests by name. |
| A8 | `intake.ai` not handed over | Applied. Decision line in S01, header of extract.ts in S04, `For the chain session:` in S09. |
| A9 | The call's bounds are missing | Applied (decision 11). `maxRetries: 0`, `maxOutputTokens` 4,000 and a test on the input of `ask`; the lost first usage stands in the header. |
| A10 | `tokens` has no way on | Applied (decision 11). `raiseBudget` in S04 with a `resumes:` test. |
| A11 | Used against estimated proves nothing | Applied (decision 7). Live-only KPI KIMP33T, `usedOverEstimate` in the report (S06B); on the stand-in input tokens only, a real test (S06). |
| A12 | The canary cases avoid the open hole | Applied (decision 6). Case `can-instr-column`, proof `model`; named in KIMP35's detail and in S09's ARCHITECTURE text. |
| A13 | Too few injection cases | Applied (decision 6). 15 listed one by one; the sixteenth needs a picture (TIMPU3), a decision line says so. |

## Critic B

| # | Finding | Outcome |
| --- | --- | --- |
| B1 | The script breaks when four steps share a tree | Applied in the form of decision 2: pairs S02 with S03 and S05 with S06A, a worktree each, brought into the main tree one after the other. `notes` in plan.json, `why`, and the briefs. |
| B2 | Rows are lost at piece borders | Applied, and one thing added. 7 lines before a piece are context, **and 7 after it**, and a row belongs to the piece that holds its last line (S02, S03). With lines before alone, the earlier piece still sees the start of the row and gives it half: the row would come twice. Tried with a rough script on the 24 documents (216 rows): 7 rows cross a border and are kept; one row of text-06 was reported lost only because the script picked a wrong line for a repeated value (its real lines, 35 and 44, are both shown), checked by hand; text-17's table is found by code. S06 measures it properly. |
| B3 | As A4, and no test would show it | Applied (decision 6). `passes:` runs the expected tables of all 34 documents through the check and judges S06A. |
| B4 | Deadlock when a frozen test is wrong | Applied. The builder corrects a truly wrong line under `Tests corrected:`; the gate reads either report; the reviewer confirms. The judge is out of `protect` in S06; the half rule covers instructions, sizes and factors only; counts are minimums. S06B keeps the judge protected: it does not work on the cases. |
| B5 | The sizes command cannot be built | Applied. `Limits` type (S01), `Partial<Limits>` (S02), `limits` of `readPieces` (S04). |
| B6 | No safe place for TIMPU1's merge | Applied in the form of decision 9: `notes` in plan.json; S08B's brief says the orchestrator holds the run. |
| B7 | Names with `<` become a second column | Applied. `sameName` compares after `neutral()`, with a test (S01). |
| B8 | The fixed instructions are estimated before they exist | Applied by decision 3 (not in S04 as proposed): S05 comes after S02 and S03. |
| B9 | S04 does not need S06A | Applied. S06A is a dependency of S06; it stays before S04 in the list. |
| B10 | S06 is too large | Applied (decision 7). S06 keeps the run, the tests, the ceiling, the input tokens; S06B has cli.ts, the sizes and the KPI command. |
| B11 | KIMP33I has no channel | Applied (decision 7). Titles `[invented] <document id> <n>`; a failed test counts all its values. S06's gate adds them up and wants 100. |
| B12 | An old verify log passes | Applied to every step (decision 1). A changed file under packages, tools or apps that is newer than the log fails, as long as the step has no commit. Tried with a missing, fresh, stale and failed log. |
| B13 | Time limits under load | Applied (decision 2). In every brief: once more alone, the figure under `Time notes:`; the limit is never raised. |
| B14 | Test files are not type-checked | Applied, wider than asked: also packages/server/test/intake/documents. A check runs `tsc` with the server's settings and counts errors in this track's files only. |

## Critic C

| # | Finding | Outcome |
| --- | --- | --- |
| C1 | Full verify in too many steps | **Rejected** (decision 1). CLAUDE.md, CHAIN_C.md difference 8 and COORDINATION.md section 7 want one full run in every build step. S02, S03, S05 and S06A have one too, run by the orchestrator on the main tree. |
| C2 | Empty review diffs when built side by side | Applied in the form of decision 2, see B1. |
| C3 | Number edges are left to the builder | Applied (decision 4), four rules with each example as a `number:` test. Two clarifications by the planning agent: a hyphen after a letter or digit is no sign (`9-17`, `F-201`), and brackets are a minus only around exactly a number with decimals, so `(12)` stays a value. Tried: the rules refuse no expected value of the 24 documents. |
| C4 | Sonnet would write the prompts | Applied (decision 5). Both texts stand word for word in S02; the gate wants their SHA-256 in the test; no page line is sent. |
| C5 | The fixed-input factor is a guess | Applied (decision 3), in a stricter form: there is no such factor. The estimate builds the real requests and counts them with the real schemas, so it cannot drift. All other factors are decided in the brief. |
| C6 | S06A on too dear a model | Applied (decision 6). Sonnet, medium; every case is listed with proof and stand-in answer. |
| C7 | S08 is mostly done elsewhere | Applied (decision 8). Limit tests in S01, S02, S03 and S04, `reliable:` tests in S04; S08 is sonnet, medium, and is raised when S07 marks a line `concurrency`. |
| C8 | The same tests run several times | Applied. The counting check runs all of packages/server/test/intake from S04 on; the KPI command fails on any failing test of its suite, and `intake-extract.test.ts` is left out of the other test check in S06, S07, S08 and S09. Done by a list of files: Vitest's `--exclude` had no effect here (tried). S08B still runs all of ai-eval. |
| C9 | "Used and estimated" proves nothing | Applied, see A11. |
| C10 | A failed sonnet step is retried on sonnet | The orchestrator handles it (decision 12); it stands in `notes`. |

## Also decided

S08B (decision 10): exactly two cases of packages/intake-docs/test/imports.test.ts are corrected and one stricter case is added; both cases are named in docs/DECISIONS.md with the reason (Q40.430, design 14.1);
its gate wants the reviewer's line `Loosened: no other case`.

**What stays unproven:** nothing is measured with a real model. The wording of the two prompts, the factors of the estimate and the sizes of the pieces are judgment and calculation until a key exists.
