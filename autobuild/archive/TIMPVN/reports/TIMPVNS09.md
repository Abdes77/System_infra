STATUS: DONE

Step TIMPVNS09, attempt 2. New: `packages/server/test/live/intake-notion.live.test.ts`. Also two lines in `.env.example`, four rows in `docs/KPI_LOG.md`, three lines in `docs/DECISIONS.md`; `autobuild/kpi.json` and `docs/acceptance/suites.json` as the commands wrote them. No file under `src` changed. Nothing was sent to Notion.

Verify: exit 0 in 3435 s

## What failed and the repair

The gate's type check of the live test failed (TS2488, line 227): `isPropertyId` is a type guard, so after `continue` a refused id had the type `never`. The answer of the guard now goes into a typed `boolean` first. It is a change of types only.

`packages/server/test/live/intake-notion.live.test.ts` **changed after the full run** (this repair, nothing else). As the track session asked, the full run, K6 and the other acceptance commands of attempt 1 were not run again, and no second set of rows went into `docs/KPI_LOG.md`. The hashes noted by the full run differ for this file only.

The review changed `packages/server/test/live/intake-notion.live.test.ts` once more after the full run (what it notes of rollups and of the order, and the removal of the connection when the time limit ends a run): see `autobuild/reports/TIMPVNS09.review.md`.

The full run of attempt 1 is `node autobuild/steps/gate.mjs full TIMPVNS09 --fresh` (test database made new, alone on the machine): 97,754 tests, 97,690 passed, 64 skipped, 0 failed; 2,409 test files, none failed. It covers TIMPVNS08 too.

The suite `verify` of `pnpm accept:run` was not used: it stops at 1,000 s and the run above took 3435 s. No limit was raised (DECISIONS line).

## Done when

**The locked runs exit 0, print their line, and `locked: no request` passes** (run after the repair):
- `env -u INTAKE_NOTION_TOKEN pnpm test:live intake-notion`: exit 0, 11 s; `live intake-notion: skipped, INTAKE_NOTION_TOKEN is not set`; 2 passed, 1 skipped.
- `INTAKE_NOTION_TOKEN=none pnpm test:live intake-notion`: exit 0, 10 s; `live intake-notion: skipped, the terms are not answered (docs/HUMAN_TODO.md, TIMPVN-1)`; 2 passed, 1 skipped.

The two passing tests are the terms function (every text the brief names, and a few more) and `locked: no request` (all locked ways, with a gate that throws on any request, 0 requests).

**The type check** of the brief's gate (`tsc --noEmit -p .tmp/notion-ts-TIMPVNS09.json`): exit 0, 5 s.

**The body ran once more against the fake**, after the repair. A temporary copy (`packages/server/test/live/tmpfake-notion.live.test.ts`, deleted): made-up token, locks left out, `createTestEgress` with `api.notion.com` on 127.0.0.1 set first, `egressFromEnv` not in the file, cursor wait 0 s. 2 passed, both runs returned no failure.
- Run `full` (`fullNotionFake`): 71 requests. Account 1; 10 tables in 11 pages of the list; fields per table 7, 7, 7, 38, 10, 8, 17, 9, 7, 7; rows 3, 3, 3, 12, 100, 4, 6, 9, 3, 3; 3 users. Encoded id as it arrived: 200, 12 of 12 rows with the property; encoded once more: 400. Unknown property id: 400 `validation_error`. 100 ids (31 different): address 2,454, 200; 200 ids: 400. Second page with a smaller size 200; kept cursor 200. Longest cursor 36; no character refused. Property ids 98, 17 with `%`. Rollup items 60 with the property's id; rollup text items 30, one piece each; rollups 8 with the relation written alike, 2 with it not in the schema. `time_zone` empty 10, filled 2. Query answers with `request_status` 16, of them 4 incomplete. Most mentions 25, pieces behind the 25th 0.
- Run `wide` (`wideTable`): 18 requests. 1 table, 135 fields, 20 rows. 100 ids: address 2,274, 200; 200 ids: 400. Groups of 100 and 30 columns: 20 rows each in 7 ms and 5 ms. Two queries with different properties: 20 and 20 rows, 12 sharing a minute, same order.

