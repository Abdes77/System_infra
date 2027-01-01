STATUS: DONE

# TIMPCOS06: acceptance and documents

No product code changed. Added: ARCHITECTURE section 6 ("Handing a record to another owner"), HOWTO "Give a record another owner", BUILD_REPORT "Final build, track TIMPCO", two `- TIMPCOS06:` lines in DECISIONS, one line in `autobuild/FINDINGS.md`. KPI_LOG, `suites.json` and `kpi.json` as the tools wrote them.

## Fixed lines

K1: 0 leaks over 2,530 cases, 0 failed; 96 of 96 tenant tables, 225 of 225 procedures, 49 of 49 jobs (TIMPCOS05; at the start 0 over 2,510)
K2: 100 %, 14,300 of 14,300 matrix cases (TIMPCOS05; at the start 13,003 of 13,003)
Rights: `pnpm test packages/records/test/owner`: 5 files, 236 tests passed in 19.4 s; among them 1,200 generated roles and records on each of the two storage settings
K3: before list p95 47.7 ms, grouped total 553.3 ms; after 58.4 ms / 648.1 ms, measured again 72.1 ms / 614.3 ms. Both runs met the target (300 ms, 1,000 ms). The list is more than a tenth above the start in both. Verdict: taken as the machine, not the track (the start is from another container, and no code a list or total runs changed: six `export` words in `write.ts`, one export line, one new file with no caller). Not shown by measuring both sides on one machine
K6: before navigation p95 80.3 ms, shell 319.71 kB gzip; after 78 ms, 319.71 kB. Verdict: target met, not worse
Verify: exit 0
`pnpm verify`, 22 December 2026, ended 23:04 UTC, 1,504.0 s: Test Files 1532 passed, 26 skipped (1558); Tests 60764 passed, 48 skipped (60812). Copy: `.tmp/timpco-verify-TIMPCOS06.json`, no file under packages, apps, tools, templates or docs/contracts is newer. It was the second full run, see below
Not verified: a hand-over through an API or screen (there is no caller); workflows, comment notifications and offline devices at a hand-over (read in the code, not run); the browser suites (`pnpm test:e2e`, `test:a11y`: not run by this step); a hosted deployment; K3 before and after on one machine; a trial merge with main run through the tests
Reuse and licences: nothing copied, no package added; nothing generic was built, so nothing was searched for
Unmerged branches: `git fetch origin` on 23 December, main at 869ea4c4d (not merged here). §6.17 is still free: no remote branch holds it (§6.16 is held by t12d, t12d-a, t18l, t20b). Main since our merge base changes of our files only ARCHITECTURE, BUILD_REPORT and HOWTO; BUILD_REPORT and HOWTO conflict (both sides append at the end: keep both), ARCHITECTURE and DECISIONS merge clean. Trial merges of HEAD with the unmerged branches: records.md conflicts with t12d, t12d-a, t18l, t20b (keep both clauses, in number order) and ts9b (keep both sides); `store/write.ts` conflicts with ts10b and ts6e (keep our six `export` words). `tools/contract-frozen.json`, changed by many branches: run `pnpm contract:record` again. `callers.test.ts` will fail after a merge with a branch that adds a file naming `owner_id` until the file has its line in `NAMES_OWNER_ID`: t16c (migrations 1602, 1603), t18l (migration 1800), timpv1 and timpvm (`intake/sources/pipedrive.ts`, a Pipedrive field name), ts10a (`db/src/generated/render.ts`), ts9a and ts9c (`tools/perf/csv.ts`); whichever side merges second adds the line, with a review
For the chain session: (1) TIMPCP: a workflow on `updated` with neither `fields` nor `when` (or with a `when` that holds) starts on a hand-over, design case 52 does not hold; settle it before calling the function, and add the caller's line, its clause and review. A comment not yet notified notifies the new owner; a device without connection shows the old owner until it fetches. (2) The Fable review of this permissions change is owed before the merge (`autobuild/FABLE_OWED.md`). (3) The `owner_id` lines under "Unmerged branches". (4) A random failure on main, `signin-second-factor.test.ts`, about 1 run in 1,024 (FINDINGS), for a repair batch
Deploy: nothing (no migration, no variable, no start-up check; `git diff --stat origin/main...HEAD -- packages/db/migrations .env.example` prints nothing)
Deleted files: none (`git diff --name-status --diff-filter=D origin/main...HEAD -- . ':!autobuild/archive'` prints nothing)

## The failed full run

The first full `pnpm verify` of this step (ended about 22:32 UTC, 1,625.4 s) exited 1: Tests 2 failed, 60762 passed, 48 skipped. Neither test is the track's.
1. `packages/server/test/auth/signin-second-factor.test.ts`, "an altered, expired, foreign-keyed or malformed value reads as none" (line 118). Cause, from the code: it "alters" the signature by writing `AA` over its last two characters, which leaves the decoded bytes the same when the 10 bits they carry are zero. The product is right. New line in FINDINGS.
2. `tools/db/prune-test-tenants.test.ts`, "touches no tenant inside a cutoff ... (d)": 120 s limit. It deletes every closed tenant of the shared local test database, which many runs had filled. Both files passed alone (57 of 57 tests). This one already has its FINDINGS lines.

Before the second run I ran `pnpm exec tsx tools/db/prune-test-tenants.mjs --all` (local test databases only): 2,250 closed test tenants deleted, 337 left. No test or limit was changed.

## Done when

- The four documents have their parts, only added lines: `git diff --numstat` gives 0 removed for ARCHITECTURE, BUILD_REPORT, DECISIONS and HOWTO. The HOWTO example was copied into a temporary file in `packages/server/src` and `tsc -p packages/server/tsconfig.json --noEmit` exited 0; the file was removed.
- `pnpm accept:run --only check:selftest,frozen:reviewed,e2e-gate:reviewed --strict`: exit 0; `pass check:selftest`, `pass frozen:reviewed`, `pass e2e-gate:reviewed`. The clone was not shallow.
- `K3_STEP=TIMPCOS06 pnpm kpi:k3 --gate`: exit 0 twice, "target met". `K6_STEP=TIMPCOS06 pnpm kpi:k6 --gate`: exit 0, "navigation p95 78 ms ...; shell 319.71 kB gzip; target met".
- The report has every line named: above and below.
- `git status --short` shows nothing under packages, apps, templates, tools, docs/contracts.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0; lint and check ran again in the final full verify, with typecheck.
- One full `pnpm verify` exits 0: the `Verify:` line above.

Deviations: the second full run after a failed first one (causes above), with the local test database pruned in between. The K3 seeding also wrote a KS2 row in `docs/KPI_LOG.md` (the tool's own).

Skipped: none.

Ready message: TIMPCO ready (TIMPCOS01 to 06 done, none blocked or skipped): `setRecordOwner`, nothing calls it, no change for people using the app.
K3 list p95 72.1 ms (58.4 first run; start 47.7, other container), total 614.3 ms; K6 78 ms, 319.71 kB; all targets met. `pnpm verify` exit 0 (60764 passed, 48 skipped); `test:e2e` not run.
Not verified: a hand-over through an API or screen; a Fable review of the permissions change is owed before the merge.
Deploy: nothing
Deleted files: none
TIMPCP must settle its case 52 before it calls the function: a workflow on `updated` without `fields` or `when` would start on a hand-over.
