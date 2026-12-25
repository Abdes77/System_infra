VERDICT: pass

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

## Second look

Reviewed: commit 3fda8f8c4, `git show HEAD -- packages apps docs`, with its report `T21CREPAIR1.md`. Read only
again: nothing run, no file changed but this one. The verdict in the first line stands for this section: F1 to F4
are closed, one new finding (S1) is open. It comes from the narrowing I proposed for F1, not from a mistake in
carrying it out.

### The four findings

- **F1, closed.** `refusesUser` (`boot.ts`): `defined === true` and `FORBIDDEN`, `NOT_FOUND` or `SIGNIN_REQUIRED`.
  The start, the re-check (`device.ts`) and the question asked again after a start without a connection
  (`offline.ts`) use it for the extra wipe; `keepsProfile` and T13A's wipe of its copy are untouched. Every refusal
  the request path writes goes through `errorResponse` with `defined: true` (session, host, tenant state, feature,
  `app.notFound`), and the client keeps the flag. `refuses-user.test.ts` proves this with the real `RPCLink` on the
  wire shapes, and that an HTML or JSON page of 403, 404, 408 does not count; that settles what I had only read.
  `wipe.test.ts` and `offline-start.test.ts` show `REFRESH_REQUIRED`, `VALIDATION` and the pages keeping the working
  sets, the `wrap` and the binding; with the code of 8064f3f49 they give `sets: 0`, so they fail there.
- **F2, closed.** `boot.ts`: `wipeOnRefusal(row.profile)`, then `store.wipe()`. `releaseBoot`: `wipeOnRefusal()`,
  then `boot.wipe()`, then `wipeAllDeviceCopies()`; when the first rejects, the other two are skipped and the profile
  row stays. The tests cut the wipe after its first transaction and fail it for the working sets, then start again:
  `device.open` is asked once more and everything goes. With the old order the first assertion (`sets` gone, copy
  still there) cannot hold.
- **F3, closed.** `releaseBoot(…, true)` emits `user-refused` (synchronous), `offline.ts` answers with `leave()`
  (`left` rises, `binding.stop()`), the end is waited for (at most `STOP_LIMIT_MS`), then the wipe. `openAgain` does
  the same before `bootDevice` wipes. The three tests hold a download while it seals, a `begin` behind a binding that
  is still starting, and the binding's `stop` after a start without a connection; each asserts that nothing is
  written after the wipe, and each needs the binding to end.
- **F4, closed.** The row of `docs/THREAT_MODEL.md` and the line of `docs/DECISIONS.md` say what the code does: which
  answers, the asked profile at a start, every profile in an open page, the order, when an open page hears it, each
  tab for itself. See S1 for one sentence that is now missing.

### What the coordinator asked above all

- **No unsent change is lost by ending the binding.** `binding.stop(false)` writes nothing to the queue but what was
  already being written, which it waits for; a send under way is aborted and its item stays, to be verified by its
  command id at the next start, as after `unauthenticated`. A change asked of the writing tab and not yet taken is
  rejected to its caller, not dropped silently. `wipeOnRefusal` does not touch `queue` and deletes no grant
  (`wipe.test.ts`, both forms). From the moment of `leave()` the page has no offline use, so a further edit goes to
  the server and is refused there instead of being queued. A sign-out afterwards still asks about unsent changes
  (`onDevice`).
- **Nobody else's use is stopped.** A page has one binding, and the refusal is of the browser's one session. Other
  tabs are not told (`stop(false)` posts no `over`); each hears its own refusal. `left` and `started = null` end only
  what began before: a later `startOfflineApp` binds again. After a refusal on the way back from a start without a
  connection the page waits for the next `me` (`releaseBoot(true, true)`), and I followed the case "only `device.copy`
  left the tenant" (`NOT_FOUND`, the user still a member): `me.get` answers, `offlineWithoutCopy` binds anew,
  `offline.check` says `not_eligible`, the queue is sent and then wiped, as 2.16 wants.
- **The wipe before the profile row.** Interrupted or failed, it leaves the profile row and the copy; the next start
  asks `device.open`, is refused and wipes again; a start without a connection shows nothing (no `wrap`); a user who
  is a member again starts as usual and gets `wrap` and sets back. No state of the page or the device is stuck.

### New finding

