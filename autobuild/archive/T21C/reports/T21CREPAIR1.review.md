VERDICT: open findings

# Independent review of the repair `wipeOnRefusal` (T21CSECURITY F1), commit 8064f3f49

Reviewed: `git show HEAD -- packages apps docs` against `docs/design/part-21.md` 2.16 and 2.17 and
`docs/contracts/permissions.md` 5.5. I did not see the work. Read only: no file changed but this one, no test,
build or database command run (a full `pnpm verify` was running in the tree). Everything below is from reading the
code; where a statement rests on a library's behaviour it says so.

Summary: the repair closes the defect it was made for. On the two answers it names (`FORBIDDEN` for a removed
member, `NOT_FOUND` for a closed tenant) the working sets and the `wrap` go, the queue and the grant stay, and
neither a network error, a time-out, a 429, a 5xx nor `TENANT_LOCKED` reaches it. No finding exposes data to
anybody or loses unsent work. Four findings stay open: one about answers that are no refusal of the user
(availability), two narrow windows in which the old state can come back, and the wording of the two documents.

## What I checked

1. **The answers that call it.** `boot.ts` calls it only under `!keepsProfile(error)`; `device.ts` only for
   `'error' in outcome` after `keepsProfile` answered false. Kept, and so not wiped: the start's and the re-check's
   own time-out (`TIMED_OUT`), a network error and an abort (no string `code`; a `DOMException`'s `code` is a
   number), every status of 500 and above, 429 (`RATE_LIMITED`, `TENANT_BUSY`), `TENANT_LOCKED` (402). Mode
   `memory` passes `refused = false`. `device.open` is `effect: 'read'`, so `TENANT_READ_ONLY` never refuses it.
   The tenant's status is only `active` or `closed` (`tenants_status_check`), so no paused state answers
   `NOT_FOUND`. A foreign `storeId` is answered `fresh`, not refused (`procedures/device.ts`). See F1 for what
   else is not kept.
2. **Other profiles, unsent work.** `wipeOnRefusal(profile)` deletes `[profile, …]` in `rows` and `worksets`
   only (`rangeOf` compares the first element whole, so no prefix of a name matches) and nulls that grant's
   `wrap`. Without a profile it clears both stores and every `wrap`. The `queue` store is in the transaction's
   scope and is not written; no grant row is deleted. The call for every profile (the re-check) takes nothing that
   must stay: the browser has one session per address, so a refusal is the refusal of whoever is signed in, and the
   working sets and `wrap` of any other profile already had to go when another profile was confirmed (2.16,
   "another user signs in"); their queues and grants stay. Unsent work goes only when IndexedDB fails the
   transaction and the whole database is deleted, which every wipe of this file does by design.
3. **Writes already running.** A `wrapDeviceKey` begun before the wipe writes nothing after it (`ended` rises
   at the call, `update` reads it inside its transaction). For the rest see F3.
4. **Failure of the wipe.** `boot.ts`: a rejection ends in `startFromCopy(...).catch(() => null)`, the start is
   today's, and the work goes on past the deadline. `device.ts`: swallowed. See F2 for what a failure or an
   interruption leaves.
5. **The two new tests** (read, not run). `wipe.test.ts`, "device.open refused by the server": without the
   repair `held()` is `{ copy: 0, sets: 2, wrap: true, queue: 2, grant: 1 }`, not `WAITING`, and
   `unwrapDeviceKey` is not null: both cases fail. `offline-start.test.ts`, "a user the server refuses while the
   app is open": it first proves two stored rows and a `wrap`, then without the repair `sets()` stays 2 and
   `grant.wrap` is not null: it fails. The binding cannot empty the sets by another path there (`offline.check`
   and `offline.policy` are refused). The three "is no refusal" cases pass with and without the repair; they
   guard against a wipe that is too wide, which is what they are for. Both tests are honest.
6. **Frozen contracts, copies.** No file under `packages/*/test/contract/**` or `docs/contracts/**` changed.
   Nothing copied from elsewhere. The `DECISIONS.md` line is the file's last line; the `THREAT_MODEL.md` change
   is inside T21C's own row.

## Findings

**F1, medium for availability (no exposure, no lost work): it also runs on answers that do not refuse the
user.** `keepsProfile` is false for every answer with a string `code` below 500 other than 429 and
`TENANT_LOCKED`. The repair's reason ("`offline.check` and `me.get` are then refused as well, so no answer about
the grant ever comes") holds for `FORBIDDEN` (no member), `NOT_FOUND` (closed tenant, feature gone) and
`SIGNIN_REQUIRED`; it does not hold for:
- `REFRESH_REQUIRED` (409, `middleware/build-check.ts`). Sequence: an enrolled device has its page open, or
  starts from a cached shell; the owner raises `MIN_CLIENT_BUILD` (RUNBOOK, release step 4); the next re-check
  (page shown, or within 15 minutes) or the start gets 409; `stopCopy(true)` clears the working sets and the
  `wrap` of every profile of the address. The grant is still `active`. With two tabs, the tab of the old build
  empties the working sets of the tab that already runs the new build. They come back only by download at the
  next start with a connection (up to 50 MB), not at all on a data saver or 2G until "Update now", and in a page
  that stays open not before the daily download.
- An error page of something between the browser and the server. The oRPC client names a 4xx answer whose body
  is no oRPC error by its status (`getMalformedResponseErrorCode`: 403 `FORBIDDEN`, 404 `NOT_FOUND`, 408
  `TIMEOUT`; read in `@orpc/client` 1.17.3, not run). Sequence: a filter, a firewall or a content network answers
  one `device.open` with 403 or 404; the working sets and the `wrap` go although the server said nothing.
