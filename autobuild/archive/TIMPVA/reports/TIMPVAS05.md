STATUS: DONE

# TIMPVAS05 · Acceptance and documents

## Attempt 2

The gate turned attempt 1 down on its type check of the live test (`tsc --noEmit -p .tmp/va-ts-TIMPVAS05.json`): TS7022 on `got` and TS7006 on `item` in the list of objects. That line had not been run in attempt 1, and `node tools/verify.mjs --only typecheck` does not cover the live test. The only change to a file since: `got` has its type, `Outcome<Paged<SourceObject>>`, imported from the sources' index (no `any`, no ignore comment, no check changed). Everything else stands.

Before the new full run every check of the step in `autobuild/plan.json` but the look at the full run was run and exited 0: `ensure`, the live command without its variable, the `tsc` line, the sources' tests, the KPI file, `accept:run`, the K6, document and file-list checks (the screens check on the draft of this report), typecheck with lint, and `check`.

## What was done

- New `packages/server/test/live/intake-airtable.live.test.ts`; `INTAKE_AIRTABLE_TOKEN=` with a comment in `.env.example` after `INTAKE_PIPEDRIVE_TOKEN`.
- Added sections and lines: ARCHITECTURE "Reading from Airtable (track TIMPVA)" (with "Known gaps"), THREAT_MODEL (one paragraph), HOWTO (one row, one sentence), HUMAN_TODO (12.TIMPVA-1 to -4), BUILD_REPORT "Final build, track TIMPVA", DECISIONS (three lines), KPI_LOG (KIMP20, KIMP21, KIMP22, K6). `docs/acceptance/suites.json` and `autobuild/kpi.json` as the commands wrote them.
- No file under `src` and no other test changed. `autobuild/state.json` was already modified when the step began and is not mine.

## Done when

**The live test runs without its variable, makes no request and exits 0.**
`env -u INTAKE_AIRTABLE_TOKEN pnpm test:live intake-airtable`: exit 0, 13 s; one line `live intake-airtable: skipped, INTAKE_AIRTABLE_TOKEN is not set`; `Tests 1 skipped (1)`. The only test is under `describe.skipIf(!token)`.

**The commands exit 0.**
- `pnpm test packages/server/test/intake/sources`: exit 0, 109 s, `Test Files 18 passed (18)`, `Tests 1323 passed (1323)`.
- `git rev-parse --is-shallow-repository`: `false`, so no unshallow. `pnpm accept:run --only check:selftest,frozen:reviewed,e2e-gate:reviewed --strict`: exit 0, 25 s, three `pass`.
- The `tsc` line of the live test (attempt 2): exit 0.
- `K6_STEP=TIMPVAS05 pnpm kpi:k6 --gate`, once, in attempt 1: exit 0, 159 s; navigation p95 90.1 ms, shell 319.87 kB gzip, "target met". At most 320.0, so no finding.
- `node tools/db/ensure.mjs`, then `--only typecheck` and `--only lint` side by side (exit 0, 50 s), then `--only check` (exit 0, 84 s). After the last document edit the text checks again, `--only check` among them: exit 0.

**docs/KPI_LOG.md has the four rows; the documents have their sections; no line of another track is changed or removed.** `git diff --stat`: only additions in the documents (the other changed lines are in `suites.json` and `kpi.json`, written by the commands). Readings from `.tmp/intake-sources/airtable.json`: 485 rows, 0 missing, 0 repeated, 8 pages, 16 stops; 0 of 581 requests bad, 0 bad builds; 0 of 3 planted secrets. Each KIMP row says "fake only: Airtable was not called".

**The track's commits touch no file outside its own.** This step's working tree holds only the files above; the gate lists the track's.

**Last, the full run of the gate note.** Run again for attempt 2, once, in the background, with the four lines as written: exit code **0**, **4291 s**, **97,469 tests** (97,405 passed, 0 failed, 64 skipped), `airtable-harden.test.ts` in the JSON. It began at 14:22 UTC on 25 December 2026, after the hash line; no hashed file was changed after it. Only `docs/BUILD_REPORT.md` (three table lines) and this report were written after it. (The run of attempt 1 was also green, 4574 s, before the type fix.)