These figures show that the body works; they say nothing about Notion.

**The KPI log has the four rows, only rows added** (`git diff --numstat docs/KPI_LOG.md`: 4 added, 0 removed):
- KIMP20: 100 % (506 rows, 0 missing, 0 repeated; 15 pages, 15 stops).
- KIMP21: 0 other requests, 0 `import_*` operations that build another (1,113 requests).
- KIMP22: 0 planted secrets found (1 planted). All three from `.tmp/intake-sources/notion.json`, "fake only: Notion was not called".
- K6: navigation p95 71.8 ms, shell 319.82 kB gzip (written by its command).

**K6 against the start:** p95 71.8 ms against 139.4 ms (limit 150). The shell is 319.82 kB against 319.4 kB, **0.42 kB larger**; the command's own target (350 kB) is met. Read strictly, "not worse than at the start" is not met by those 0.42 kB. At attempt 1, the only changes under `apps`, `packages/ui`, `blocks`, `config`, `i18n`, `api-contract` and `sdk` since the last commit that wrote `autobuild/kpi.json` were the feature key `intake.notion` and the Notion labels in `en.json` and `ar-XB.json` (93 added lines). That they are the 0.42 kB was not measured. K6 ran once.

**All commands exit 0:**

| command | exit | time | run in |
| --- | --- | --- | --- |
| `env -u INTAKE_NOTION_TOKEN pnpm test:live intake-notion` | 0 | 11 s | attempt 2 |
| `INTAKE_NOTION_TOKEN=none pnpm test:live intake-notion` | 0 | 10 s | attempt 2 |
| the gate's type check of the live test | 0 | 5 s | attempt 2 |
| phases: `--only typecheck` with `--only lint` | 0 and 0 | 39 s | attempt 2 |
| `node tools/verify.mjs --only check` | 0 | 66 s | attempt 2 |
| `pnpm test packages/server/test/intake/sources` (19 files, 1606 tests) | 0 | 57 s | attempt 1 |
| `git rev-parse --is-shallow-repository` says `false`, so no fetch | 0 | - | attempt 1 |
| `pnpm accept:run --only check:selftest,frozen:reviewed,e2e-gate:reviewed --strict` (all three `pass`) | 0 | 23 s | attempt 1 |
| `pnpm test:e2e e2e/admin/connectors.spec.ts` (1 passed) | 0 | 28 s | attempt 1 |
| `K6_STEP=TIMPVNS09 pnpm kpi:k6 --gate` | 0 | 112 s | attempt 1 |
| full run (`gate.mjs full`) | 0 | 3435 s | attempt 1 |

## For the reviewer

- The live test prints counts, our codes, statuses, lengths and, for characters our patterns refuse, their code points. An unexpected error ends the run with the error's class only.
- The facts that need requests the connector does not make (longer address, id encoded once more, kept cursor, two property lists) go through the same gate as `POST` to the query path and `GET` of a property.
- Left to a person before a second live run, named in the head of the file: a row archived, a row restored from the trash, a column renamed, a relation whose table is not shared.
- With a real workspace the run takes more than ten minutes (the kept cursor); its limit is 30 minutes.
- The type check phase of `pnpm verify` passed while this file had the type error, so it does not cover this live test; only the gate's own `tsc` call found it.

Deviations:
- The terms function takes `Answer:` lines only when indented inside the item, and stays locked if any of them is not `yes` (DECISIONS). TIMPVNS10 has to write `Answer:` indented.
- The test has two tests that run when locked, not one: the terms function and `locked: no request`.
- `pnpm verify` was not run again after the type repair (see above).

Skipped: the live run against Notion. It may not happen before TIMPVN-1 is answered; TIMPVNS10 writes the lines TIMPVN-1 to TIMPVN-3 in `docs/HUMAN_TODO.md` (this step owns no line there).

Searched for existing code (rule 14): nothing; the step is a test of platform code. No dependency added.
