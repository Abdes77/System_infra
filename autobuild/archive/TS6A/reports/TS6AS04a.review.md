# TS6AS04a review

## Problems found

1. **MUST (duplicate scrubbing): fixed.** `packages/db/src/snapshot-fake.ts` `describeFailure` held a third copy of the database-URL scrubbing rule: the same `/postgres(?:ql)?:\/\/[^\s'"`]*/gi` → `<url>` regex as the removed `scrubbed` of snapshot.ts, plus a split/join of one password into `<secret>`. The brief says the scrubbing must exist once in packages/db.
   - Change: `packages/db/src/url-scrub.ts` now has `scrubUrlText(text, secrets)`, which holds the text rule (empty secrets are ignored). `scrubUrlError` uses it, and so does `describeFailure` in snapshot-fake.ts (`scrubUrlText(text, [LOCAL_SUPERUSER.password])`). Behaviour is unchanged. `scrubUrlText` is internal and is not exported from `@erp/db`.
   - Test: a new case in `packages/db/test/registry/registry.test.ts`, "scrubs with one rule…". It checks `scrubUrlText`, `scrubUrlError` and `describeFailure` against the same rule. The export case also now asserts that `scrubUrlText` is not exported. The existing `snapshot-fake.test.ts` still passes.
2. **Note (not changed, outside this step):** tools still have their own URL scrubbers, each with a different rule and marker. They belong to other tracks and the brief did not name them, so changing them here would alter their behaviour:
   - `tools/tenant-restore/capture.ts` (`\S*`)
   - `tools/backup/s3.mjs` and `tools/backup/run.mjs` (any scheme)
   - `tools/rehearse/hosted-restore.mjs` (`***`)

   The url-scrub.ts header now says "no other copy … in packages/db or packages/server" so that it is accurate.

## Checked, no problem

- **Own credential only.** A role opens only its own credential: `database_endpoint` answers the session_user's row, and `openSecret` is called with `credentialAad(id, role)`. Even if two roles shared one platform URL, a row of another role would not open.
- **Environment wins.** It uses `Object.hasOwn`, so prototype names such as `constructor` are not taken for ids. The role's environment is read the same way `tenantPool` reads it.
- **Cache keys.** The list cache is keyed by platform URL and role (60 s). The credential cache is keyed by platform URL, id and role (5 min). Both use the injected clock. Failures and missing credentials are not cached. `forgetCredential` drops one entry.
- **Dispatch.** `dispatch` never reaches `platformApi`: `listDatabases` returns `[]`, and `databaseUrl` and `tenantDatabaseIds` use the environment only.
- **No URL or password leaks.** Platform errors go through `scrubUrlError`. `UnknownDatabaseError` names the id only. The `db.registry_skipped` line holds ids and the role only. Only `databaseUrl` returns a URL.
- **Exports.** `@erp/db` exports `listDatabases`, `tenantDatabaseIds`, `UnknownDatabaseError` and `URL_CREDENTIALS`. `databaseUrl` and the seams are not exported, so `getTenantDb` is still the only way to tenant data. The `exports.test.ts` list grew with reasons and was not loosened.
- **No other `tenantDatabaseIds`.** No earlier `tenantDatabaseIds` exists (T06A).
- **Deviations.** The builder's deviations are recorded in docs/DECISIONS.md and are reasonable. One of them: a `SealError` or a bad key ring rejects `tenantDatabaseIds` instead of skipping the id.
- **Tests.** The tests use a scratch platform database of their own, and keys and passwords are made at run time. Each case asserts real values.
- **Frozen files and licences.** The step changed no frozen contract file (`packages/*/test/contract/**`, `docs/contracts/**`). Nothing was copied, so `THIRD_PARTY.md` needs no row.

## Commands run after the fix

- `pnpm test packages/db/test/registry packages/db/test/snapshot.test.ts packages/db/test/snapshot-fake.test.ts packages/db/test/write-path/exports.test.ts packages/server/test/security/F-12-scrub.test.ts`: 9 files passed, 87 tests passed.
- `node autobuild/steps/ts6a-checks.mjs nosecret`: ok.
- `git diff --quiet HEAD -- packages/db/src/tenant-db.ts`: exit 0.
- `pnpm verify`: `verify: ok in 611.1 s`, exit 0. Tests: 32552 passed, 30 skipped.
