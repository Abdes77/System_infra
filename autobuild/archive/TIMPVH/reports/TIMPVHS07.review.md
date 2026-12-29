# Review of TIMPVHS07

Four problems found, all low in weight, all repaired with a test. None is open.

## Found and changed

| # | Weight | Place | Problem | Change | Test |
|---|---|---|---|---|---|
| 1 | low | `packages/server/src/connectors/registry.ts`, `cleanable` | The repair of F1 (S04c) was not complete, and its comment claimed it was. A value without `%` and `&` can still hold its own beginning in encoded form: `A` and `u0041` 39 times. With backslashes that only the answer has (`\u0041`), 5 MB held the one thread for 17 to 51 s (measured on 1 MB, times five). No real vendor key has that shape. | A value that holds `u00` and two hex digits of a printable sign is refused, as `%` and `&` are. A search over 3,012 made-up values that pass the rule, with nine ways of writing them, found 0.8 s for 5 MB at worst. The comment says why. | V02 "a value in a form that cannot be cleaned" |
| 2 | low | `packages/server/src/connectors/call.ts`, `cutsPlaceholder` | The new refusal of a typed `..` was passed by `.. ` or `..\u0001`: the URL parser drops spaces and control characters at the end of a URL, and `..` is a dot segment again. | They are passed over too. | V05 "a .. in a path that holds a placeholder" |
| 3 | low | the same | A `..` straight after the placeholder was let through. With a value that ends in `/` it takes away the value's last part. | Refused too. | the same V05 test |
| 4 | low | `packages/server/src/connectors/oauth/refresh.ts` | The job no longer counts a row that answers `secrets_unavailable`, but only rows whose host does not fit were refused before the lease. A row whose box does not open still cost a lease, two audit rows and two events, and with client credentials a token request at the vendor, now without the bound of 20 a run. | The box is opened at the first read: `secrets_unavailable` with no lease, no write and no request. The answer is the same as before. | O06 "a box that does not open claims no lease" (new) |

`docs/DECISIONS.md` has one new line, `TIMPVHS07 (review)`, after the step's own.

## Mutants repeated

Each was put in alone, over `account.test.ts`, `account-oauth.test.ts` and `isolation/account-hosts.test.ts`, and taken out again; the diff of `packages` afterwards was the same as before.

- Of the sixteen: M4 (the finish without the hosts): O04, five tests. M5 (the box opened before the host check): O05 "in that order, before the box". M12 (one pass for all values): V01 "a redirect that names it". M14 (the platform's client at a typed host): O11.
- The step's repairs left out: L1: O06 "while the vendor refuses". L2: O04 "led to another connection". The place of the 20 in the job: O06 "twenty broken rows". F2: V01 "the size in the record". F3 for a lone `%`: V05.
- The four changes above left out: each fails the test named in the table.

## Read and found right

- Every repair: the known forms of `hosts`, the crossed hosts of two choices, the lock order of `markRefreshFailed` (the same as `storeTokens`), the finish with an old, an unnamed and a foreign second box, the end of the job's loop, both passes of the cleaning.
- The two changed assertions of the track's own tests (O02, H17) are not weaker. The nine descriptions of `account-cases.ts` match their tests; no id is gone.
- `docs/HUMAN_TODO.md`: T1 to T4 say what `autobuild/reviews/TIMPVH-vendor-terms.md` says, each with addresses, date and "Our reading, not legal advice."; no old line changed.
- No frozen contract file changed, nothing was copied from elsewhere, no path of the "not allowed" list was touched.

## Checks after the changes

- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each. `pnpm exec tsc --noEmit -p .tmp/timpvh-ts.json`: exit 0.
- `pnpm exec vitest run` over `packages/server/test/connectors`, the isolation tests `account-hosts`, `oauth` and `connectors`, `read-error.test.ts` and the staff list's `account-hosts.test.ts`: 30 files, 974 tests passed, 0 failed, 0 skipped.
- No full `pnpm verify`, as the brief says for the reviewer. The builder's full run is from before these changes; the full run of the acceptance step has to cover them.
