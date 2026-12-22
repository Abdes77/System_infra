# TS6ES11a · Isolation cases of restored copies, KDB8, and the track's acceptance suite

Group 2: tracks TS6A, TS6B, TS6D and T11F are in this branch.

**Words.** A *restored copy* is one tenant's data as it was at a moment, in a database of its own beside the live one
(this track). A *restore* is track TRST1's: the live tenant itself goes back in place (`tenantRestore.*`, `pnpm
tenant:restore`, `platform.tenant_restore_runs`). Never use one word for the other, in names, texts or comments.

## Outcome

Every attack of design 5.5 is a case of the isolation suite, with canary tenants beside the copied one, a defect they find
is repaired with that case as its test (Q30.87, KDB8), and the acceptance suite of the track fits into the time caps.

**1. Cases.** `packages/server/test/isolation/restored-copies.slow.test.ts`, titles `restored copies <n>. …`. Tenant A is copied from
its database, B lives beside it, C lives in the other tenant database. One copy per file, not one per case.

1. The copy's database holds rows of A only: every table with a `tenant_id` column, from the catalog, any schema, scanned
   for another tenant's id: 0 rows; and B and C are unchanged in both databases (counts and bucket sums per table).
2. Every role of `DATABASE_ROLES` but the migrator is refused there, by connection, by the registry and by `hosting.enter`;
   `getTenantDb(A)` of a process whose route was forged to the copy is refused.
3. Copying back writes into A only, only the named type, only the chosen ids: B, C and A's other records keep `xmin`.
4. A request naming ids of B, of another type, or a copy of B with A's staff request changes nothing.
5. The branch and the snapshot are gone after a success, a refusal, an error and a resumed kill.
6. Staff without `databases.restored_copies` get `FORBIDDEN` on `request` and `copyBack` (the matrix); a tenant's own session
   reaches none of the four procedures.
7. Report, rows, answers, audit rows, output and errors of a whole life hold no marker value, URL, password or key.
8. An app role cannot read either table; `erp_admin` cannot read the copy.

`pnpm kpi:k1 --gate` does not run this file (it sets no `ERP_SLOW_TESTS`): report its cases and K1 separately.

**2. KDB8**, one line in the report that starts `KDB8:`: rows of other tenants found (0), records copied back that differ from
the copy (0) and how many were compared, seconds and rows per second for a tenant of 20,000 records, records per second
copied back.

**3. The suite**, the last entry of `tools/accept/suites.json`: `restored-copies`, `"step": "TS6ES11a"`, command `ERP_SLOW_TESTS=1
pnpm test packages/records/test/copy-back packages/db/test/restored-copy packages/server-admin/test/restored-copies
packages/server-admin/test/restore/past.slow.test.ts packages/server/test/isolation/restored-copies.slow.test.ts
tools/db/test/restored-copy`. Without the leading variable vitest leaves the slow files out and the suite would look passed.
Its budget is **400 s of wall time**, timeout 600. If it takes longer, make the files share databases and copies; never
drop a case, row or size.

**4. Room.** It is a core suite, so it needs room under **both** caps: 12,600 s core, 16,200 s with the extras (on 22 December 2026:
12,155 and exactly 16,200, before the suites of TS6A, TS6B, TS6D and T11F). They are never raised, no suite is dropped, no
`minPassed` changes. Core entries that ran far under their timeout then (timeout / seconds): `kpi:jobs` 600/304,
`rehearse:split` 600/278, `kpi:billing` 420/199, `kpi:k1:selftest` 300/54, `kpi:rollout` 180/37, `records:slow` 150/14, `kpi:fleet`
130/19, `rehearse:restore` 120/8. The `S09x:check` extras free the second cap only. Run each suite you lower, keep every
timeout at least 1.5 times its measured time, never lower `verify` or `test:e2e`. One docs/DECISIONS.md line per lowered
timeout: old, measured, new.

**5. `docs/THREAT_MODEL.md`**, added lines for restored copies: asset, threat, protection, test. One of them: a copy made before a
person was erased keeps that person's values for up to 14 days. Until track T12I redoes erasures in copies, whoever
erases a person runs `pnpm db:restored-copy expire --tenant <id>` first; new copies are refused by `replay_missing`.

## Read

- docs/design/part-30.md 2.25 to 2.27 and 5.5; packages/server/test/isolation/hosting-move.test.ts;
  tools/db/test/restored-copy/kit.ts; packages/db/test/copy/kit.ts (`tenantSums`)
- packages/server-admin/src/restored-copies/**, packages/db/src/restored-copy.ts, tools/db/restored-copy/** (headers)
- autobuild/CHAIN.md "Room in the acceptance time budget"; tools/accept/run.mjs lines 1 to 40; docs/THREAT_MODEL.md (the
  lines of tracks TS6A and TS6D); the lines `grep -h '^Slow files:' autobuild/reports/TS6ES*.md` finds

## Owns

- packages/server/test/isolation/restored-copies.slow.test.ts (new), inputs in packages/server/test/isolation-inputs/**;
  repairs in this track's code, each with its case; tools/accept/suites.json; docs/acceptance/suites.json (written by the
  command); docs/THREAT_MODEL.md, docs/DECISIONS.md (added lines)

## Do not change

- Existing isolation cases, applied migrations (a repair is a new file `304<n>_…`), tools/kpi/**, frozen files

## Done when

- `node autobuild/steps/ts6e-checks.mjs tests packages/server/test/isolation/restored-copies.slow.test.ts:8` prints ok
- `pnpm accept:run --only restored-copies --strict` exited 0 and `node autobuild/steps/ts6e-checks.mjs room` prints ok (entry, 400 s, caps)
- `pnpm kpi:k1 --gate` and `pnpm kpi:k2 --gate` exit 0; `node autobuild/steps/ts6e-checks.mjs frozen` and `leftovers` print ok
- each of the cases 1 to 4 fails when its protection is taken out in the working tree and put back (what was taken out)
- the report has the table of the eight cases, the `KDB8:` line, the table suite, old timeout, seconds, new timeout, factor
- typecheck, lint and check pass, and the report has the line `Verify: exit 0`

## Out of scope

- New behaviour; the security review and its repairs (TS6ES11b); other documents (TS6ES13).

## Rules of every step of this plan

- Start the database first: `pg_ctlcluster 16 main start`. Nothing runs against a hosted database or service:
  `unset NEON_API_KEY` in every command you run.
- After your last change, one full `pnpm verify` to its end, in the background with a timeout of 3,600 s, and wait
  for it (12 to 23 minutes). It contains typecheck, lint, check and all ordinary tests: after it passed, run none of
  them again. Only when it exited 0 the report has the line `Verify: exit 0`, alone on its line, and below it
  `Verify time: <n> s`. No test, check, limit or timeout is loosened, skipped or retried to get there. If tests fail
  that this change cannot touch, run it once more and put both runs and the tests under `Findings:`; red twice is
  `STATUS: BLOCKED`.
- **A reviewer** who changed nothing writes the line `No changes needed.` alone on its line, then what was checked. One
  who changed anything runs the step's checks and one full `pnpm verify`, and writes `Verify: exit 0` alone on its
  line. The gate looks for one of the two.
- Before the report, `ps -ef | grep -c "[v]itest"` prints 0 and every process you started has ended.
- Ids and counts only in rows, reports, logs, errors and answers: never a value of a record, a URL, a password or a key.
- Tests: own tenants and databases, no assertion on a shared total, no case over 5 s, nothing left behind.
- No new screen and no new browser test (owner, 9 December 2026).
- A new test file that creates or migrates a database, or copies one, is named `*.slow.test.ts`, so `pnpm verify` stays
  under its limit; run it with `ERP_SLOW_TESTS=1 pnpm test <file>` (without the variable vitest leaves it out without a
  word). The gate runs every named file and fails when one did not run. A case there may take up to 60 s; share one copy
  or database per file where no case changes it. The report has one line `Slow files: <file> <seconds> s` per slow file.
- A decision is one line at the end of `docs/DECISIONS.md`, `- <step id>: …`, under `## Final build, track TS6E`. Shared
  documents get added lines only.
- Names of other tracks were compared with the merged code before this group began. Where one still differs, the code
  wins; say so under `Deviations:`.