**S1, low to medium, open: after a copy wipe that is no refusal, a later refusal is never heard.** The refusal is
heard only through `device.open`, and `device.open` is asked only for a stored profile row (the start) or a current
boot (the re-check). Since F1's repair, `REFRESH_REQUIRED`, `VALIDATION` and a 4xx page of something in between
delete the profile row and leave the working sets and the `wrap`. Sequence:
1. An enrolled device has its page open, or starts from a cached shell. The owner raises `MIN_CLIENT_BUILD` (or a
   filter answers 403 once). The re-check or the start gets that answer: T13A's copy and the profile row go, the
   working sets, the `wrap` and the grant stay, as intended.
2. Before the device completes a start with a connection as a member (the user closes the app at the reload
   prompt), the member is removed or the tenant is closed.
3. Every later start: `listDeviceProfiles()` is empty, `bootDevice` answers null without asking,
   `followWithoutCopy` waits for a successful `me`, `me.get` answers `FORBIDDEN`. Nothing wipes. The working sets
   (up to 50 MB of what the user could read), the `wrap` and the offline key stay until a sign-out or another
   user's sign-in: the end state T21CSECURITY F1 was raised for.
In the page of step 1 that stays open it is wider: `stopCopy(false)` leaves no current boot, so no re-check asks
again, the binding goes on, and without a connection it answers reads from the working sets until the window ends,
whatever happened to the user meanwhile. At a start nothing is shown (no profile row, no binding); what stays is
sealed and reachable only by a script in that browser profile. No device can enrol yet. Before F1's repair every
copy wipe took the working sets with it, so this window was a fraction of a second, not days.
Smallest repair: let `me.get` carry the refusal too, since every start asks it first and the same stages of the
request path refuse it (`FORBIDDEN`, `NOT_FOUND`, `SIGNIN_REQUIRED`, each with `defined`). In `device.ts`, one
subscription on the app's client made in `startDevice`: an error of `ME_KEY` with `refusesUser(error)` calls
`stopCopy(true)` (which already ends the binding, wipes first and lets a current boot go). A test: a device with
working sets, a `wrap` and no profile row, `me.get` refused with `FORBIDDEN`: the sets and the `wrap` are gone, the
queue and the grant stay; and one where `me.get` fails with `REFRESH_REQUIRED` or a network error: nothing goes.
What then remains is an address that no longer reaches our server at all (a custom domain taken away after the
tenant closed answers the host's own 404, without `defined`): one sentence for the residuals of the threat model's
row.

### Notes, not blocking

- After a refusal heard by the re-check (`stopCopy(true)`, `releaseBoot(false, true)`) the page does not wait for a
  next `me`, unlike after a start without a connection. If the same user is admitted again while that page stays
  open, or the refusal was only `device.copy` leaving the tenant, no binding runs there: a kept queue is sent at
  the next start, not before. Nothing is lost. T13A's copy behaved this way already. Passing `true` for `again` on
  a refusal would make both paths the same.
- `docs/DECISIONS.md`: the line of commit 8064f3f49 was rewritten in place, where the rule is new lines at the end.
  It is the file's last line and this repair's own, not yet merged; the text is right.
- In `openAgain`, `leave()` is skipped when the start is no longer the page's own, while `bootDevice` still wipes
  the asked profile: a session that began in that same moment and is refused at once keeps its binding through the
  wipe. I found no way to reach this outside a race of two sign-ins.
- The report's residual (another open tab writes until it hears the refusal itself) is in the threat model's row
  and is the one I described under F3.

### Not checked

- Nothing was run. That each new test fails on 8064f3f49 is the repair report's statement and my reading; that the
  suites pass is the repair report's and the running verify's.
- The runtime's handling of offline use taken away under a page that stays mounted (`useOfflineApp` answering
  `undefined` for the same `me`) was read only as far as the shell; the support-session case already takes this path.

## Third look

Reviewed: commit d6064908b, `git show HEAD -- packages apps docs`, with section `## S1` of `T21CREPAIR1.md`. Read
only again: nothing run, no file changed but this one. The first line now reads `VERDICT: pass`: S1 is closed and
nothing that exposes data or loses work is open. The earlier sections keep their findings as they were written.

### S1, closed

`followRefusals` (`apps/client/src/device.ts`) is subscribed in `startDevice` before its first wait, so the first
`me.get` of a start is heard, also on a device with no profile row. An error of the app's `me` query with
`refusesUser(error)` calls `stopCopy(true, true)`: the binding ends, the working sets and every `wrap` go, then the
copies; the queue and the grant stay. The page left open hears it at the shell's poll (`ME_POLL_MS` 30 seconds,
`FEED_ME_POLL_MS` 5 minutes with the feed; the interval goes on after an error). Followed through the sequence of
S1: step 3 now wipes at the first load. The open page of step 1 that received `REFRESH_REQUIRED` keeps receiving it
on every call until it is reloaded (the build check comes before the session), so it is wiped at the reload; until
then its window is not renewed and ends by itself. That is the device that hears no answer about its user, which
the threat model already has.

