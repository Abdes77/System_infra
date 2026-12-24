# TADHS10 review

Verify: not run, `pnpm test tools/test packages/server/test/connectors/oauth-golden.test.ts`, the dry run of "Done when", `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`

The builder's `.tmp/verify-TADHS10.log` ends with `exit 0`, from before the fixes below. Nothing under `packages/` is changed, by the
step or by this review.

## Found and fixed

1. **Medium, security: closing the terminal window left the staff session open.** At a question, a terminal that hangs up makes node
   report `EIO` as an `error` of the stream. Nobody listened, so the process ended before the sign-out and the session lived on for up to
   12 hours. The brief asks for a sign-out after an error too, and the TADHS10 decision line says stop signals end through it. Seen on a
   real pseudo-terminal: `uncaught setRawMode EIO`, no request to `/api/auth/sign-out`.
   - `tools/ads/manager-sign-in.mjs`: `stopSignal` also takes an `error` of a standard stream as a stop; `terminalPrompt` listens before
     it switches the terminal, so a prompt opened on a dead terminal ends instead of waiting for ever.
   - Test: "a terminal that is gone ends the run through the sign-out", two cases with a fake terminal.
   - By hand, on a real pseudo-terminal, with a faked admin site: Ctrl-C, SIGHUP and a closed terminal, each at the paste question and
     during the loopback wait. All six sign out.
2. **Medium, correctness: a Google sign-in with half of the rights was stored.** Google lets a person tick one scope of two, and the
   answer then names only that one (`docs/research/advertising-sign-in.md`, "Differs from the spec" 7, which the brief lists). The tool
   ignored it: `setCredential` would have dropped the working credential for one that may reach no ad account, and `check` reads no scope.
   - `tools/ads/manager-sign-in.mjs`: for Google a missing scope ends the run with `scope_missing`; nothing is stored. The other
     platforms are not compared, because their answers say nothing sure about scopes.
   - Test: "google: a sign-in that grants one scope of two is not stored", each scope alone, and both with a third one.

Each fix was taken out once (three changes in all); a new test failed each time. `docs/DECISIONS.md` has three new lines at the end: the
two fixes and the first point below.

## Seen, not changed

- Low, for TADHS18: on test hosting, `APP_DOMAIN` alone gives Meta, TikTok and LinkedIn a wrong redirect address
  (`https://app.<APP_DOMAIN>/...`). The staff machine also needs `DEPLOY_MODE`, `APP_ENV`, `TENANT_DOMAIN` and `ADMIN_HOST`. Both
  addresses were compared with `--dry-run`; the tool does not warn.
- Low: at Meta's prompt a bare code, pasted without its address, has the shape of a token and would be stored. The tool cannot tell them
  apart.
- Low: the 403 at the hand-over is a made-up answer in the test. The missing right itself is tested with a real staff user, at `staff.me`.

## Read and found right

Arguments are refused without being repeated; two hosts only, `redirect: 'error'`, https, time and size limits; state compared in
constant time; one callback; 127.0.0.1 only; redirect address the same in both requests; PKCE and TikTok's `auth_code` through
`dialects.ts`; refresh token or token without an end per platform; errors as codes; no file written; `--dry-run` calls nothing. The tests
use the real staff sign-in and the real table, and search output, process list and files for all forms of the values. Nothing was copied,
so `THIRD_PARTY.md` needs no row. No frozen contract file changed. The golden JSON is unchanged.

## Commands, all after the fixes

- `pnpm test tools/test packages/server/test/connectors/oauth-golden.test.ts`: 10 files, 334 tests passed. It includes both files of
  "Done when", which passed on their own as well (221 tests).
- `node tools/ads/manager-sign-in.mjs google --external-id 1234567890 --admin https://admin.example.test --dry-run`: exit 0.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each. Typecheck does not cover the tool or its test.
