# TS6B: merge of main ebb138158a (pull requests 348, 352 and 354)

Prepared on a detached worktree of `claude/final-build-ts6b-f`, parents 0dc9c0cccc and ebb138158a (from main 833fdb67bb). Staged, not committed, not pushed. Joined by `git merge`, never by squash, rebase or cherry-pick. Nothing of the withdrawn bundle 19 (0c4c1e7e81) is in it: that commit is no ancestor of ebb138158a.

What main brought: T15D's step S5b (staff may give up stored files that are lost for good); chain F's repairs 31 (sign-outs, who hands a role on, a limit on questions to the registry); the accessibility suite's waits; the owner's answers of 31 December; the design of part 42. No migration, no change of a frozen contract, of `tools` or of `.github`.

## Conflicts

- **packages/server-admin/test/lifecycle/delete-all.slow.test.ts.** Main's version whole. It holds this track's repair (TS6B-F18) and S5b's posted documents; its expected number of kept rows comes from the registered files, in place of `audit.size + 3`.
- **packages/server-admin/test/lifecycle/delete-support.ts.** Main's version whole. It is this track's file plus `plantDocument`, `plantDocumentFile` and their imports; no helper stands twice. `stack.slow.test.ts` merged without a conflict and is the same on both sides.
- **docs/DECISIONS.md.** Both sides' lines, main's first (they go on with main's list), then this track's sections. No line lost, none twice. No record line of a frozen contract is in the conflict; `frozen.mjs --reviewed` exits 0, so `pnpm contract:record` was not needed.
- **docs/KPI_LOG.md.** Both sides' rows, main's K4 of S083 first.
- **autobuild/kpi.json.** K1 and K4 changed on both sides, both on 31 December. Taken: this track's (K1 4917 cases, commit a2304b6c8a, 16:40 UTC; K4 5111 requests, commit 8d99dea932, 18:59 UTC); main's are of 15:58 UTC (c517ac8121). K3, K5 and K6 changed here only.

`docs/acceptance/suites.json` and `docs/BUILD_REPORT.md` are unchanged by main; `tools/checks/report.mjs` exits 0. `tools/accept/suites.json` is main's list with this track's six limits; main changed none of them. `autobuild/archive` and `autobuild/ab.mjs` equal main's; steps, `plan.json`, `state.json` and `ts6b-checks.mjs` are as at 0dc9c0cccc. `e2e/admin/tenants.spec.ts` is as in this branch, and main has the same file now (9b2517322d brought TBLK1's repair).

## Meeting places without a conflict

- **The registry's questions have an end now (main, `REGISTRY_LIMIT_MS`, 35 s).** `databases_list`, `database_region`, `database_endpoint` and `dispatch_endpoint` are cancelled then and give their connection back; the error is a `NoAnswerError`. Read against this track's callers:
  - The role check (`checkAll`, `roleCheckIds`): a list or credential that never came refuses, whether its own 10 s or 3 s ended it or a shared question that began earlier reached 35 s. That is what this track's merge of 833fdb67bb meant.
  - `dispatchCredentialOpens`: the error is no `SealError`, so it rejects and is not remembered as an unusable credential.
  - The worker, the drain and the sleep watch wait less than 35 s; a late rejection is handled (`settlesWithin`).
  - It repairs point (b) of finding TS6B-F32; the line in `autobuild/FINDINGS.md` says so. Points (a), (c) and (d) stay open.
- **`packages/db/src/registry.ts`**: main's limit and this track's key ring per role stand side by side.
- **`packages/db/src/online.ts`**: main's one loader for all step files, and this track's `registryEnv`, which reaches the databases of the registry. Independent.
- **`lifecycle/delete.ts`, `procedures/delete.ts`, `contract.ts`**: this track changed comments and the order of a type there; `other_region` still comes before anything is done, also with `acceptLostFiles`. S5b reads documents through the tenant's own database as before.
- **`alert-rules.test.ts`**: main's four new cases beside this track's lines.

## New ways to a tenant database in main's code

Looked for in every added line under `packages`, `apps` and `tools`: `postgres(`, `connect(`, `databaseUrl`, `*_DATABASE_URL`, `openTenantPool`, `tenantPool`, `getTenantDb`, `listDatabases`, `authDb`, queue and `dispatch`.

