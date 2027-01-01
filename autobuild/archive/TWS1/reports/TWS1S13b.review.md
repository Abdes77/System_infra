# Review of TWS1S13b "The documents"

1 January 2027, by an agent that did not see the work. The new text was read against the code of `packages/server/src/sites/`, `apps/site`, the migrations 4500 to 4508, 6001, the contract and the KPI records. Mistakes were found in documents only; all are corrected. No fault in code was found.

## Found and changed

| Weight | Where | Problem | Change |
| --- | --- | --- | --- |
| medium | autobuild/reports/TWS1S13b.md, docs/BUILD_REPORT.md | the report said that no review is owed before a merge, and only then named the open row of TWS1S12 in autobuild/FABLE_OWED.md; the build report did not mention it | both now say: the required independent reviews were done and say "may merge"; one further reading, of TWS1S12, is listed as owed and has not been done; the row is the chain session's to close. The row itself was not touched |
| medium | docs/HUMAN_TODO.md 12.TWS1-1 | asked the owner to buy `vanyresites.com`, although the yes was given on 26 December 2026 (docs/ACCOUNTS.md, item 4.1) | now Claude's item, with "the owner has nothing left to do" |
| medium | docs/HUMAN_TODO.md 12.TWS1-2 | "the present Hobby plan may not": the account has the Pro plan (docs/ACCOUNTS.md) | says Pro, and that it has not been tried whether that is enough. docs/design/part-45.md section 18 still says Hobby; no step edits it |
| low | docs/HUMAN_TODO.md, docs/RUNBOOK.md | the health answer was given as exactly `{"ok":true}`; it also carries `door` and `assets` | "begins with" and "with `"ok":true`" |
| low | docs/RUNBOOK.md, the table of times | called the longest times measured, but rounded down and not the longest recorded (shut: 79.5 s in an earlier reading) | 67, 78, 68, 78 and 80 s, rounded up over all readings of KWS6; says that they were measured behind a stand-in |
| low | docs/RUNBOOK.md | the section on a company that does not pay was called "below"; it stands above. `database_keys_missing` also comes for keys that cannot be read | corrected |
| low | docs/HOWTO.md, "Caching" | a kept answer was said to be shown 60 s after a switch-off; the process may take up to 20 s more to notice | corrected |
| low | docs/ARCHITECTURE.md, "The yes" | "with no look set, nothing goes online" is true of a `go_live` yes only; `goBack` and `resumeSite` take no look. The database refuses any change of a version, not only of a decided one | corrected |
| low | docs/BUILD_REPORT.md, the numbers | did not say which step's readings they are (autobuild/kpi.json has a later K2 from the merge of main); the four K4 readings of the comparison stand in no record file, so I could not check them | both said, there and in the builder's report |

## What the builder had not proven

- **The recipe's example** was taken out of docs/HOWTO.md by script and compiled with the settings of `packages/server` (exit 0). `createSiteApp` takes it. Asked through `aroundSite` with a made-up gate: `open` 200; `pages` 200 with `goesOn`, 403 `site_presentation_only` without; `presentation` 200 (nothing refuses for the route, as the text says); without its feature 404. The files are removed.
- **The SQL of docs/RUNBOOK.md** was run as written, as `erp_admin`, on a throw-away copy of `erp_test`, dropped afterwards: off and on again, and `platform_api.site_switch()` answered each. `erp_client` is refused. `erp_dev` was not touched.

## `test:e2e` in TWS1S13a

- The chain session's ruling is quoted there (with one passage left out, marked "[...]") and applied to that one line: commit 8bfc242c6a takes only `pnpm accept:run --only test:e2e --strict` out of the gate in autobuild/plan.json.
- The record in docs/acceptance/suites.json is `fail`, 2,400 s, `timedOut`, 14:14:22 UTC.
- The product code of de0a27dde6 and 3a9d3daaa8 is the same: under `packages` and `apps` only seven test files differ.
- No document makes it a pass: the new row in docs/BUILD_REPORT.md says `fail`, "stopped at its limit, no result", and names GitHub's run beside it; "Not verified" says it again; the older rows stay.

## Also checked

- docs/THREAT_MODEL.md: both sentences that TWS12 corrects are unchanged; only one point was added, and it is true.
- The numbers of KWS4 to KWS7 and K4 against docs/KPI_LOG.md and autobuild/kpi.json; KWS7 is written as missed.
- No line of another track disappeared; docs/DECISIONS.md has only new lines at its end. No steps of an open fault, no private data and no model name in the new text of the product documents.
- Nothing changed under `packages`, `tools`, `e2e`, `apps`, autobuild/kpi.json, `docs/contracts` or `docs/acceptance`. No frozen contract file changed. Nothing was copied from elsewhere.

## Runs after the changes

`node tools/verify.mjs --only check`: ok in 171.4 s. `report.mjs --extras`, `owner-docs.mjs`, `runbook.mjs`, `claude-md.mjs`: exit 0 each. No full `pnpm verify`, as the brief says. No command was refused.