- `VALIDATION` `index_too_large` at a start: the user is still a member.
T13A wiped its own copy on these answers before; that copy is a cache that fills by itself. No device can enrol
yet (`enrollDevice` has no caller under `apps/`), so nobody meets this today.
Smallest repair: call `wipeOnRefusal` only when the server itself refused the user or the tenant. In `boot.ts`
beside `keepsProfile`: `refusesUser(error)` = `error.defined === true` and `code` is `FORBIDDEN`, `NOT_FOUND` or
`SIGNIN_REQUIRED` (the server's own refusals carry `defined: true`, `middleware/errors.ts`; the client keeps the
flag). Use it for the extra wipe in `boot.ts` and for `stopCopy(...)` in `device.ts`; T13A's wipe of its copy
stays as it is. The tests' `apiError` then needs `defined: true`, and cases for 409 `REFRESH_REQUIRED` and a 403
without `defined` belong in the "is no refusal" list.

**F2, low: an interrupted or failed wipe leaves the state the repair was made against.** `boot.ts` runs
`store.wipe()` and then `wipeOnRefusal(row.profile)` as two transactions; `stopCopy` runs `boot.wipe()`,
`wipeAllDeviceCopies()` and then `wipeOnRefusal()` as three. T13A's profile row is what makes the next start ask
`device.open` again, and it is deleted first. Sequence: the refusal arrives, the profile row is deleted, the page
is closed (or the tab is discarded) before the last transaction commits; the working sets, the `wrap` and the
offline key stay, the next start finds no profile, asks nothing, `me.get` is refused, and nothing ever takes them
away. The same when `store.wipe()` rejects (the offline wipe is then skipped), and in `stopCopy` when the
transaction and the last resort both fail (swallowed, never tried again, and the running binding still answers
reads from the sets while the window is open; `applyGrant` in the binding retries and shuts the source first).
The window is some milliseconds.
Smallest repair: `wipeOnRefusal` first. In `boot.ts`: `await wipeOnRefusal(row.profile); await store.wipe();`
(a failure or an interruption then leaves the profile row, and the next start asks and wipes again). In
`stopCopy`: the `wipeOnRefusal()` call before `releaseBoot(false)`.

**F3, low: in a page that stays open the binding is not ended, so a write it had under way can land after the
wipe.** `stopCopy(true)` neither stops the binding of `offline.ts` nor raises its `left`, and `wipeOnRefusal`
does not raise the `wipes` counter of `createWorkingSets`.
- Rows. Sequence: a download or a re-check got its last answers (`records.list` or `offline.check`, then
  `me.get` in `guard.confirm()` / `ownSession`) while the user was still a member; the member is removed; a
  re-check of the mode is refused and wipes; `writeSet`, which was still sealing (up to 5,000 rows), commits
  afterwards because `wipes === since`. The sealed rows and their manifest are back. With the `wrap` gone nothing
  opens them once the page is closed, but nothing removes them either before a sign-out or another user's
  sign-in.
- `wrap`. Sequence: a re-check answers well and `followOffline` queues `begin(me, key)` on `turn` behind a
  `begin` that is still binding; a second re-check is refused and wipes; the queued `begin` passes
  `since === left`, calls `wrapDeviceKey` after the wipe (its `since` is read after `ended` rose) and writes the
  `wrap` again.
Both need the removal of the member to fall inside a window of well under a second, and the copy and the sets
they would open are gone, so the result is sealed rest, not something shown. A side effect of the same gap: the
grant is still there, so the refused user's further edits in that page are taken into the queue instead of being
refused.
Smallest repair: on a refusal end the binding as the other ends of a session do, before the wipe: `stopCopy(true)`
emits an app event that `offline.ts` answers with `leave()` (which raises `left` and calls `binding.stop()`,
whose `fresh.stop()` cancels the sets' writes and waits for them), waits for `offlineView().ending?.ended`
(bounded as elsewhere) and then calls `wipeOnRefusal()`. If it is left as it is, the residual belongs in the
threat model's row.

**F4, low: the two documents do not say exactly what the code does.**
- `docs/THREAT_MODEL.md`, "shared browser": "removes the copies, the working sets and every `wrap`" is true of
  the re-check while the app is open; the refused start takes the working sets and the `wrap` of the profile it
  asked about only (`wipe.test.ts` asserts that another profile keeps both). It also names only "no member any
  more or the tenant is closed", while the code acts on every answer `keepsProfile` does not keep (F1). It does
  not say that an open page hears the refusal only through `device.open` (the start, the page shown again, every
  15 minutes).
- `docs/DECISIONS.md`: "takes the working sets and the `wrap` of that profile ... called by the start and by the
  re-check" is true of the start; the re-check takes those of every profile of the address. "(`keepsProfile`
  false: the user is no member any more, the tenant is closed)" reads as an equivalence, which it is not (F1).
Smallest repair: after F1, one sentence each: the start takes the asked profile's, the re-check every profile's;
`DECISIONS.md` gets a new line at its end, the old one stays.

## Tests that are missing (no defect by themselves)

- `wipeOnRefusal()` without a profile is proven with one profile on the device only; no test shows that another
  profile's queue and grant survive it.
- The refusal after a start without a connection (`openAgain` in `offline.ts`, which reaches the call in
  `boot.ts`) has no test.
- The "is no refusal" list has no 429 and no time-out; `TENANT_LOCKED` is given status 403 there, the server
  sends 402 (the code decides, so the case still proves its point).

## Not checked

- Nothing was run: neither the two tests with the repair taken out, nor `pnpm verify`, nor a real browser.
- That `jsonSerializer.deserialize` of oRPC does not throw on a body that is not JSON (F1, second case) is read
  from the library's code, not tried.
- T13A's own rule (`keepsProfile`, `store.wipe`) and the server were read only as far as the repair leans on them.
