# TS7C: independent review of the merge of main b97228fce

Merges reviewed: 75e652770 (parents f6cc10ec4, our track, and b97228fce, main), the repair 59d4124ca, the picked commit b9abdcc2c. Reviewed at head 7a7630efb. The merge has two bases, 97c0c027d (TS6A) and 3e2d258fb (TS7A); each side was read against both.

**Verdict: the merge is right, and so is the repair 59d4124ca.** Behaviour was not changed. Two comments that the merge had made untrue were corrected, and what the merger had only read is now proven by four new cases.

## The four questions

1. **Another database, `hosting.enter` skipped, statements twice, a write on a copy: no.**
   - Every tenant transaction ends in `transactionOn` (packages/db/src/tenant-db.ts:954), on the copy, on the database itself and on a renewed credential. It calls `hosting.enter` for every role but the migrator (tenant-db.ts:1084-1137).
   - A credential is renewed only while nothing but `begin` was sent (`attempt.started`, tenant-db.ts:934). A single statement is repeated only when it was never sent (`connect`, tenant-db.ts:290-315, 427-444).
   - The caller's function can run twice in one case only: a read on the copy that a recovery conflict or a lost connection stopped (tenant-db.ts:826-853). That is TS9A's design and concerns reads only.
   - A write with a reporting handle is refused before any lookup (`runWriteTransaction`, "the reporting copy is read-only").
2. **The repair is right.**
   - `sealedUrls` is set where a sealed credential opens a pool or is served by one (`usePool`, `keepPool`, tenant-db.ts:173-190), and nowhere else. No path that serves a sealed credential misses it.
   - An environment URL is never renewed: `poolAfterFailure` asks `environmentUrl` first, also for a pool that a credential was served by earlier (new case).
   - A renewal that ends a pool a reporting read uses (new cases): a read that ends within 5 seconds keeps its answer from the copy; one that waits for its place runs once, on the new side; one still running after 5 seconds is run again, on the new side. The copy's own refusal forgets no credential.
