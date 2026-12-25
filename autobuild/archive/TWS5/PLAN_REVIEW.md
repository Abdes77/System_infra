# Review of the plan of TWS5

23 December 2026. Three read-only critics; their joined findings were checked against the code of `main` at `869ea4c4d` and of
`origin/claude/final-build-tknw2` at `e14b6d168` before they were applied. All 21 are applied; where the result goes further than the finding or
differs from it, the row says so.

## A. Tool, models, gates

| # | Finding | Done |
| --- | --- | --- |
| 1 | No `fable` in `models`; the Fable review by the session | `models` is haiku, sonnet, opus; the review of S14 is opus at high; note 10 holds when, usage, the row for `FABLE_OWED.md`, note 10a the fixed prompt; S15 checks report or row |
| 2 | S15 gated like the others, without a reviewer | `skip_verify`, the three `--only` commands, `Verify: exit 0`, `review: null`; its reviewer's paragraph is in S16; note 11 corrected |
| 3 | Speed without `--gate` | S12 and S15 check a fresh, non-null reading. `kpi.json` keeps no time, so the reading's detail begins `step <id> at <time>` and the check reads that. A miss is said in the reports, `BUILD_REPORT.md` and the closing message |
| 4 | S06 and S04 on sonnet, medium | Both. In S04 no open decision was left to name: readers, table, identity and the broken row are written in the brief. S05 and S06 stay split |
| 5 | Order of checks | greps and quick checks, typecheck, lint, check, migrations and tests, then KPIs and long suites, in every step |
| 6 | Bounds of the speed run | 30 minutes hard, leftover database dropped, refused under 15 GB free, no concurrent calls, the reviewer does not repeat it. Load: 2.5 million active facts stay, because Q45.508 is about 500 facts for each of 5,000 tenants; archived facts, pages and pictures are cut, the full 200 pages and 100 pictures only for every tenth tenant |
| 7 | Pointers that make builders read large files | Removed from the briefs; the catalog is reached by `grep` |
| 8 | A blocked early step must not issue S13 | S12 no longer depends on S09; S13 depends on S12. So a blocked S06, S07, S08, S10, S11 or S12 skips S13 to S16 instead of issuing S13 too early; note 2 tells the session to replan such a step in its rescue rather than block it. S15 accepts blocked or skipped steps its report names |
| 9 | Text of the pause | As given |
| 10 | Merge repair | One separate commit "TWS5: merge repair", reviewed in S13 and S14 whichever files it touches |

## B. Who may read

| # | Finding | Done |
| --- | --- | --- |
| 11 | MUST: the tool refuses a reader without `toModel` | S13: `TypeError` when the tool is built; cases in S13 and attack 5 of S14; KWS14 and KWS15 know no such pair |
| 12 | SQL of the restore repair in the knowledge folder | `knowledge/restore.ts`, `keepStricterAfterRestore`, exported by `@erp/server`; the staff side registers and calls. The outside list stays at one entry |
| 13 | Where the hook is registered; the assertions | Confirmed: `tools/tenant-restore/cli.ts` imports `restore/engine.ts` directly, and TKNW2 changes `server-admin/src/index.ts` but nothing in `restore/`. Loaded by an import in `engine.ts`. The three assertions with their new values stand in the brief; titles stay (the count of tests is compared by title). `REPLAY_REQUIRED` unchanged. Cases for the command line and for a setting first written after the point |
| 14 | A stricter `knowledge-door` | Four more names; a list `inside` of files that may name the tables; `searchReader` in one file; `assistantReader` only where listed; at least 12 fixtures. The one outside entry holds `listItems`, `listSources`, `readSource`, `readProfile`, `searchReader` |
| 15 | `knowledge.search` is for a screen | Header of `readers.ts`, the how-to, a line for TAS1 and TAS8 (the design of part 46, line 60, names the procedure as the assistant's action) |
| 16 | `extractReader` not for internal files | Header of `readers.ts`, line for TWS16 |
| 17 | Website text of an internal fact coming back | Confirmed: the key is made of category and title, so another title makes a new public fact. S07: the quote rule (archived internal facts too), only public facts in `better`, both tested; at most 30 lines added and 10 removed in `extract.ts`, and a grep for the condition |
| 18 | TKNW2's how-to sentence | S13 replaces it, and item 1 of the section |
| 19 | Recording tenants hold `knowledge.core` | S01: `knowledgeTenant()` |
| 20 | Exports of the module | Named in S05. `searchReader` is not exported: its one user imports `readers.ts` |
| 21 | Order of deployment and rollback | S16 (runbook, `Deploy:` line) and note 11a. `knowledge.crawl` is added to what is switched off before a rollback: the old extraction runs under that key alone, not under `knowledge.core` |

## Answered warning

`ab.mjs validate`: valid, 16 steps, no errors, one warning: the last step is no `accept` step. `autobuild/CHAIN.md`, step 3, puts the documents after
the acceptance.

## Models

Sonnet at medium: S01, S04, S06, S10, S11, S15, S16. Opus at high: S02, S03, S05, S07, S08, S09, S12, S13, S14. Reviews on opus at high; S15 none. One review on
Fable at high, started by the session.
