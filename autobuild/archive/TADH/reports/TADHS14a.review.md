# TADHS14a: review

Two problems found and fixed, each with a test that failed before the fix.

1. **Medium (security): the token of a Page could still be asked for.** Meta's Page reference names a second field,
   `page_token`, beside `access_token`. `sendWire` let `fields=page_token` through, and the answer is cleaned of the values
   of the call only. The pattern in `transport/index.ts` now refuses both. New case in `send-wire.test.ts`.
2. **Low (contract, line 9): a refresh token used before the call was not cleaned from the answer.** When the token was
   refreshed ahead of the first try and the vendor gave a new refresh token, only the new one was searched for, not the one
   the access token was made with. `refresh` in `connected.ts` now keeps both, also for the check of the body. New case.

## The claim from memory

"Meta adds a Page's token unasked to a list of Pages", checked on developers.facebook.com:

- **Confirmed for `/<user>/accounts`**: "Access Tokens" and "Manage Pages" show the request without `fields`, and each Page in
  the answer with its `access_token`.
- **Not settled for `owned_pages` and `promote_pages`**: their pages say only "a list of Page nodes". The Page reference does
  not mark `access_token` as a default field. Whether the token comes when other `fields` are named is not said either.
- The stricter form stays: any list of Pages is refused. The comment in `index.ts` now says what is documented and what is
  not, and one line was added to `docs/DECISIONS.md`.

## Left as it is, for later steps

- **TADHS14b (do this before `sendDiscovery` is exported):** `isPlainMetaRead` in `transport/accounts.ts` looks for
  `access_token` only, so discovery would let `fields=page_token` through, and Page lists other than `/accounts` without
  `fields`. No code reaches it yet, and the file is TADHS12's.
- **A connection whose token has an end but no refresh token:** after a `401`, `refreshConnection` marks it as failed, tells
  the administrators, and the answer is `sign_in_again`, even when LinkedIn only meant a missing right. That is the contract
  as written (only a token without an end is exempt), so it was not changed. TADS or the owner of the contract should decide.
- **A closed workspace:** line 2 names features only, and `closedFor` does not look at the tenant's status. The callers in
  TADS must stop for a closed workspace, or the contract needs a line.

## Checked without a finding

The order of lines 1 to 9; the mapping of every refusal and gate code; `tls` against `lost` in the gate's code; the forced
refresh and its races; pacing on the repeat; both body checks; alarm and log line; the tests against the attack cases of the
brief. The builder's deviations are reasonable, the `TypeError` with an alarm included.

No frozen contract file changed. The golden JSON is unchanged. `packages/egress`, `packages/db` and `packages/config` are
untouched, and `.tmp/verify-TADHS14a.log` ended with `exit 0` before the review.

## Commands

- `pnpm test packages/server/test/advertising/transport packages/server/test/adapters packages/server/test/connectors/oauth-golden.test.ts`:
  26 files, 813 tests passed.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- `pnpm test packages/server`: exit 0; 639 files passed, 22 skipped; 10,372 tests passed, 37 skipped.

Verify: not run, `pnpm test` with the three paths above, `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`, `pnpm test packages/server`
