# Review of the plan of track TUI04, round 1 (23 December 2026)

Three read-only critics on Opus at high: architecture and completeness (A1 to A13), step design (D1 to D15), models and cost (C1 to C12 and one small fix). Each finding was checked against the code. **Applied: 38. Applied in part: 3 (D2, D5, C3). Rejected: 0 whole findings; the rejected parts stand in their rows.** The steps grew from 19 to 22 (S02, S09 split, S16b new).

Is there a setting in `ab.mjs` that keeps retries off Fable while two reviews stay on it? **No.** `ladder()` and `reviewer()` take the strongest tier of `plan.models` for the fourth attempt, a rescue's retry and the third review try, and `validate()` refuses a review on a tier that is not in `plan.models`. So the rule stands in the spec, section 6, "For the track session only".

| Finding | Verdict | What was done, or why not |
| --- | --- | --- |
| A1 notify step hands on the person without `{actor}` | applied | Confirmed (`steps/notify.ts:99`, `notifications/render.ts:250`). Section 3 place 2: every notify step of a run as the person. S01: tests with title "x"; the report lists every other way out with its file. S17: `notifications.list` is an action of the table. |
| A2 collision with TUI02's `refused`, rollback, shared files | applied | Section 5 has a row "TUI02". The member is TUI02's, in S02a. Merge lines and the seed file are named. |
| A3 a refused draft write cannot be said in our words | applied | S02a adds the member and `RefusedNote`, with `feature_off`, `draft_rev`, `FORBIDDEN` and an unknown code tested. `refused` holds only issues, so `FORBIDDEN` and `CONFLICT` need our own `refusedCode` beside it. |
| A4 the browser suite has no room | applied | Section 6: main once more before S18 when the split or the shortening has landed; S18: how the reading is taken; over the limit it is "not met", with both halves of the suite run as proof; nothing raised. |
| A5 rows 54, 57, 103 quietly weakened | applied | S16 presses the button and sees its run. S10 scans the schedule, the approval and the AI form. What stays out is a table in section 9 with reasons; S19 must name it as left out. |
| A6 the upgrade and re-check branches skip role runs | applied | Confirmed: three branches. Named in S01, one test each with a role run. |
| A7 "Add step" answers `null` | applied | S05: `updateRecord` asks its type when the trigger has no record; preset texts; all nine types against the triggers. |
| A8 a function that is off locks the whole workflow | applied | Confirmed (`config-edit-rules.ts:320`). Section 4.1 and S02b `FeatureOff`; S05 follows it. |
| A9 TUI02's condition editor without an answer | applied | Section 5 and the board: not used, a workflow holds formula text and not `Expr`. |
| A10 order values and the lock | applied | Orders 40 and 95; `workflows` is `soldApart` with its text; it shows only when a public plan contains the function. |
| A11 the staff's template editor | applied | Section 4.1 "Staff"; S15 tests the section with both staff sources; staff rows in S17; the sentence on publishing only for members (S04). |
| A12 nobody owns the replacement of the stand-in | applied | S18 must say `QU04.4: not met`; S03's test goes red in the tree of whoever merges second; `checks editor` enforces both. |
| A13 S13's missing states, hooks in a preview | applied | States added. Confirmed that `workflowHooks.create/rotate/remove` have no preview guard: S17 repairs it. |
| D1 gates pass without the step's tests | applied | `checks tests` runs the folders and requires each new test file with a minimum of passed tests, in every build gate. |
| D2 S03 orders what its gate refuses | applied in part | The copy left S03. In S15 a byte-identical copy stays possible, only when TUI05's S04 and S06 are both done: without it QU04.4 would be unmet for a file that exists. |
| D3 `@erp/formula` is no dependency of the builder | applied | Moved to S15 with the editor: `package.json`, lock file, import rule. S03 needs no function list. |
| D4 the block's record type | applied | Confirmed, and more: the `button` block names no type at all and its event carries no id. S09a: the block's type, else the types the page's blocks name; the operand preset to the event's id or the page's parameter; both editors under "Owns". |
| D5 the verify line proves nothing | applied in part | `run`/`verified` tie the log to the hash of every product file at start, end and gate. TUI05's fixed list of allowed reds is **not** taken over (decision of the chain session): a red is set aside only when the track changed neither it nor anything it imports (worked out from the imports), it passes alone, and it stands in `FINDINGS.md` and the report. S18 needs a plain exit 0. |
| D6 KPI rows nobody writes | applied | `K6_STEP=TUI04S18`; K1, K2 and KU rows by hand; "Owns" says so. |
| D7 S16 "Owns" against `protect` | applied | Protected are `packages/server/src/{workflows,middleware,shell}`; the rest may be repaired. |
| D8 the two browser files disturb each other | applied | Unique names, clean start, `afterEach`, different people for approvals, counts against the start. |
| D9 the editor check misses a `Textarea` | applied | `checks editor`, also in S18. |
| D10, C12 split S09 | applied | S09a and S09b; `W/Workflows.tsx` in S09b. |
| D11, C2 split S02, on Sonnet | applied | S02a and S02b, both sonnet at medium with an opus review. |
| D12, C3 pictures before the end | applied; C3 in part | S16b, may repair, before the rights review and the suites. S18 has no reviewer: every reading is tied to the code by a command, and the reviewer of S19 compares the written verdicts with the records. |
| D13 the rights table is not measured | applied | Members and actions are constants, every pair needs a cell, each cell a case, at least 180. |
| D14 merge lines of the frozen contract | applied | Section 6: the track session writes them in the merge commit before S15. |
| D15, C10 S19's gate | applied | No full verify; greps for the step-form file, the action, 8.3 and the paragraph "Left out or not met"; no typecheck and lint. |
| C1 retries on Fable, the 70 % ceiling | applied | Section 6, for the track session; the second attempt of a Sonnet step on opus too (section 13 of COORDINATION.md). The reference to `CHAIN_C.md` is gone. |
| C4 S17's reading | applied | The list of files that decide or show a right; not the tree, the forms, the inputs. |
| C5 the formula seam twice | applied | Only in S15; S03 is one package on sonnet at medium. |
| C6 branches that cannot happen in S11 to S14 | applied | Removed; `packages/server/src` is protected there. |
| C7 the combined diff read again | applied | S10 and S16 look at the new texts, `git diff --stat` and the "Deviations". |
| C8 S17 repeats suites | applied | Without the 153 files and K1; `kpi:k2` stays. |
| C9 `test:a11y` three times | applied | Out of S16; S18 has the whole reading. |
| C11 waiting loses the cache | applied | `checks wait`: four minutes at most per call. |
| Small: S07 searches for `people.list` | applied | The files are named. |

The one warning of `ab.mjs validate` (the last step should be `accept`): the documents follow the acceptance because they carry its readings, as the order of the track asks.
