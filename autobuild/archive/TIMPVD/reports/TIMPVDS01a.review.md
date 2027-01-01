# Review of TIMPVDS01a

Five problems found and corrected, all in the documents of the step. No code, no test, no protected path and no frozen contract file was changed. No request was made to `api.monday.com`.

## Problems found

| # | Severity | Problem | What was changed |
| --- | --- | --- | --- |
| 1 | Should | VENDOR_FACTS.md gave `RateLimit` as "`r` left, `t` seconds". The page gives `t` for `minuteRate` and `concurrency` "only present when the limit is exceeded". TIMPVDS02 plans a wait while a minute's calls are *nearly* used and calls an odd header "no wait": for `minuteRate` that wait would never be given, and a fake that always sends `t` would hide it | The facts row; new points 5 (TIMPVDS02) and 6 (TIMPVDS01b) under "Plan changes needed", with the wording |
| 2 | Should | The rollup row said "`is_leaf` false means calculated" without a condition. The status page says it is false for every item with subitems, on classic boards too. Read alone, the row leads to emptied cells that hold the item's own value | The facts row; new point 7 (TIMPVDS03a), with a test to add |
| 3 | Should | The `BatteryValue` row stated as the page's word that `key` is the label's `id`. The page only says "The column's indices and number of occurrences". The conclusion is likely right, but nobody has confirmed it | The row now says it is our reading; a row under "Not confirmed"; new point 8 (TIMPVDS05a prints how many keys are no `id`) |
| 4 | Minor | The same rollup row read as if rollup were on by default for dropdown and people too. The page says those two are opt-in | The facts row |
| 5 | Minor | The two numbers of a status label (the base of plan change 1) rested on one page, whose `id` stands only in an input table | Two more sources in the row: `D/reference/get-column-type-schema` (`id` is "The unique identifier for the label", `index` "The display order of the label") and the vendor's toolkit ("index is an existing label's id, not its position") |

The step's report was brought up to date with these: its list of corrections, "Deviations", "Not confirmed" and "Plan changes needed" (now eight points).

## For the chain session

The briefs themselves were not edited (rule 11). Points 1 to 8 of "Plan changes needed" in autobuild/reports/TIMPVDS01a.md are open until the briefs of TIMPVDS01b, 02, 03a, 04 and 05a take them up. Point 1 matters most: built as TIMPVDS03a is written now, status labels can come out wrong.

## What was checked

- **Pages opened** (all 200, read by searching for the claim and reading the part around it). Under `D/reference/`: groups, items-page, items, status, columns, columns-other-types, column-values-v2, get-column-type-schema, dropdown, subitems, boards, date, connect, subitems-column. Under `D/docs/`: working-with-multi-level-boards, migrating-to-version-2025-04, error-handling, rate-limits. Under `A/`: migrating-to-the-new-oauth-flow, oauth-2-1. Also the npm package `@mondaydotcomorg/agent-toolkit` 5.81.0, read as text. The other rows of the table agree with their pages, the builder's own corrections included (the OAuth sentence is not on `A/oauth-2-1`; the 429 rows are in the error table; that table names neither `FIELD_LIMIT_EXCEEDED` nor `DAILY_LIMIT_EXCEEDED`). The toolkit does ask the sub-item board by its id.
- **Files behind "What exists".** Read whole: define.ts, cells.ts, answer.ts, wait.ts, registry.ts (first part) and text.ts. Read in part: pipedrive.ts (source), run.ts, call.ts, kit.ts. By exports or names only: types/pipedrive.ts, cases.ts, cases-extra.ts, breakers.ts, table.ts, the two registry tests, features.ts, contract.test.ts. Every path in the table exists, and 31 rows name a `packages/` path. Only `pipedrive` is exported from the source file. `ConnectorOperation` has no `sources`, here or on main `b069e2035`. `call.ts` returns `http_<status>` before `read`, as plan change 2 says.
- **docs/DECISIONS.md.** The eight lines hold the content of the brief. Orders 159, 471 and 507 were read on the branch `claude/coord` and support what the lines say. The memory and time figures of line 3 come from the brief and were not measured again.
- **Added lines only**, against the base: VENDOR_FACTS.md `22 0`, docs/DECISIONS.md `11 0`.
- **Commands.** `node tools/verify.mjs --only check`: ok, run again after the last edit of those files. The full `pnpm verify` was not run: the gate note asks for no other run, and only documents changed.