The tests prove it by reading: sets, a `wrap`, an unsent change and no profile row, refused through the real router
with each of the three codes (no `device.open` is asked; sets and `wrap` gone; grant and the queued change still
there); the drawn shell after a `REFRESH_REQUIRED` re-check, refused 30 seconds later; wiped once and anew only
after a `me` that answered (counted by writing transactions); a failed wipe tried again. On 3fda8f8c4 there is no
subscription, so the four fail there, as the repair report says. The guards (network error, `REFRESH_REQUIRED`, a
403 page without `defined`, 503, `TENANT_LOCKED`) keep everything.

### What the coordinator asked

- **No wipe for a member in good standing.** Only an error of the query `['me']` of the app's own client counts,
  with `defined` and one of three codes. `me.get` is `core`, `lockExempt`, without a grant, and its handler raises
  none of them, so the three can come only from the session stage (`FORBIDDEN` no member, `SIGNIN_REQUIRED` a
  session that still lacks its second factor) and from the host and tenant state (`NOT_FOUND` closed or unknown).
  `UNAUTHENTICATED`, `TENANT_LOCKED`, `REFRESH_REQUIRED`, 429, 5xx, network errors and pages without `defined` do
  nothing here. On `app.<domain>` nothing is subscribed. The binding's own `me.get` calls do not pass the query
  cache. A session waiting for its second factor loses working sets that a sign-in would have had to fetch again in
  any case (the sign-out or `UNAUTHENTICATED` before it took them).
- **A new sign-in still gets a copy.** `stopCopy(true, true)` goes through `releaseBoot(true, …)`, which arms
  `followWithoutCopy` before the wipe; `stopped` rose before, so the next background open is used; `done` falls at
  the next `me` that answers. The test "whoever signs in next in this page gets a copy as before" shows it. When
  the wipe fails the page is armed all the same and the wipe is tried at the next refusal.
- **A start without a connection.** While the boot is `offline` the refusal of `me.get` is skipped, and `openAgain`
  is always pending for such a boot (it ends only by replacing the boot or letting it go), so `device.open` decides
  and also clears the screen; the test holds `device.open` open, refuses `me.get`, and sees the boot stay until
  `device.open` is refused. Before the boot is current no `me.get` is asked (the router loads after `startDevice`);
  past the deadline a late boot is not used and `me.get` without a connection is a network error.
- **No unsent change lost.** The path is the one of the second look: `leave()`, then `wipeOnRefusal()`, which
  touches neither `queue` nor a grant; the new tests assert the queued change after every refusal.
- Two refusals at once (a re-check and `me.get`) run the same wipe twice; it is idempotent.

### The documents

`docs/DECISIONS.md`: one new line at the end, and it says what the code does. `docs/THREAT_MODEL.md`: the sentence
about how an open page hears the refusal is right now, with both intervals, and the address that no longer reaches
our server is among the residuals.

### Residual, not blocking (no data exposed, no work lost)

- A re-check still under way when `me.get` is refused, and refused itself afterwards, calls `stopCopy(true)` and
  takes away the wait that `me.get`'s path had just set up. That page then opens no copy for a sign-in that reaches
  it without a sign-out or `UNAUTHENTICATED` (both arm it again) until it is reloaded. Passing `true` for `again`
  in the re-check as well would remove it.
- A start without a connection whose `offline.ts` chunk cannot be loaded has nobody asking `device.open` again, and
  the refusal of `me.get` is skipped for it. Nothing else of offline use works in that page either; the window
  bounds what it shows.
- An old-build page that is never reloaded hears only `REFRESH_REQUIRED`; see S1 above.
- The address that no longer reaches our server, and another tab that has not heard the refusal yet: both are in
  the threat model's row.
- The notes of the second look that were not taken up stay as they are: the `DECISIONS.md` line of 8064f3f49 that
  was rewritten in place, and `leave()` skipped in `openAgain` for a start that is no longer the page's own.

### Not checked

Nothing was run: that the new tests fail on 3fda8f8c4 and pass now is the repair report's statement and my reading,
and the full `pnpm verify` and the browser suites are the running session's.
