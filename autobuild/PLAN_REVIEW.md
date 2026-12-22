# Plan review of track TIMPFB (keeping a file for a record)

One round, 22 December 2026: three read-only critics read the plan; the coordinator merged their findings
into the 19 points below. The planning agent checked each against the code and
`docs/design/part-40-settings.md` before applying it. `node autobuild/ab.mjs validate` is clean.

## Applied: design and security

| No. | Finding | Where, and how | Checked |
| --- | --- | --- | --- |
| 1 | `keepBytes` step 4 could remove the bytes of a file scanned, released and claimed meanwhile | S03: read the row again; remove only when it is infected, failed, deleted or gone; own, same size and hash, `scanning`/`clean`, kind `intake_file` or `attachment` is `ok`; anything else `taken`, bytes untouched. Tests in S03 (SQL stand-in), S06 (real functions), S07 point 1 | `claimFiles` takes kind `attachment` only, so a released file does change kind under a late call |
| 1b | Different bytes under one id | S03, "Two calls with different bytes": size and hash are written by the insert alone, no update sets them, rows are never deleted (0305 revokes delete). One insert wins; the loser reads the committed row and is `taken` in step 2, before any store call. So every write under an id carries the row's hash. No lock or conditional write. An interleaving test at each point, and a test that no update sets the two columns | `writeOnce` is no help: a repeat after a cut must write again; `write` replaces atomically |
| 2 | Case 75 and others were open to two readings | S02: table "Form -> exact result", in the same words as S03 to S05; S07 reads it | case 78 lets a trailing dot be refused or read as the same host: fixed as `not_allowed`, capitals as `ok` |
| 3 | `scanKept` on a deleted row, and a verdict that changes no row | S03: never `clean` with `deleted_at`; read again and answer from the row; tests. Added: the person's own released clean file answers `clean`, so a repeated job does not call it failed | the design leaves both open |
| 4 | `dropKept` could remove bytes of an id only read before | S03: exactly the ids the update returned, plus rows already marked; S04 tests release against drop in both orders | |
| 5 | Unresolvable names would hide a hole in KTIMPFB1 | S05: every generated host resolves and leads to a counting trap; 0 lookups, 0 connections, exactly `not_allowed`; the verdict comes from the generator's pieces. S02 counts lookups in 62 and 78 | `createTestEgress` takes a function per host, so lookups can be counted |
| 6 | `startTestServer` cannot send an endless body, `createTestEgress` trusts its own certificate | S02 and S05 name `vendor-http.test.ts:253-275`, `request.test.ts:297-314`, `mail-socket.test.ts:235-250` | |
| 7 | Two `LinkHost` entries for one host | S05: allowed when one entry matches host and prefix; test in both orders | |
| 8 | A release in a transaction older than the scan's would break `takeBack`'s sign | S04: `scanned_at < now()` in the release; test with overlapping transactions | `now()` is the transaction's start in both statements |
| 9 | S05's outcome contradicted P20 | S05 reworded; S08's HOWTO says it | |
| 10 | The K1 swap in `files.pending` proves nothing | Dropped; `isolation-inputs/files.ts` is protected and out of scope. `keptFileId` stays in types, world and `ownIds`; cases 60, 75, 77a, 77b hold the proof with a control in B; S07 point 10 reworded; the requirement's text says so | `files.pending` filters `kind = 'attachment'`. In 75, B's id used in A gives A a file of its own, because the key starts with `tenant_id`: the case asserts that B's row and bytes stay |

## Applied: gates

| No. | Finding | Where, and how |
| --- | --- | --- |
| 11 | S02 changes the shared world | Subcommand `neighbours`: the isolation folder without the new file, `ai-eval`, `branding`; 197 s here. Vitest's `--exclude` was tried and does not reach this repository's projects (the file still ran), so the files are listed |
| 12 | A stale or missing full run could pass | `verified` also reads `.tmp/verify-<id>.log`: first line `start <epoch>`, last `exit 0`, begun after the last change of every file the track changed under `packages/`. Compared with the start and not the end, so an edit during the run counts too. Reviewer rule in each brief; S02, S03, S05 name their red labels |
| 13 | Scripts and frozen files could change | Both scripts in every `protect`; `frozen` in S03 to S06, which also binds a reviewer |
| 14 | Label matching | Leading `#`, `*`, `-`, `>`, spaces and any `*` or backtick are ignored |
| 15 | Flaky failures | Every brief with a full verify: file alone, whole run again, at most twice, then BLOCKED; no other vitest meanwhile |
| 16 | KPI rows | `kpi-log` wants rows of step TIMPFBS08, written by hand; S08's gate runs `kpi`, which writes KTIMPFB1 and KTIMPFB2 from the halves' report into `autobuild/kpi.json` through `writeReading` |
| 17 | Named titles | `KTIMPFB1:` and `cut <function>:` for the five functions, asked by the gates of S05 and S06 and by `kpi` |
| 18 | Order and time of the checks | Cheap checks first, then `together`: typecheck, lint and check beside that gate's vitest and K1 commands in turn. In S08 the halves keep their documented order (phases, 1, 2, merge) with nothing beside them, because `verify.mjs --only` empties their folder |
| 19 | S05's model | Built on sonnet at high, reviewed by opus at high; reading list cut to line ranges; S01's report is read in S04, S05, S06, and in S07 after its own findings |

S08's gate no longer runs the track's own test files a second time: the halves run them and `kpi` reads their result.

## Refused

| Finding | Reason |
| --- | --- |
| Drop the full verify of S01, S06 or S08 | The spec and CHAIN_C difference 8 ask for the report line in each build step; no check is run less often to save time |
| Drop the review of S06 | The same; S06 may repair the order in `keep.ts` |
| Drop the builder's unsplit verify in S08 because the gate runs the halves | It is the one unsplit run of the step; the halves are the gate's stand-in for the 1,000 s limit |
