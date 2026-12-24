# TADHS14b: review

One problem found and fixed.

1. **Low (the brief's attack case "a query that names a second path"): Meta's `id` in the query was let through.** Discovery
   refused `ids`, not `id`. `GET /v27.0/?id=<number>&fields=owned_ad_accounts` passed `checkAccount`, while the same read as
   `GET /v27.0/<number>` is refused as `manager_call`; `?id=me/accounts` passed the rule on lists of Pages, which looks at the
   path and `fields`. Low, because the token is the tenant's own, so Meta shows only what its owner may see. Whether Meta takes
   an edge such as `me/accounts` as `id` was not looked up. `isPlainMetaRead` in
   `packages/server/src/advertising/transport/accounts.ts` now refuses both names, in any spelling. Three new cases in
   `discovery.test.ts` ("no query that names a second path"). Before the fix I called `checkAccount` directly with the first two
   addresses and with `me?id=<number>`: all three were allowed. One line in `docs/DECISIONS.md`.

## Checked, nothing to change

- `sendDiscovery`: order of the lines, features, stop, the pacing key, another tenant's or another connector's connection. The
  POST list by exact path, encoded slashes, trailing slashes, method overrides, Microsoft's `Accounts/Search` by user only.
- `asksForPageToken` is the old rule of `sendWire`, moved without a change for that door.
- `signedInAccounts`: digits only, in order, empty in every case the brief names.
- `setFakeWire`: refused outside `APP_ENV=test` and without effect there if set before; it answers after all checks and before the
  credential; a throw is `lost`, code `fake`. The one-line change of `vitest.config.ts` is needed and tested.
- The exports against `autobuild/SPEC.md` Q41.415, the tests against the brief's attack cases, stubs, secrets in errors and logs.
- "Two test files" is proven through a second module instance and the isolation rule, not two files side by side. That is enough.
- No copied file, no new dependency. No frozen contract file changed, by the step or by this review.

## Runs

Verify: not run, `pnpm test packages/server/`, `pnpm test packages/server/test/advertising/transport packages/server/test/connectors/oauth-golden.test.ts tools/test/vitest-projects.test.ts`, `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`

- The builder's `.tmp/verify-TADHS14b.log` ends with `exit 0`; `packages/egress`, `packages/db` and `packages/config` are untouched.
- Transport, golden and project tests: 13 files, 732 tests passed. After them only the comment above `isPlainMetaRead` was
  wrapped anew; the run of the whole package came after that.
- `packages/server`: 530 files and 9,239 tests passed; 20 files and 30 tests are skipped, none by this step or this review.
- typecheck, lint, check: exit 0; check was run again after the last edit of `docs/DECISIONS.md`.