None opens a tenant database outside `getTenantDb` and `openTenantPool`, none makes a list of databases, none uses the queue's login. Main's product code adds one `getTenantDb` (the portal's sign-out, `routes/signin.ts`) and one query of the platform (`documents.ts`, the earlier deletion). So no list skips a database of the registry, and nothing had to be repaired or handed on.

## Repairs beyond the conflicts

Main's limit sends the registry's questions over a reserved connection (`sql.reserve()`), which the recorders of two tests did not watch. Main adapted `guard.test.ts` alone. Red on the joined tree before the repair: 3 of 107.

- **packages/db/test/regions/recording.ts.** The recorder notes what is asked on a reserved connection too, and the plain value of a parameter that is sent with its type. Without it two cases of `role-safety.test.ts` were red (`['eu2']`, "asks for one list"). Worse, the cases that expect *no* read of a list or of a credential (`role-safety.test.ts`, `database-loops.test.ts`) could not fail any more. In main those are hollow until this lands.
- **packages/server/test/advertising/funds/events.test.ts.** Its mock makes the list of databases fail on a reserved connection too; before, the case "a list of databases that cannot be read is no refusal" got 200 in place of 500, because nothing failed.

No expectation, limit or product file was changed for them.

## Runs

`NEON_API_KEY` unset, PostgreSQL 16 local, one run at a time.

| Run | Exit | Result |
| --- | --- | --- |
| `pnpm install --frozen-lockfile` | 0 | |
| `pnpm typecheck` | 0 | before the two test repairs and this report; **not run again after them** |
| `pnpm lint` | 0 | the same |
| `pnpm check` | 0 | the same |
| `pnpm test` over role-safety, database-loops, funds/events, before the repair | 1 | 3 failed, 104 passed |
| `pnpm test` over role-safety, server regions, funds/events, isolation/regions, after it | 1 | 1 failed, 278 passed, see below |
| `role-safety.test.ts` alone, three times | 0 | 45 passed each time |
| `pnpm test packages/db/test packages/jobs/test tools/db tools/checks/test tools/standby tools/seed` | 0 | 7496 passed, 4 skipped, 283 s |
| `pnpm test packages/server-admin/test packages/api-contract-admin packages/api-contract/ packages/i18n apps/admin` | 0 | 5890 passed, 4 skipped, 642 s |
| `pnpm test packages/server/test` | 0 | 36213 passed, 73 skipped, 2618 s |
| slow: `lifecycle/{stack,delete-all}.slow.test.ts` | 0 | 15 passed, none skipped, 65 s |
| slow: the files of the acceptance step | **1** | 461 tests of 25 files, none skipped: 460 passed, **1 failed**, see below; 121 s wall time (118.76 s by vitest) |
| `hosts/remove.slow.test.ts` alone, three times | 0 | 59 passed each time |
| at the end: `frozen.mjs --reviewed`, `report.mjs`; `biome check` of the two repaired test files | 0 | |

**Open: the acceptance files are not green.** `packages/db/test/hosts/remove.slow.test.ts`, "a row in schema tenant of a tenant without a row in hosting.tenants": the refusal counted 3 tenants without a row in `hosting.tenants`, the test expects 2. The refusal itself held and nothing was dropped. Main's part of this merge touches neither the test nor `packages/db/src/create.ts`, and three runs of the file alone passed. The cause is **not found**, and it was not tried at main ebb138158a or at 0dc9c0cccc. By reading: either the tenant that is `moved` was not seen in `hosting.tenants`, or a third tenant had a row in schema `tenant` at that moment. Next: the whole list of files again, with the ids that were counted written down if it comes back.

The other failure: "a database that refuses is said at once although another one hangs" (`role-safety.test.ts`) passed its limit of 5 s once, while four files with databases of their own ran beside it. It waits 2 s by design (2.01 s alone). It did not come again in three runs alone nor in the run of all of `packages/db/test`. Taken for load, not proven; the limit was not touched.

Main moved to 2efc83bb8f meanwhile, so no further run was started here; what is missing is run once, after that merge.

The worktree's path upset no check.

## For the reviewer

1. `recording.ts`: does any test that counts `asked` now count something twice? A question with a limit gives two entries, `reserve` and its statement. By the runs above, no.
2. The role check against main's `NoAnswerError` after 35 s (`packages/db/src/role-safety.ts`, `registry.ts`): can a list or credential without an answer end as safe? By reading and by the cases of `role-safety.test.ts`, no.
3. The choice of K1 and K4 in `autobuild/kpi.json`.

## Not verified

- `pnpm typecheck`, `pnpm lint` and `pnpm check` after the two test repairs; a green run of the acceptance files (above). Owed after the next merge.
- No full `pnpm verify`, no browser suite (main changed `e2e/a11y`, `e2e/helpers.ts` and `e2e/admin/helpers.ts`), no split mode, no KPI run; nothing against real Neon or Vercel.
- `ts6b-checks.mjs suites` and `floor` exit with 1 on this tree, as after every merge that changes code: the readings of `registry`, `regions-guard`, `regions-signup`, K1 to K7, `test:e2e`, `test:a11y` and `e2e-gate:reviewed` are older than the code.
- `packages/i18n/locales/en.json` changed on both sides and is used by nearly every package; only the suites above ran.