## For the reviewer: what was run and read

- Run: the live command without its variable; the tests of the sources (above).
- A dry run of the live test's code (attempt 1, before the type fix): a temporary copy (`zz-tmp-airtable.live.test.ts`, deleted afterwards) with the gate replaced by the made-up Airtable and a made-up token. Nothing left the machine. It passed. It first showed that the test's own record requests lacked `returnFieldsByFieldId`, which was repaired. The made-up Airtable refuses `filterByFormula`, so the formula lines printed status 422 there; that part is unproven beyond that.
- `https://www.airtable.com/company/developer-terms` fetched once as a web page: the four quoted clauses and "Last Updated: December 1, 2022" are there word for word. No request to `api.airtable.com` or an OAuth address.
- Read: the three Airtable source files; `call.ts` on this branch, `origin/main` (1a94b9df16), `origin/claude/chain-f-repairs-7` (134cf0246a) and `origin/claude/final-build-timpvg` (5a1254be16); the FINDINGS and DECISIONS lines; `run.ts` and `wait.ts`.
- G1 and G7: neither is in `main` nor in this branch. G1 is repaired on `claude/chain-f-repairs-7` (`changedToken`, GET and HEAD only). G7 is repaired on `claude/final-build-timpvg` (`cleanOf` builds its search once). The documents say so.

## Live test: what it does

Two connections (sign-in and pasted token) from the one variable, `connections.test` on both through the procedure; account, objects, fields and one page of up to five tables, and one page of files through the runner; then its own GETs through the gate for the "Not confirmed" points (offset twice and with another size, order of two reads, offset length and pattern, header names about limits, members of a cell in error, missing table, `\u` escapes, the formula). It prints counts, statuses, lengths, our own codes, header names and the member names of an error cell. Its head says it must not be run before the terms are answered.

## Screens owed

| Track | Step | Screen | What it needs |
| --- | --- | --- | --- |
| TIMPVA | TIMPVAS05 | Platform picker | Airtable as a choice with its sign-in (`airtable_signin`); the pasted token only where `intake.airtable_token` is on |
| TIMPVA | TIMPVAS05 | Choosing what to import | the list of bases and tables (`objects`, paged, with its notices), so that a person picks them; "no base" and "not allowed to read" told apart from "nothing to import" |
| TIMPVA | TIMPVAS05 | Notices of a read | words for each notice code of the table in `docs/ARCHITECTURE.md`, "Reading from Airtable" |
| TIMPVA | TIMPVAS05 | Errors of a read | words for `not_allowed` (gone or no longer yours), `cursor_expired` (starting again), `rate_limited` (waiting), `quota_spent` (the month's calls are used), and for `refused` when the server is not set up (staff) |

The catalog has: TIMPVW builds the API only; TUI06 of part 59 has imports and connected accounts in its name but these screens are not in its list of steps. The chain session places them.

## Deviations

- The test takes one token, so it cannot press `connections.test` on a real sign-in and a real pasted token in one run: run it once with each (DECISIONS, TIMPVAS05; 12.TIMPVA-3).
- Beyond the brief: the live test also reads one page of files, asks `LAST_MODIFIED_TIME()=BLANK()` to find a never edited record, and sends one formula with a future time.
- "Known gaps" also has rows for TIMPVAS04a-N1 and -N2, and says for G3 that `claude/chain-f-repairs-7` repairs it; the THREAT_MODEL, HUMAN_TODO and ARCHITECTURE text carries that note too.

## Skipped

- The live check against Airtable: no token is to be used before the terms are answered (`docs/HUMAN_TODO.md`, 12.TIMPVA-1); command in 12.TIMPVA-3: `INTAKE_AIRTABLE_TOKEN=... pnpm test:live intake-airtable`.
