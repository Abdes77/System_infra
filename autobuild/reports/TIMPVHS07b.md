STATUS: DONE

F2 and F3 are repaired. F1 is accepted and stays open, as the ruling orders; the part of it that no test of `main` holds is built. Every test named here failed before its repair.

Verify: exit 0
3,269 s; 2,661 test files (34 skipped); 114,383 tests: 114,320 passed, 0 failed, 63 skipped

One full run, last and alone; its JSON is `.tmp/timpvh-verify-TIMPVHS07b.json`. No file under `packages` changed after it began.

## Findings

Finding F1: accepted · oauth-golden.test.ts · 37 tests of that file of `main` finish a state without the second box and expect today's outcomes, and no code can tell such a state from a stripped one. Left open: a connection removed and made again under its id with another fixed-host connector while a sign-in of the old code is open (ten minutes after a deploy), or a writer of `platform.oauth_states`; one tenant, as before the change, never for account hosts
Finding F2: repaired · V03 "refused definitions" (`account.test.ts`) · before: `expected [Function] to throw an error`
Finding F3: repaired · V02 "a value in a form that cannot be cleaned is no value, but a token answer is cleaned of it" (`account.test.ts`); repair of S07, commit 937589f6f4 · before (S07's rule taken out): `abcdefgh%: expected { ok: true, status: 200, …(2) } to match object { ok: false, …(2) }`

### F1

- Proved again here: with the second box taken out and the connection made again with another connector, the first vendor's code went to the second vendor. The test failed with `expected [ { …(6) } ] to deeply equal []`. It was temporary and is not in the tree, since the fault stays open. O04 case `none` holds the accepted behaviour. The count of 37 is the first try's; I did not build the full repair again.
- Built: a second box that names no connection is `oauth_state_invalid` for every connector (`targetFits` in `oauth/callback.ts`). Before, both O04 tests failed on fixed hosts: `timpvhs03_4: the connector alone: expected 'ok' to be 'oauth_state_invalid'`, and in "a box that names no connection ..." `expected 'ok' to be 'oauth_state_invalid'`. The second test now also asserts that no token call is made and nothing is stored.
- How it is ended later is in the `- TIMPVHS07b:` line on F1.

### F2

Beside `platformSecrets` every entry of `hosts.fixed` must pass `isExactHost`, now exported by `account.ts`. V03 tries a wildcard, `*`, a name without a dot and capitals, each alone, first and last in the list. It also accepts two full names, and a wildcard without `platformSecrets`. From the first try's patch; I changed the check to look at every entry (`filter`) instead of the first one found, because an `undefined` entry would have passed as "none found".

### F3

S07 refuses `%` and `&` anywhere in a value. V02 had them inside a value only; `abcdefgh%` and `abcdefgh&` are added, and both are `oauth_not_configured`. With S07's rule taken out for `%` alone the first is let through, for `&` alone the second. No product code changed for F3.

## Done when

- **Every finding has its line, each repaired one a test that failed before, and the check takes `accepted`.** Lines and failures above. The step's report check in `autobuild/plan.json` takes `accepted` only where the review's heading says `should`; it was changed by the orchestrator with the ruling, not by this step. A `- TIMPVHS07b:` line names it. The check was run on this text before it was put in place: exit 0.
- **All 67 cases and the added ones pass, none skipped, tests of `main` unchanged.** The step's first check (51 files, all 67 ids): exit 0, 2,446 tests passed. In the full run the track's seven files have 224 tests, all passed. The check for changed tests and tools of `main`: exit 0. No id was added; the descriptions of O04 and V03 name the new refusals.
- **Only files of this track.** Both path checks: exit 0. Changed: `account.ts`, `registry.ts`, `oauth/callback.ts`, `account.test.ts`, `account-oauth.test.ts`, `account-cases.ts`, `docs/DECISIONS.md`, this report. `autobuild/state.json` was modified before the step began and is not mine.
- **A `- TIMPVHS07b:` line per repair.** Five at the end of the TIMPVH section: F2 (there from the first try), F1 accepted, the part of F1 built, F3, the check.
- **The three phases.** `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each, run again after the full verify. The type check of the seven test files: exit 0.
- **One full verify.** Above.

Deviations:
- The first check ran before a last edit of the F2 condition (a type error, same behaviour) and of a comment. `account.test.ts` and `account-oauth.test.ts` were run again after it (147 passed), and the full verify came after it.

Skipped: none (no live check in this step).

Seen:
- `autobuild/reports/TIMPVHS07.md` gives 271 tests for the seven files; its own JSON has 223. The one more in this run came with the review of S07 (O06 in `account-oauth.test.ts`); this step adds cases to existing tests, no new test.

Rule 14: no search made; this is the platform's own registry and sign-in.
