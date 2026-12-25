# TADHS09 review

Verify: not run, `pnpm test` of the step's "Done when" files, `pnpm check:licences`, `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`, `pnpm test packages/server/`

The builder's `.tmp/verify-TADHS09.log` ends with `exit 0`; `packages/egress`, `packages/db` and `packages/config` are unchanged.

## Found and fixed

1. **Medium, correctness: a dead Microsoft credential counted as a failure that will pass.**
   `docs/research/advertising-sign-in.md` ("Dead tokens", and "Differs from the spec" 2, which names TADHS09) says that
   `interaction_required` and `consent_required` on a Microsoft refresh need a new sign-in. The brief points to that document
   for the definite refusals. The step kept the state for both, so staff would have seen `ready` or `received` while no token
   ever came, and Microsoft would have been asked again every 15 minutes. The builder's report had marked this for review.
   - `packages/server/src/advertising/transport/managers.ts`: for `microsoft` both codes now set `failed`, `sign_in_again`.
     `invalid_client` and `unauthorized_client` still keep the credential.
   - `packages/server/test/advertising/transport/managers.test.ts`: two cases for Microsoft; two for the other side
     (`unauthorized_client`, and `interaction_required` from Google, keep inbox and state).
   - `docs/DECISIONS.md`: one new line at the end, which replaces that part of the second TADHS09 line.

## Seen, not changed

- Low: a check that staff ask for between the read under the lease and the store of a mere re-seal is lost
  (`ads_manager_store` always clears `check_requested_at`). Migration 4101 is frozen; staff can ask again.
- Low: after a temporary failure a newly set credential also waits up to 15 minutes for the job, because the wait is per
  platform, as the brief says. `managerAccess` tries after one minute.

## Read and found right

Inbox opening (algorithms fixed, header checked against the row, errors without text), box owner, lease and second read under
it, margin before the call, store after a lost lease, rotation in the same write, release after a temporary failure, no repeat
after a refusal, weekly renewal, re-seal, missing keys, budget and memory of the job, log lines, place in `cron.ts`, `jose` as a
dependency, `.env.example` (has the key). The tests use the real table, the real gate and separate connection pools.
Nothing was copied, so `THIRD_PARTY.md` needs no row. No frozen contract file changed. The golden JSON is unchanged.

## Commands, all after the fix

- "Done when" tests: 8 files, 291 tests passed.
- `pnpm check:licences`: `licences ok: 808 packages`. `typecheck`, `lint`, `check`: exit 0 each.
- `pnpm test packages/server/`, first run: exit 1, 1 failed, 8165 passed, 30 skipped. The failure was
  `packages/server/test/auth/signin-social.test.ts`, "every token column of auth.account stays null across three sign-ins, and
  the account is never rewritten" (`created_at = updated_at` was false). It is sign-in code this step does not touch, and the
  file passed when run alone (16 tests). I did not find the cause; the test may be unstable.
- `pnpm test packages/server/`, second run, nothing changed in between: exit 0, 8166 passed, 30 skipped.
