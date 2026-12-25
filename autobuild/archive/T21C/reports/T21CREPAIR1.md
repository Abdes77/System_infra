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

## S1

A refusal at `me.get` now takes the path of a refused re-check. Not committed.

- `followRefusals` in `apps/client/src/device.ts`: one subscription on the app's client, made in `startDevice` before
  its first wait and before the router loads, so the first `me.get` of a start is heard. An error of the `me` query with
  `refusesUser(error)` calls `stopCopy(true, true)`: offline use ends in this page, then the working sets and every
  `wrap` go, then the copy. Queue and grant stay.
- The page left open: the shell's own poll of `me` (30 seconds; 5 minutes with the change feed) is heard by the same
  subscription.
- Once: further refusals do nothing until a `me` answers again. A wipe that failed is tried again with the next refusal.
- Two differences from the re-check, on purpose. The page still waits for the next `me` that allows a copy, because
  somebody may sign in on the same page (as today). While a start without a connection is shown, `me.get` is left to
  `device.open`, which is asked at that moment and also takes away what is on screen.
- `docs/DECISIONS.md`: one line at the end. `docs/THREAT_MODEL.md`: the sentence "hears that refusal only through
  `device.open`" was no longer true and is corrected; nothing else changed there.

Tests, all in `apps/client/test/offline-start.test.ts`, run before the change:

- Failed before: no profile row but sets, `wrap` and an unsent change, refused on the first load through the real router
  (`FORBIDDEN`, `NOT_FOUND`, `SIGNIN_REQUIRED`); "is wiped once, and anew only after a me that answered"; "a wipe that
  failed is tried again with the next refusal"; "a page left open without its copy hears it at the shell's next me" (the
  drawn shell, after a `REFRESH_REQUIRED` re-check).
- Passed before, they guard: a network error, `REFRESH_REQUIRED`, a 403 page, a 503 and `TENANT_LOCKED` wipe nothing;
  whoever signs in next in the page gets a copy; a start without a connection leaves the refusal to `device.open`.
- After the first run one test's setup was corrected: `records.create` now answers 503 instead of the mock's undefined.
  No assertion changed. Two existing tests use new shared helpers (`storeSets`, `render`), with the same assertions.

| Command (final tree) | Exit code |
| --- | --- |
| `pnpm test packages/runtime apps/client` | 0 (96 files, 1587 tests) |
| `node tools/verify.mjs --only typecheck` | 0 |
| `node tools/verify.mjs --only lint` | 0 |
| `node tools/verify.mjs --only check` | 0 |
| `pnpm bundle:report` | 0; shell 329.48 kB gzip (at most 329.71) |

Not covered: an address that no longer reaches our server (a custom domain taken away after the tenant closed) answers
without `defined`, so nothing is wiped. It is in the DECISIONS line; the review also proposes it as a residual in the
threat model, which I left alone because the brief limits that file to the untrue sentence.

Skipped: the full `pnpm verify` and the browser suites, as before.
