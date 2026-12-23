STATUS: DONE

# Repair of the four findings of `T21CREPAIR1.review.md`

The new tests were written first and run against the code of commit 8064f3f49. "Failed before" below is what that
run showed; the tests that passed there are named as such.

## F1: the extra wipe runs only when the server itself refused the user

- `refusesUser(error)` in `packages/runtime/src/device/boot.ts`, beside `keepsProfile`, exported from `@erp/runtime`:
  `defined === true` and a code of the set `USER_REFUSALS` (`FORBIDDEN`, `NOT_FOUND`, `SIGNIN_REQUIRED`). Another code
  is one entry in that set. Used by `boot.ts`, `apps/client/src/device.ts` (the re-check) and
  `apps/client/src/offline.ts` (the question asked again after a start without a connection).
- `keepsProfile` and T13A's wipe of its own copy on these answers are unchanged.
- Failed before: `wipe.test.ts`, "the copy goes, the working sets and the wrap stay" (`REFRESH_REQUIRED`, `VALIDATION`,
  a 403, 404 and 408 page without `defined`); `offline-start.test.ts`, "keeps the working sets, the wrap and the binding
  on ..." (`REFRESH_REQUIRED`, a 403 page).
- New `apps/client/test/refuses-user.test.ts` (failed before only because the function did not exist): the real oRPC
  client decodes our server's answers (it keeps `defined`) and HTML and JSON error pages (it does not set it). This
  settles the library behaviour the review had only read.

## F2: the working sets and the wrap go before the profile row

- `boot.ts`: `wipeOnRefusal(row.profile)`, then `store.wipe()`. `device.ts` (`releaseBoot`, `stopCopy`):
  `wipeOnRefusal()`, then `boot.wipe()` and `wipeAllDeviceCopies()`. If the first one fails in the open page too, the
  profile row is left, so the next start asks again.
- Failed before: `wipe.test.ts`, "interrupted after its first transaction, the wipe is found again at the next start";
  `offline-start.test.ts`, "a wipe ... is found again at the next start" (interrupted; failed for the working sets).

## F3: an open page ends the binding before the wipe

- `releaseBoot` emits the new app event `user-refused`; `offline.ts` answers with `leave()`; its end is waited for (at
  most 2 seconds, as elsewhere) before `wipeOnRefusal()`. After a start without a connection `openAgain` does the same
  before `bootDevice` wipes, and only while that start is still the page's own. Queue and grant stay.
- Failed before: `offline-start.test.ts`, "a download that was still sealing its rows writes none after the wipe",
  "a binding that was still starting wraps no key after the wipe", "on a refusal ends the binding first, then lets the
  working sets and the wrap go" (start without a connection).

## F4: the two documents

- `docs/THREAT_MODEL.md`, row "Offline: a shared browser": which answers count, start = the asked profile, open page =
  every profile, the order, when an open page hears the refusal, each tab for itself, and what other answers remove.
- `docs/DECISIONS.md`: the T21CSECURITY line of commit 8064f3f49 corrected. No other line was touched in either file.

## The missing tests

- `wipeOnRefusal()` with two profiles: both keep queue and grant (`wipe.test.ts`; passed before, it guards).
- The refusal after a start without a connection: see F3.
- "Is no refusal": `RATE_LIMITED`, `TENANT_BUSY`, a 429 page and a time-out added; `TENANT_LOCKED` now has status 402
  (`wipe.test.ts`; passed before, they guard). `SIGNIN_REQUIRED` added to the refusals at the start (passed before).
- The tests' `apiError` in these two files now carries `defined: true`, as the server's refusals do. No assertion was
  loosened or removed.

## Commands (final tree)

| Command | Exit code |
| --- | --- |
| `pnpm test packages/runtime apps/client` | 0 (96 files, 1574 tests) |
| `node tools/verify.mjs --only typecheck` | 0 |
| `node tools/verify.mjs --only lint` | 0 |
| `node tools/verify.mjs --only check` | 0 |
| `pnpm bundle:report` | 0; shell 329.40 kB gzip (329.29 before; at most 329.71) |

Deviations: a refusal heard by an open page after a start without a connection takes the working sets and wraps of
every profile, like the re-check; `bootDevice` first takes those of the profile it asked about. The documents say so.

Skipped: the full `pnpm verify` and the browser suites, left to the session that started this repair.

Residual: another open tab ends its own offline use only when it hears the refusal itself (shown again, or within about
15 minutes); until then it may write. It is in the threat model's row.

Searched for existing code: nothing; the change is specific to this product. Nothing was copied, no dependency added.