3. **Failures are marked and answered as before.** `markInTransaction` stands in `transactionOn`, so it covers the copy too; an error of the copy that leads to a rerun is dropped with its mark. rpc.ts reports and answers 503 or 500 as TS7CS02a left it. The lines `reporting.fallback` and `db.credential_refetch` hold ids, role and reason only.
4. **Nothing is lost.** Compared line by line for every file both sides changed: what is missing was replaced on purpose. `tools/accept/suites.json` holds all 91 suites of ours and all 97 of main (seven time limits are main's lower ones). `ci-workflow.mjs` is main's; this track never changed it. `tenancy.md` is main's text plus our one sentence in §1.7; the manifest and both parents' record lines are there. **Removing the merge line of 56d8b220 was right:** main's c8f703acb replaced that very line by a change record of the same hash, because two merge lines named the same parent.

## Files:

- packages/db/src/tenant-db.ts: repaired: only the comment of `Pool.sealed`, untrue since 59d4124ca
- packages/db/src/connection-failure.ts: repaired: only the head comment "There is no second list"; TS9A brought one (`CONNECTION_CODES`)
- packages/db/src/reporting.ts: right
- packages/db/src/registry.ts: right
- packages/db/src/standby-registry.ts: right
- packages/db/src/seal.ts: right
- packages/db/src/url-scrub.ts: right
- packages/db/src/tenant-work.ts: right
- packages/db/src/migrate.ts: right (as main; the generated phase is left out while a standby is configured)
- packages/db/test/registry/fenced.slow.test.ts: repaired: four cases added
- packages/db/test/registry/pools.test.ts: right
- packages/db/test/reporting-fallback.test.ts: right
- packages/server/src/middleware/rpc.ts: right
- packages/server/src/app.ts: right (its diff)
- packages/server/src/auth/signin-hooks.ts, packages/server/src/routes/handoff.ts: right (their diffs)
- packages/api-contract/src/errors.ts, packages/api-contract/test/contract.test.ts: right (their diffs)
- packages/server/test/request-path/service-unavailable-signin.test.ts: right (its diff)
- packages/db/test/connection-failure.test.ts: right (its diff)
- tools/accept/suites.json, tools/checks/ci-workflow.mjs, tools/contract-frozen.json: right
- tools/standby/*: right (compared by lines, not read whole)
- tools/kpi/test/kpi.test.ts, tools/kpi/test/sample.vitest.config.mjs (b9abdcc2c): right
- docs/contracts/tenancy.md (not changed by this review): right
- docs/DECISIONS.md: right (its contract lines and the lines of this merge)
- autobuild/kpi.json, docs/acceptance/suites.json: right (main's, plus this track's own readings)

## Findings:

- **TS7C-M1, low, packages/db/src/tenant-db.ts:146-150 and packages/db/src/connection-failure.ts:16-19**: two comments no longer true after the merge and 59d4124ca. Repaired; comments only, so no test can fail for them.
- **TS7C-M2, missing proof**: the behaviour of reporting reads when a renewal ends their pool was only read. Now four cases in packages/db/test/registry/fenced.slow.test.ts, "a reporting copy at the URL of the sealed credential, whose renewal ends their pool". Tried: without the line of 59d4124ca in `usePool` two of them fail with 42501; without the guard for the copy in `entering` a third fails. The fourth (an environment URL) was not tried against changed code.
- **TS7C-M3, medium, open, packages/db/src/tenant-db.ts:767 `rerunCause` (stood in main alone)**: when the copy refuses the connection itself (`42501` FATAL after a fence, by its code also `28P01` after a rotated password), the read is not run on the database itself. Shown for the fence: the caller gets the refusal (503), until the copy's kept state ends (up to 10 seconds). `28P01` would be a 500; read, not run. No data is exposed. **For TS7CS09c**, whose slow case "the same after a fence of A" can meet it; its brief lets it change only `reportingStatement` in tenant-db.ts, so it needs `rerunCause` too.
- **TS7C-M4, low, open, packages/db/src/tenant-db.ts:236 `poolOfUrl` and `sealedPool` (stood in main alone)**: a pool the copy opened counts as `proven` without ever having connected, so `openTenantPool` can hand it out for a sealed credential untested. Seen with a closed port; the next tenant read renewed the credential and reached the new side. For whoever next changes the pools.
- **TS7C-M5, low, open, packages/server/test/isolation/cross-cutting.test.ts:1114 (stood in main alone, T12F)**: "network: 3." draws two networks from 256 independently; when they are equal (1 run in 256) it fails. It made the first full verify red. Shown by forcing them equal: the same failure. No leak. Repair: draw the second until it differs. For the next track that touches the network allow-list.
- Known, not counted: the proof of a copy is kept for the life of the process (packages/db/src/reporting.ts, `identities`), so after a switch a copy of the old side can be taken for current. TS7CS09c builds the repair.

## Not checked:

- `standby:switch` and the REPORTING_ variables (out of scope), and main's own changes beyond the files above.
- `pnpm test:replica`, `pnpm test:split`, `pnpm test:e2e`, `pnpm test:a11y`, the K readings other than K1. A real physical replica was not used: the copy in the new cases is the same database at the same URL.

## Runs

- packages/db/test/registry, packages/db/test/hosting, the reporting tests of packages/db, connection-failure, request-path/service-unavailable*, tenant-moving, isolation/reporting-copy, the api-contract test, ci-workflow and kpi.test.ts, with `ERP_SLOW_TESTS=1`: 29 files, 439 tests passed. An earlier run had one failure, in a new case that expected only one of two right log reasons; corrected, then the file passed 6 of 6 runs alone.
- `node autobuild/steps/ts7c-checks.mjs static`: ok.
- `pnpm kpi:k1 --gate`: 0 leaks, 2778 cases, 0 failed (it wrote autobuild/kpi.json).
- `node tools/checks/frozen.mjs --reviewed`: ok, 53 files.
- Full `pnpm verify`, first run: exit 1 after 2,014 s, one failure of 72,421 tests (TS7C-M5); that file passed 3 of 3 runs alone.
- Full `pnpm verify`, second run, same tree, nothing beside it: 1790 files and 72,371 tests passed, 50 skipped.

Verify: exit 0 in 2048 s
