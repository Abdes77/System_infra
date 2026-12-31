STATUS: DONE

# TADHS10: the manager sign-in tool

## Attempt 2

This step changed nothing under `packages`, in attempt 1 or now: `git status` at the end of attempt 1 listed no file there, and lists none
now. The folder differs from the older snapshot by commits made before this step's work began: from 1653cb948 to 72e082f0d it is 369
files (the merge of main and its review). The guard's checkout therefore took nothing of this step away except this report. Tool, test
and the nine decision lines are complete. No file under `packages`, `tools` or `docs` is newer than the start of the green run, so
the full `pnpm verify` was not repeated; the "Done when" commands were run again and are quoted below.

## What was built

- `tools/ads/manager-sign-in.mjs`: `main(argv, deps)` and the entry. Order of a run: arguments, variables, staff sign-in, `staff.me`
  (right `advertising.money`), the platform (loopback or paste), the exchange, `setCredential`, "stored", sign-out in a `finally`.
- `tools/test/ads-manager-sign-in.test.ts`: 60 tests, against the fake vendor of each platform and `staffApp` with real staff users.
- `docs/DECISIONS.md`: nine lines at the end.

Every run through the test file's `run` helper has its output searched for all forms (`needles.ts`) of the code, the tokens, the client
secret and the staff cookies. One run is a process of its own with node's own `fetch`: the process list is read at each prompt and each
request, and its home and temporary folder are searched; the tool left no file. In that run the prompt is replaced by messages from the
test, and the two hosts are local servers.

Nine deliberate faults, one at a time (state check, second callback, redirect, sign-out, token with an end, listening on all addresses,
permission check, tsx cache, size limit): eight failed the tests at once. The guard against a second callback did not, so a test with
two simultaneous callbacks was added, and it now fails without the guard. The file was restored after each.

By hand, on a real pseudo-terminal (not in the test suite): a hidden answer of 9,000 characters is not echoed and arrives whole;
Ctrl-C and SIGTERM at the first question end the tool with 1. A stop signal after the sign-in is tested through `deps.signal`, not with a
real signal.

## Done when

1. `pnpm test tools/test/ads-manager-sign-in.test.ts packages/server/test/connectors/oauth-golden.test.ts` (attempt 2):
   `Test Files  2 passed (2)`, `Tests  219 passed (219)`.
2. `node tools/ads/manager-sign-in.mjs google --external-id 1234567890 --admin https://admin.example.test --dry-run` (attempt 2): exit 0;
   prints six steps, `redirect address: http://127.0.0.1:28741/callback`, both scopes and the names of the variables.
3. `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` (attempt 2): exit 0 each. Typecheck does not cover these two
   files: no tsconfig includes `tools/ads` or `tools/test`.
4. Full `pnpm verify` into `.tmp/verify-TADHS10.log`, one run in attempt 1 on these same files:
   `Tests  56305 passed | 48 skipped (56353)`, `verify: ok in 1233.1 s`, last line `exit 0`. No test of this step is skipped.

Verify: exit 0

## Deviations

None from the contract. Choices where it left room, each with its line in `docs/DECISIONS.md`; a reviewer may want to look at:

- Meta, TikTok and LinkedIn always paste, also without `--paste`. Their redirect address is the callback already registered on the app
  host, so the tool needs `APP_DOMAIN` on the staff machine, and the unused code passes our own server's address once.
- One request more than the contract names: `staff.me`, so that nobody signs in at a platform without the right to store the result.
- A Meta or TikTok token that comes with an end is refused (`token_has_end`). Whether Meta leaves `expires_in` out is still 41-TADH-3.
- A failed sign-out after "stored" ends with 1, although the credential is stored.
- The port is fixed at 28741. For TADHS18, to register: `http://127.0.0.1:28741/callback` at Google, `http://localhost/callback` at
  Microsoft; and the variables of `.env.example` marked "client" are also needed on the staff machine.

Rule 14: arguments are read by `parseArgs` of node and TypeScript is loaded with the installed `tsx`; the OAuth requests, answers, PKCE
and state are the server's own code. The rest is small glue; no registry search was made, nothing was copied or added.

## Skipped

No live run against a platform (out of scope). The open facts are in `docs/HUMAN_TODO.md`: 41-TADH-1, 41-TADH-2, 41-TADH-3, 41-TADH-4 and
41-TADH-5. No new line was added there.
