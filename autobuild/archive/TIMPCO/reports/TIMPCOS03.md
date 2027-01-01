STATUS: DONE

# TIMPCOS03: the function

`setRecordOwner` is in `packages/records/src/store/owner.ts` and exported by `@erp/records`. Nothing calls it. New tests: `packages/records/test/owner/write.test.ts` (54: 27 on each storage setting). Four `- TIMPCOS03:` lines in `docs/DECISIONS.md`.

## Fixed lines

Verify: exit 0
`pnpm verify`, alone, 22 December 2026, 07:23 to 07:44 UTC, 1,266.7 s: Test Files 1406 passed, 26 skipped (1432); Tests 52211 passed, 46 skipped (52257). Copy: `.tmp/timpco-verify-TIMPCOS03.json`. It was the third run; see "The two earlier runs".

Mutant W1: killed by refuses when only the creator is wrong: an own record somebody else made (from case 1) (117 tests fail in all)
Mutant W2: killed by refuses when only the owner is wrong: a record the actor made and no longer owns (from case 1) (58)
Mutant W3: killed by refuses when only the creator is wrong: an own record somebody else made (from case 1) (254)
Mutant W4: killed by case 71: a person who may change every record neither takes a colleague's nor hands on one that is not theirs in both ways (170)
Mutant W5: killed by a system actor is refused, on a record nobody made and nobody owns too (5)
Mutant W6: killed by refuses when only the row with the new owner fails the update rule (from case 1) (30)
Mutant W7: killed by refuses when only the stored row fails the update rule (from case 1) (12)
Mutant W8: killed by shows in a conflict no hidden field and no computed field that reads one (7)
Mutant W9: killed by refuses a colleague's record before it looks at the owner id and the version sent (2)
Mutant W10: killed by refuses every version but the stored one with a conflict that names no fields (4 with an older version accepted, 13 with a newer one)
Mutant W11: killed by lets a later update merge from the version before the hand-over (40)
Mutant W12: killed by checks the rules on the row as it will be: new owner, new values and the giver as updater (8 with the `save` values computed with the old owner, 4 with the rules)
Mutant W13: killed by forgets the tenant's kept totals once it is written, not when it is refused (3)
Mutant W14: killed by writes the owner, one history row, one audit row and one event, exactly (6)
Mutant W15: killed by writes once for a command sent twice and keeps its id in the history row (2)
Mutant W16: killed by gives a record to one of two new owners at the same time; the other hand-over is forbidden (2)

Each mutant ran against the four test files of the track (1,471 tests), with nothing else running. The file was restored after each one; `sha256sum -c` against sums taken before the first mutant says OK for `owner.ts` and `write.ts`. W7 was made in `locked` of `write.ts`, where that rule is asked; the others in `owner.ts`. Two more, not asked for, are caught too: the version looked at only after the rules, and the rules seeing the old `updated_by`.

## Done when

- "every TIMPCOS02 test passes unchanged, none skipped; `write.test.ts` passes": in the full verify `rights.test.ts` 105/105, `part-40-settings.test.ts` 1297/1297, `record-owner.test.ts` 15/15, `write.test.ts` 54/54. `git diff --quiet HEAD -- packages/records/test packages/permissions/test packages/server/test` exits 0; no `skip`, `only` or `todo` in `test/owner`. The slowest new test took 734 ms alone (limit 2 s), the file about 9 s.
- "`pnpm test packages/records packages/permissions` passes": exit 0, Test Files 119 passed, 1 skipped; Tests 12163 passed, 2 skipped. None of the skipped tests is in the track's files.
- "the old layout too": `RECORDS_TEST_LAYOUT=legacy ERP_CONTRACT=1 pnpm exec vitest run` with the four paths: exit 0, Tests 1471 passed (1471).
- "`git diff` of `write.ts` shows only `export`": six lines, each with only the word `export` added (`asJson`, `storedOf`, `readAgain`, `idsOf`, `expectedVersionIssues`, `locked`). `index.ts`: `git diff --numstat` gives `1 0`. `git status --short -- 'packages/*/src' apps templates e2e` lists those two and the new `owner.ts`.
- "`Mutant W1:` to `Mutant W16:`, restored": above.
- "typecheck, lint, check exit 0": `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`, each `verify: ok`. The package configs leave test files out, so `write.test.ts` was also checked with `tsc` on a temporary config: no error in it (the ten it gives are in existing test helpers).
- "one full `pnpm verify` exits 0, the copy exists": above. No file under packages, apps, tools, templates or docs/contracts is newer than the copy.

## The two earlier runs

1. 04:04 UTC, exit 1 after 1,699.6 s: one test failed, `packages/server/test/isolation/print.test.ts` "T10A case 8: tenant job print.render: ...", at the 5 s limit (5,007 ms). All others passed. Finding: load only. Alone, the file passed six times out of six (17 of 17 tests); this case took 3.4 to 4.2 s in the first three and 2.1 to 2.8 s in the other three, and 3.1 s in the green verify. It does not use this step's code, and the same failure is recorded in `docs/DECISIONS.md` (T10B closing) and `autobuild/CHAIN_C.md` (21 December). The test and its limit were not changed. It can fail again on a slow machine.
2. 04:34 UTC: stopped from outside by SIGTERM after 1,187.7 s, when the session was paused. It shows no failed test, but it did not finish and counts for nothing.

Deviations:

- `owner.ts` has its own copy of the few lines that build the store context and of the one statement that writes `json` into `data` or `extra` after `computedSets`. The first is inline in `store/index.ts` (frozen here), the second in the unexported `linkSets` of `links.ts` (not owned). No locking, check or SQL of `update` is copied.
- The test of the `job` value calls `recomputeChanged`, the function the job `formula.recompute` runs, with the payload of the event the hand-over wrote. `@erp/records` cannot import the job of `@erp/server`.
- Search is tested on the candidates of `tenant.search_index` with `tsQueryText`, as `records.search` reads them, for the same reason.
- One test more than the brief asks: a hand-over whose last step (the history row) fails keeps nothing.

Existing code used (rule 14): nothing was searched for; the step is platform code. The parts shared are those named in TIMPCOS01.

Skipped: none.
