# TS7CS02a · Independent review of the merge of TS6A and TS7A, and proof that both work here

**Needs TS6A and TS7A merged here** (`node autobuild/steps/ts7c-checks.mjs ready early`; when it fails, write `STATUS: BLOCKED` with that one reason and change nothing).

## Outcome

The run was paused while another agent merged track TS6A (1d8fa6c3a: registry, sealed credentials, the hosting check) and track TS7A (3e2d258fb: the standby engine, the answer 503 while a database is closed) into this branch. Both changed the path of every tenant request, sign-in and the portal, and git could not join them alone.
**You are the independent review of that merge** (docs/REQUIREMENTS.md section 12: tenant isolation and sign-in). You did not do it and nobody can answer a question. You read what was resolved, repair what is wrong, each repair with a test, and write `autobuild/reports/TS7C-merge-1.md`. Then you prove on this machine that the tests and commands of both tracks work together. No feature is built here.

## Read

- autobuild/steps/TS7C-common.md section 1 and 3
- the merges: `git log --merges --format='%h %p %s' -5`; for each, `git show --remerge-diff --stat <merge>`, then `git show --remerge-diff <merge> -- <file>`: it shows only what the merging agent wrote where git had a conflict, or beyond it. What each track meant: `git diff <merge base> 1d8fa6c3a -- <file>` and `git diff <merge base> 3e2d258fb -- <file>`
- for a repair that came after the merge, its commit; "Needs" and "Deviations" of the two tracks only where a doubt needs them (autobuild/archive/TS6A/reports, autobuild/archive/TS7A/reports: grep)

## Owns

- autobuild/reports/TS7C-merge-1.md; repairs of the merge in the files it touched, with their tests; docs/DECISIONS.md (new lines at the end)

## What to look at

Read each of these files as merged, not only its conflict, and give each a verdict line in the report:
1. **The request path**: packages/server/src/middleware/rpc.ts, packages/server/src/app.ts, packages/server/src/index.ts, packages/server-admin/src/app.ts. TS6A answers a refusal of the tenant's database with `TENANT_MOVING` (503, `Retry-After`), TS7A a refused or lost connection with `SERVICE_UNAVAILABLE` (503, `Retry-After`). Each error must reach its own answer whatever the order of the two, exactly one `Retry-After`, a refusal never reported as a fault, an internal error still reported once.
2. **The portal**: packages/server/src/portal/app.ts, packages/server/src/portal/rpc.ts, packages/server/src/portal/signin.ts and routes/signin.ts beside it. TS6A's last commit made every well-formed sign-in answer the same whatever the address; TS7A's 503 must not tell a known address from an unknown one, and must not come before the time floor.
3. **Errors**: packages/api-contract/src/errors.ts, packages/api-contract/openapi/v1.json, packages/api-contract/test/contract.test.ts, both catalogs in packages/i18n/locales. Both codes with their data in the contract, the document regenerated and not joined by hand, no text lost.
4. **The tenant route**: packages/db/src/tenant-db.ts (git joined it without a conflict, which proves nothing), packages/db/src/platform-api.ts, connection-failure.ts, migrate.ts, index.ts, testing.ts, dated-parts.ts. `markInTransaction` must still mark every failure of a started transaction, also on TS6A's second attempt after a refused `hosting.enter` and after a refetched credential, and never one whose transaction had not begun; `hosting.enter` still runs in every tenant transaction; no write can be answered with "try again" after it may have been committed.
5. **CI**: tools/checks/ci-workflow.mjs, .github/workflows/ci.yml and the fixtures: TS7A's rules on job `migrate` whole, nothing of main lost.
6. **Contracts and lists**: docs/contracts/tenancy.md with tools/contract-frozen.json and the lines of docs/DECISIONS.md; packages/db/test/write-path/exports.test.ts; tools/accept/suites.json (every suite of both, the caps); package.json; the shared documents (both sides kept). `git diff --name-status --diff-filter=D <first parent> <merge>` names no file that a side still had.

Report, exactly these parts: `Merges reviewed:` (hash, parents), `Files:` (one line for each file of items 1 to 6: `- <path>: right` or `- <path>: repaired: <what>`), `Findings:` (`M<n> | critical, high, medium or low | <file>:<lines> | <what> | repaired in <test>`; or `none`), `Not checked:`.

## Done when

- `node autobuild/steps/ts7c-checks.mjs merge TS7C-merge-1` prints ok: the parts are there, every file of the list has its line, no critical or high finding is open
- `node autobuild/steps/ts7c-checks.mjs tests packages/server/test/request-path/service-unavailable.test.ts packages/server/test/request-path/service-unavailable-signin.test.ts packages/server/test/request-path/tenant-moving.test.ts packages/server/test/portal/tenant-moving.test.ts packages/server-admin/test/gate/service-unavailable.test.ts packages/server-admin/test/hosting-refusal.test.ts packages/api-contract/test/contract.test.ts packages/db/test/connection-failure.test.ts packages/db/test/hosting packages/db/test/registry packages/db/test/migrate/identity.test.ts packages/db/test/migrate/standby-refusal.test.ts packages/db/test/platform/database-standbys.test.ts packages/server/test/isolation/hosting.test.ts tools/checks/test/ci-workflow/ci-workflow.test.ts tools/db/databases.test.ts tools/standby` prints ok (`tools/standby/test/tables.test.ts` among them: KSB4 accepts the two tables of 3105)
- the report `autobuild/reports/TS7CS02a.md` has the line `Verify: exit 0 in <n> s` of one full `pnpm verify`; when you changed no code, `Verify: not needed, no code changed` is right, because the merge was closed on a green full run

The gate also runs `pnpm install --frozen-lockfile`, `pnpm db:setup`, `pnpm db:migrate`, `pnpm kpi:k1 --gate` and `ts7c-checks.mjs frozen`; you need not.

## Out of scope

Any feature of this track; faults that were in TS6A or TS7A before the merge (name them under `For the chain session:`; a critical one is repaired). Track TS6B.

## For the reviewer

You read this step's own diff and the report. When code was changed: is each repair right, and tested? When none was: try the two riskiest claims yourself, item 1 (which 503 wins) and item 4 (the mark on the second attempt), and stop there.
