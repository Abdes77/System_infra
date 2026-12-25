# TADHS08: review

One problem found and fixed. The contract, the handlers, the redaction and the key tool needed no change.

## Found and changed

1. **Low: a local stack did not start with the private key in its environment.** `adminKeysProblem` now also refuses
   `ADS_MANAGER_PRIVATE_KEY`, but `tools/dev/stack.mjs` blanked only `TENANT_SECRETS_KEYS` for the admin API. With the
   private key in the shell or in `.env.<target>`, where the client side needs it (TADHS09), the admin API would refuse
   to start and `pnpm dev:stack` would stop. The staff worker would also have received the key.
   - `tools/dev/lib.mjs`: `NO_CLIENT_KEYS`, both variables empty; `tools/dev/stack.mjs`: given to the admin API and the
     staff worker. The other processes keep what the shell holds.
   - `tools/test/ads-manager-key.test.ts`: one test that these values satisfy `adminKeysProblem` whatever the shell
     holds. It does not start the stack; that was done by hand, once: `ADS_MANAGER_PRIVATE_KEY=x pnpm dev:stack`
     reached `dev:stack ready` after the change, and was stopped. It was not run before the change, so the old failure
     is read from the code.
   - One line in `docs/DECISIONS.md`. These two `tools/dev` files are outside "Owns".

## Checked, no change needed

- Audit: only `refreshToken` is redacted, but `setCredential` and `check` refuse unknown fields and a refused call writes
  no row, so a credential under another field name is not kept. The app's second write of the row uses the same redaction.
- Encryption: header, algorithm, P-256 only, a key with its private part refused, key errors never leave the function.
- Upsert: clears box, lease, times, error and asked check; the audit row is in the same transaction; a store under the
  old lease finds its id gone. `list` and `check` never select `box` or `inbox`.
- Permissions, session, `not_configured`, `NOT_FOUND`; the refusal in both `start()` and `hostedFetch` (the hosted path
  has no test with this variable; it calls the same function).
- The deviations in the builder's report, each with its line in `docs/DECISIONS.md`, are reasonable.
- Limit that remains by design: a value of up to 100 characters `[A-Za-z0-9_-]` typed into `externalId` or `billingId`
  is stored and audited as an id; the contract cannot tell it from one.

## Commands run after the change

- `pnpm test packages/server-admin packages/api-contract-admin tools/test/ads-manager-key.test.ts packages/server/test/connectors/oauth-golden.test.ts`
  (with `tools/db/local-env.test.ts` added): exit 0, 101 files passed, 2 skipped; 1323 tests passed, 7 skipped.
- `pnpm test tools`: exit 0, 111 files, 1389 tests passed.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- `pnpm kpi:k2 --gate`: exit 0, 100% (12974 of 12974); `pnpm check:licences`: ok, 808 packages. Both ran before the new
  test was moved from `packages/server-admin/test` to `tools/test`; no other file changed after them.
- `node tools/ads/manager-key.mjs`: prints both lines, leaves no file.

The builder's `.tmp/verify-TADHS08.log` ends with `exit 0`; `packages/egress`, `packages/db` and `packages/config` were not
changed, so the full run was not repeated.

Verify: not run, pnpm test (the paths above and tools), node tools/verify.mjs --only typecheck, --only lint, --only check, pnpm kpi:k2 --gate, pnpm check:licences, node tools/ads/manager-key.mjs

Frozen contract files changed by the step: none.
