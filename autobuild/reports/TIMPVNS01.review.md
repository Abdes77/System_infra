# Review of TIMPVNS01

Reviewed `git diff 1c7ebffeb a2744894e`: the report and two DECISIONS lines. Vendor pages were opened again on 2026-12-24 as `.md` (the 24 the report cites, and versioning, user, retrieve-a-page, retrieve-a-page-property, read-page-property-values). `api.notion.com` was not called and no Notion connector was used. Every row was compared with its page, and the quoted texts were also searched by script.

## Found and corrected (in `autobuild/reports/TIMPVNS01.md`, `docs/DECISIONS.md`)

| # | Severity | Problem | Change |
|---|---|---|---|
| 1 | medium, decides code | `time_zone` was given as settled ("always `null`", a 2021 changelog entry), also in DECISIONS and for TIMPVNS09. Today's page-property-values calls it "An IANA time zone" or null and says only that an omitted one returns `null` | two rows, one per page; "Not stated", the plan changes and the DECISIONS line say it stays open |
| 2 | medium, decides code | The cursor quote "do not parse, modify, or validate" is not on the changelog page cited. It is on reference/versioning, which also says cursors may change in length and format and are not to be stored. Our pattern (at most 2,048 characters) goes against that advice, and nothing said so | row with the right page; "Not stated" names the risk; plan notes for TIMPVNS03 and TIMPVNS09 |
| 3 | medium | "Not stated" missed what a page states: `filter_properties` has `maxItems: 100` on `GET /v1/pages/{id}` (query and search name no maximum) | added; it supports our limit of 100 |
| 4 | medium | "What exists" named only track timpvg as adding lines to the shared files. `origin/claude/final-build-timpvm` adds them too, and timpvg also changes `call.ts` | corrected |
| 5 | medium | No row gave the members of a row (`is_archived`, `in_trash`, `url`, ...), which TIMPVNS02 and TIMPVNS04 need | row added |
| 6 | low | Missing: values of a `show_original` rollup stand in `results` with `array: []`; a group's `name` and both parts of a `unique_id` can be null; 406 is `row_limit_exceeded`, and the schemas list more codes; 404 and 403 of the property endpoint; no order without a sort | added |
| 7 | low | Two claims were not on the page cited: "unknown types are to be expected" (property-object), and why `workspace_name` is null (get-self; the reason is on reference/user) | the first replaced by the versioning page's words; the second cut to "text or null" |
| 8 | low | The report was 17.7 KB against "about 15 KB" and did not say so. With the added facts it is about 20 KB | named under Deviations, not cut |

## Not settled

- **Terms.** The address answers with a script shell here too, and `notion.notion.site` is not reachable from this session. I did not compare the words of 3.1(c), (h) and (l) with the page. A web search summary, not the page, showed the token clause as item (l). The report rightly says the words come from the planner's helper.

## Checked without a finding

- The other rows, among them the version, title-only default, unknown property id, query and search bodies, 10,000 limit, windows, cuts at 25, rate limits, codes of the status page, parents and users.
- File and line numbers under "What exists"; TIMPVH is not in the code.
- "Plan changes needed" against the briefs TIMPVNS02 to TIMPVNS10: apart from the notes above it holds, and no "Done when" changes.

## Checks

- The step's commands in `autobuild/plan.json` all exited 0 on the corrected report. After the last wording change `node tools/verify.mjs --only check` ran again: exit 0; the report has 51 fact rows.
- Full `pnpm verify` was not run: the brief's gate note excludes it, and no code changed.
- No frozen contract file and no path closed to the builder was changed. No file was copied, so `THIRD_PARTY.md` needs no row. `autobuild/state.json` was already modified when the review began; I did not touch it.
