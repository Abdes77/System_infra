STATUS: DONE

Merge of `origin/main` (6befe96fa) into `claude/final-build-t12e` (39b392004), resolved and staged, not committed.

Verify: exit 0 in 1541.1 s

(1,513 test files and 58,044 tests passed, 26 files and 48 tests skipped, none failed; over the 1,000 s step gate on this machine. No limit changed.) Only the wording of one line in `docs/DECISIONS.md` and this report were written after that run; `frozen.mjs` and `--only check` ran again after them.

## Other commands

- `pnpm install`: ok; `pnpm-lock.yaml` is main's plus this track's packages, nothing of main removed.
- `erp_test` dropped, `pnpm db:setup`: ok, 5 roles, 5 databases. `pnpm db:migrate`: 9 files applied to `erp_dev`, then 0. The test setup migrated the fresh `erp_test` itself.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: ok. `node tools/checks/frozen.mjs`: 53 frozen files match the manifest.
- `node tools/checks/findings.mjs --report --write` and `pnpm api:openapi`: no change.

## Code conflicts

- `packages/db/src/schema/tenant.ts`: both sides only appended to the file. It is main's file, then this track's block of ten tables as written; the diff against main is 178 added lines and none removed.
- `packages/db/test/client-role.extras.json`: main's three money tables, then this track's ten.
- `packages/db/test/tenant-tables.test.ts`: both comments kept; counted from the merged manifest: 53 restore, 48 keep (46 without the two change-feed tables), titles updated.
- `packages/server/test/billing-stage/matrix.test.ts`: main's list of reads plus `signin.ssoList` and `signin.scimTokens`.
- `packages/server/test/isolation-inputs/types.ts`, `tools/checks/pins.mjs`: both sides.
- `docs/contracts/tenancy.md`: §6.5, §6.6 and §6.8 of this track, §6.7 of main (T20E's host sentence).
- `tools/contract-frozen.json`: main's, then `pnpm contract:record`.

Shared documents: a script compared every line of `FABLE_OWED`, `ARCHITECTURE`, `DECISIONS` and `KPI_LOG` with the base and both sides: none lost, none doubled. `FINDINGS.md` is main's text, because main already holds all eight lines of this side. `autobuild/kpi.json` is main's.

Merged by git without a conflict and read again: `app.ts`, jobs, procedures, emails, contract index, feature keys, isolation world and inputs, `client-role.allow.json`, `tenant-tables.ts`, `platform-api.ts`. Both sides are whole.

## What main now asks of this track

- T06C's cap on database work: a transaction can now fail with `TenantBusyError`. `packages/server/src/routes/sso.ts` caught it on the callbacks and sent the person to `/login?error=sso_error`. `refuse` now rethrows it, so the app answers `429 TENANT_BUSY` with `Retry-After`. This is a product change on the sign-in path made in this merge, for the reviewer to look at. Test added in `packages/server/test/sso/oidc-flow.test.ts`: "the tenant's cap on database work: 429 TENANT_BUSY as everywhere, not a refused sign-in".
- The new checks `quota-sites` and `ai-catalogue` ask nothing of this track.

## Renumbered ids

None. No tenancy clause, migration number or HUMAN_TODO item of the two sides clashes.

## Frozen files where both sides changed

- `docs/contracts/tenancy.md`
- `packages/db/test/contract/client-role.allow.json`

## Deviations

- The two CONTRACT lines are merge lines as `pnpm contract:record` prints them. The check refuses a review field in that form, so `review: autobuild/reports/T12Emergemain1.review.md` is named in a "T12E merge of main" line of `docs/DECISIONS.md` instead.
- A first full verify was stopped by hand after about 20 s to add the `TenantBusyError` repair; the reading above is the complete second run.

Skipped: `node tools/checks/frozen.mjs --reviewed` (it needs the merge commit and the review report). K1 and K4 are not measured again here; `kpi.json` holds main's readings until the track measures them.
