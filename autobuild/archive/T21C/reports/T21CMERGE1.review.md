VERDICT: pass

# Independent review of the merge of `main` into track T21C (commit ef8cf84c2)

Reviewed: `git show --remerge-diff ef8cf84c2` (what was done by hand) and
`git diff b97228fce ef8cf84c2 -- packages apps docs/contracts docs/THREAT_MODEL.md` (the track on the new
main), against `docs/design/part-21.md` 2.16 and 2.17 and `docs/contracts/permissions.md` 5.3, 5.5 and 5.6.
I did not see the work. Read only: no file changed but this one; no test, build or database command run (a full
`pnpm verify` was running in the tree). Everything below is from reading the code and from `git`; the builder's
test results were not repeated.

Frozen contract file changed by this merge against `main`, reviewed here:
`docs/contracts/permissions.md`, clause 5.6 (new on `main`; the track's former 5.5). No other frozen file differs
from `main`: `tools/contract-frozen.json` equals main's but for this one hash, and
`packages/runtime/src/offline` (T21A's engine) is byte for byte the track's.

Summary: nothing must be repaired before the merge. The conflicts keep both sides, clause 5.5 of main is
untouched, clause 5.6 carries the track's wording unchanged, and the three new answers do on every path what the
builder's table says. No finding shows data to somebody who may not see it, crosses a tenant, or loses or
fails a queued change. Open: the builder's T21C-F2 (medium, real, reachable by nobody as merged, may ship as an
open finding under the two conditions of point 4) and five low findings of mine (R1 to R5).

## 1. The conflicts and the silent merges

Checked: for `RuntimeDataProvider.tsx`, `data/index.ts`, `data/feed.ts`, `data/cache.ts`, `AppRuntime.tsx` and
`apps/client/src/api.ts`, every line of each parent against the merged file. Each line that is missing was
changed on purpose by the other side (main's `ai.converse` in place of `ai.ask`, main's
`ResolvedDataSource` import, main's `ofTenant` that leaves data sources out; the track's wider error imports and
its interceptor). Nothing is doubled. The 23 files both sides changed were listed from the merge base
869ea4c4d; the JSON ones (`en.json`, `ar-XB.json`, `package.json`, `tools/accept/suites.json`,
`autobuild/kpi.json`, `tools/contract-frozen.json`) hold no duplicate key and no suite id twice.
`apps/client/src`: main changed only `api.ts` (3 lines) and `root.tsx`; every caller of the track's
`signOut()` reads its boolean.

Data sources without a connection: `dataSources.rows` has its own key (`dataSources`, not `records`), so
`persistQueries` (`device/persist.ts`, `shapeOf`) never writes it, the feed's tenant-wide re-read skips it, the
offline read path (`data/queries.ts`, `answerWithOffline`) is not asked for it, and its query has
`retry: false` and no re-read on reconnect. As reported. No copy of outside data reaches the device.

Findings:

- **R5 (low, documents only).** `autobuild/FINDINGS.md`: the builder's report says a line-by-line comparison
  shows only lines changed on purpose and names one repeated line. Against main the merged file also repeats a
  block of four old lines that the track carried doubled from an earlier merge ("TS9M pull request 57", "T07D
  close", "merge session, MUST before customer data goes live", "track TDSN, close"); the TDSN line now stands
  five times (main four, track four). No line of either side is lost (checked as multisets, also for
  `docs/DECISIONS.md`, `docs/THREAT_MODEL.md`, `docs/ARCHITECTURE.md`, `autobuild/UI_DEFERRED.md`,
  `autobuild/FABLE_OWED.md`, `docs/HUMAN_TODO.md`, `docs/HOWTO.md`, `docs/RUNBOOK.md`, `docs/KPI_LOG.md`,
  `docs/BUILD_REPORT.md`). Repair: delete the second copy of that block.
- `autobuild/kpi.json`: K3 and K5 are main's, K1, K2, K6 and KOF1 to KOF5 the track's, all others equal on both
  sides. K1 is the track's reading from before the merge, as the builder says; it describes neither parent's
  merged code until it is run again.

## 2. The frozen contract `docs/contracts/permissions.md`

Checked:

- Main's 5.5 (AI conversation text): `git diff b97228fce ef8cf84c2 -- docs/contracts/permissions.md` is one
  added line and no removed one.
- 5.6: the track's clause with only the number changed (the two lines hash equal after replacing `5.5` by
  `5.6`). Its one reference inside the file, §5.3, is the device-copy clause.
- Hashes: the file is `762a266c…caf8`, equal to the manifest and to both new record lines; the two parents of
  the merge line are the track's `2de7e627…` and main's `eacd8273…` (computed from both commits). Each has an
  earlier complete line (`docs/DECISIONS.md` 6585 and 7057) and neither was a merge parent before, so
  `tools/checks/frozen.mjs` has what it asks for; `--reviewed` finds this report by its name under
  `autobuild/archive/T21C/reports/`.
- References: every place that means the offline clause now says §5.6 (`binding.ts`, `entries.ts`,
  `workset-schedule.ts`, `entries.test.ts`, `window.test.ts`, `packages/server/test/offline/replay.test.ts`,
  `docs/ARCHITECTURE.md` offline section, `autobuild/UI_DEFERRED.md`, `autobuild/FABLE_OWED.md`,
  `autobuild/FINDINGS.md`); every §5.5 left outside the archive and the older DECISIONS lines means main's AI
  clause (`conversations.test.ts`, ARCHITECTURE 8325 and 8405, THREAT_MODEL 974, FINDINGS 184). The new
  DECISIONS line that the older T21C lines mean §5.6 names all of them (plan, T21CS09f, T21CS10a, T21CS13a).
  `docs/design/part-46.md` and `autobuild/specs/TAS8/SPEC.md` still plan the assistant's clause as 5.6; they
  may not be edited, and the DECISIONS line says it takes the next free number.

Does 5.6 say what the code does? Sentence by sentence, with what the merge added:

- Window, notice before enrolment (`enrollDevice` has no caller under `apps/*/src`), re-check on return,
  `records.list` and `offline.check` with the rules of `device.open` (one function, `checkItems`; main did not
  touch `procedures/device.ts` since the merge base), sending through `records.*` under the session's rights,
  the admin revocation (a new binding asks `offline.check` before its first send, so a device that was refused
  for its network and revoked meanwhile still sends nothing): hold.
- "Totals and fields with a tag are never stored, offline or not": false for the queue since T12D. This is
  T21C-F2, point 4.
- **R2 (low, older than the merge, made explicit by it).** "only while no answer of the server can be had":
  a page that started without a connection and then hears `TENANT_MOVING` or `SERVICE_UNAVAILABLE` from
  `device.open` (`openAgain`, `apps/client/src/offline.ts`) goes on showing its copy and asks again every 15
  seconds. That is an answer of our own server (`defined`), though none about the rows. Sequence: enrolled
  device, start offline, connection returns during a move; the screen of the offline start stays until the
  move ends or the window closes. New reads are not answered from the device (`answerWithOffline` throws on any
  coded error), and a start during a move shows no copy (`gaveNoAnswer`). Before the merge the same held for
  every 5xx. Repair, no code needed: at the next change of the clause say that an answer which asks to come
  back later (5xx) counts as none; the THREAT_MODEL row already says so.

## 3. The new answers

Server side read first: the three codes are main's only new ones since the merge base. `NETWORK_NOT_ALLOWED`
of a procedure comes from `authenticate` through `fail()`, so it carries `defined: true` and status 403 (the
plain body of `middleware/network.ts` is for `/api/auth/*` only); `/api/health` and `POST /sign-out` are not
refused, so the probe answers and a sign-out works from outside.

`NETWORK_NOT_ALLOWED` (copy, working sets and `wrap` wiped; queue and grant kept):

- Start: `startFromCopy` (`device/boot.ts`): not `keepsProfile`, `refusesUser` true, so
  `wipeOnRefusal(row.profile)` then `store.wipe()`. `wipeOnRefusal` clears `rows`, `worksets` and the `wrap`
  only; the `queue` store and the grant row stay.
- Re-check of an open page: `recheckDeviceMode` (`apps/client/src/device.ts`) calls `stopCopy(true, true)`:
  `user-refused` ends the binding, the wipe waits for that end, the profile goes last.
- After a start without a connection: `openAgain` ends the binding inside `open`, `bootDevice` wipes,
  `refused()` lets the boot go and reads `me` again.
- `me.get`: `followRefusals`, also on a page without a boot or a profile row.
- Replay: `send` (`offline-app/binding.ts` 636 to 641) calls `confirmLater()` and `turnAway()`, which the
  replayer settles as `auth`: `pending`, `attempts` unchanged, no `problem`, `onAuth` not called. The refusal of
  `me.get` or `offline.check` before a send classifies as `refused` inside `confirmSession` and takes the same
  path. The next `confirm` hears the refusal, `onRefused` makes the app ask its own `me.get`, `followRefusals`
  wipes.
- Sent later by the same user: after the wipe the next `me` that allows a copy opens one in the background,
  `startOfflineApp` wraps the new device key and binds; the replayer still checks tenant and user before every
  send (2.17) and asks the grant before the first send. Another user's sign-in in between keeps the queue 14
  days (`wipeOtherProfiles`).
- A read refused with this code is not answered from the device (`REFUSALS`, `data/cache.ts`), and when the
  binding ends such queries are emptied (`emptyWithoutOffline`).

`TENANT_MOVING` and `SERVICE_UNAVAILABLE` (everything kept): `keepsProfile` is true by status and, for
`TENANT_MOVING`, by code; `refusesUser` is false; `connection.reportFailure` ignores them (an answer), so the
device is not taken for offline; `confirm` retries with the back-off. A send answered with either becomes a 503
for the engine (`answersLater`) and is a `retry`; `retry`, `wait` and `auth` never fail, drop or mark a change
(`settleIn`), and a waiting `submit` answers `queued`. Checked also: the same codes from `me.get` and
`offline.check` in `confirmSession` (with status: `retry`; by code alone: turned away, kept `pending`), and
from `records.get` in `verifyCreate` (`retry`). No path was found on which one of the three codes sets
`refused` or `conflict` or removes an item.

The changed re-arming (`stopCopy(refused, refused)`): correct, and it also repairs the older codes. Followed:
a refused re-check, then a `me` without `device.copy` (binding without a copy, `offline.check` says
`not_eligible`, queue sent first); then a `me` that allows a copy (one `device.open`, no loop: `device.open`
never refuses by store id); a refused re-check followed by a refused `me.get` (second wipe, idempotent); a wipe
that failed (tried again with the next refusal).

The tests added by hand only extend lists and add cases; none is loosened.

Findings:

- **R1 (low).** The copy is re-armed before the wipe of the refusal has run. `releaseBoot`
  (`apps/client/src/device.ts` 113) subscribes `followWithoutCopy` first and then waits for the binding to end
  (up to 2 seconds) and for the wipes; `openInBackground` reads `stopped` after it was already raised, so its
  guard does not see the wipe still under way. Sequence: a laptop wakes outside the allowed network, the
  re-check is refused, the VPN comes up within those seconds, `me.get` succeeds, `device.open` answers and
  `startProfile` writes the profile row; then `boot.wipe()` and `wipeAllDeviceCopies()` of the refusal delete
  that row, and `wipeOnRefusal` may delete the `wrap` just written. Effect: nothing is shown wrongly and the
  queue is untouched; until the next load the page writes entries for a profile without a row, and the next
  start has no copy. The same order exists since T21CREPAIR1 in `followRefusals`; the merge adds the re-check.
  Repair: arm `followWithoutCopy` after the last wipe of `stopCopy` (and of `letGo`), with `held` true only
  when `me` succeeded after the stop began; one test with the binding's `stop()` held open.
- Noted, no repair asked: after a send is refused for its network the wipe follows about 5 seconds later (the
  replay's next `me.get`), and an open page with nothing to send hears it at its next `me.get` or re-check (30
  seconds; 5 minutes with the change feed; 15 minutes in a hidden tab), as the builder lists for
  `FEED_REFUSED_CODES`. Meanwhile no read is answered from the device.

## 4. T21C-F2: a tagged field in the offline queue

Real. Read in the code: `createRecord` and `updateRecord` (`data/RuntimeDataProvider.tsx` 1025 to 1063) hand
every typed value to `writes.submit`, the binding enqueues it, and `idbQueueStorage` seals it into the `queue`
store; on a conflict `toDataError` keeps `data.current`, `classify` puts it into `problem.current`, and
`queue.settle` stores it. Neither place asks for the off-device fields. The device copy and the working sets do
leave them out, also after T12D: `ctx.schema` is `toSchemaView` with `withComputedTags`, `offDeviceFields`
reads `tags` from it, and `persist.ts`, `workset.ts` and `entries.ts` strip by `type.offDevice`. So 5.3 holds for
the copy and 5.6's last sentence fails only for the queue, in exactly the two places the builder names.

Reachable by nobody as merged: the queue exists only with a grant in the browser's `offline` store, which only
`enrollDevice` writes, and no file under `apps/*/src` calls it; `offline.use` is off, in no plan and no seed. A
user who called `offline.enroll` by hand would get a server row and no grant on the device.

May ship as an open finding, on two conditions that hold in the merged tree: the feature stays in no plan, and
no enrolment path is built before it is closed. It is written where the builder of that path must read it
(the enrolment row of `autobuild/UI_DEFERRED.md`, `autobuild/FINDINGS.md`, `docs/DECISIONS.md`). The gate is
prose only; since correctness is to be proven by commands, the step that closes it, or the next one that
touches offline use, should add a check that fails while a file under `apps/*/src` names `enrollDevice` and
the finding is open.

If it is repaired instead, the smallest repair outside `packages/runtime/src/offline` is two edits:

1. `packages/runtime/src/data/RuntimeDataProvider.tsx`, `createRecord` and `updateRecord`: a change whose
   `values` name an off-device field of its type does not take the queue (`writing()`), it goes straight to
   `records.create` or `records.update`; without a connection it fails and nothing is stored. A type for which
   the device holds no off-device list takes the same way (fail closed).
2. `packages/runtime/src/offline-app/binding.ts`, `send`, before `withReadableCurrent`: the off-device fields
   are taken out of `data.current.values`; without a list for the type `current` is dropped (the item is then
   `refused`, as for a `current` that is no row).

The list is `CheckedType.offDevice` of the last `device.open` or `offline.check` (the working-set manifest
keeps it for an offline start): the resolved configuration in the browser carries no tags. A direct change of a
record that still has a queued change meets the server's version check; the repair step has to say what the
user sees then.

## 5. Tenant isolation of `offline.check` against what main added

- Record access (T12D): the check reads only through `ctx.store.getMany`, built with the request's own policy
  and attributes; named actions and `allows` change no read. Tag rules are expanded into hidden fields before
  the policy is built, so they are in `policy.hidden` and in the type digest. A change of tags, roles, units or
  groups moves `configVersion` or `permissionsVersion`, which drops the entries and the working sets.
- Network rules (T12F): `offline.check` and `device.open` pass `authenticate` like every procedure; main's
  `packages/server/test/network/harden.test.ts` runs over every procedure. A support session is exempt from the
  list and is `not_eligible` for offline use, so it checks no item.
- Moves (TS6A): `ctx.db` is the tenant's primary handle (the reporting copy is asked for by name only), so a
  revocation is never read from a lagging copy. A tenant's status is `active` or `closed` only, so a move never
  answers `NOT_FOUND`, which the binding would read as "feature gone". The device row is read by tenant, id and
  the session's user; nothing of the input chooses the tenant.
- K1 inputs for `offline.check` exist (`packages/server/test/isolation-inputs/offline.ts`); the attack cases
  T21C 1 to 4 are in `packages/server/test/offline/check.test.ts`.

Findings:

- **R3 (low).** `checkIds` (`packages/server/src/device/check.ts` 51 to 59) raises a failure of `getMany` again
  without its cause or code. Main's request path finds a move by the cause chain (`hostingRefusal`) and a lost
  connection by the error's code (`isDbUnavailable`), so either one raised inside `getMany` of `offline.check`
  or `device.open` answers 500 and is reported, not 503 `TENANT_MOVING` or `SERVICE_UNAVAILABLE`. Sequence: the
  move begins, or the connection is lost, between the first read of the request and `getMany`. The device keeps
  everything either way (status 500), so nothing is wiped or failed. `device.open` has done this on main
  before the merge. Repair: raise the error again unchanged when `hostingRefusal(error)` or
  `isDbUnavailable(error)` holds (neither carries an id), with a test beside "a failing store check answers 500
  naming no id".
- **R4 (low, missing test).** No test sends a field tagged through T12D's configuration, or a computed field
  over one, through `device.open` or `offline.check` and expects it in `offDevice`; `open.test.ts` expects `[]`
  and `digest.test.ts` builds its fields by hand. The path is right by reading. Repair: one case in
  `packages/server/test/offline/check.test.ts`.
- The builder's open item stands: once a day `offline.check` writes `last_check_at`, so in the read-only time of
  a move that check answers `TENANT_MOVING`; the device keeps everything and asks again.

## 6. `tools/accept/suites.json`

Compared by suite id with both parents: all 97 suites of main and all 88 of the track are there (98 with
`kpi:offline`); no id twice. Against main only four values differ: `findings:schema`,
`findings:closed:S089`, `findings:closed:S090` and `workflow-format`, each from 60 to 30 seconds. No
`minPassed`, `kpi`, `needs` or `extras` differs from main; the other differences from the track are main's own.
The caps are untouched (`MAX_TOTAL_SECONDS` 12600 and `MAX_EXTRAS_TOTAL_SECONDS` 16200; `tools/accept` differs
from main in `suites.json` only). Sums: all 16,195 s, without extras 12,585 s. The lowered limits against the
times: the three findings suites run under 0.1 s; `workflow-format` 6.9 s by the builder, 6 s and 7.2 s in
`docs/acceptance/suites.json` and `docs/BUILD_REPORT.md`, so 30 s is more than four times the time (1.5 times
would be 10.8 s), and still above it with the 14 s a cold database setup can add. `kpi:offline` has 120 s for a
recorded 66.9 s (1.79 times).

## Other rules

Nothing was copied from elsewhere by the merge: `THIRD_PARTY.md` equals main's and the hand-made part adds no
file but tests and the report. No file under `autobuild/specs`, `autobuild/kit`, `docs/design`, `docs/plan`,
`.claude`, `CLAUDE.md`, `docs/README.md`, `.env.example` or `.github` differs from main. `docs/DECISIONS.md`
got its lines at the end. In `docs/THREAT_MODEL.md` two lines that track T12F wrote were replaced: they
described what the device does on `NETWORK_NOT_ALLOWED`, which this merge changed, so the old sentence would
be wrong. No sign-in code differs from main (`packages/server/src` differs in seven files, all `device`,
`offline` or their two procedure files).

## Not checked

- No command was run: the builder's test, typecheck, lint, `check` and `frozen.mjs` results, the full
  `pnpm verify`, the browser suites and every KPI are taken as claims. The measured suite times are the
  builder's and the recorded ones.
- Behaviour of libraries is by reading: that the oRPC client gives `defined: true` for our error body (the
  test `refuses-user.test.ts` asserts it), that TanStack Query notifies a failed `fetchQuery` as an `error`
  action, the order of IndexedDB transactions in R1.
- Main's own code (the network list, the hosting refusals, T12D's policy) only where the device meets it.
- `workset.ts`, `grant.ts`, `source.ts`, the engine and the server's `offline/settings.ts` were not reviewed
  again beyond the paths named above; the merge did not change them.
- Whether the shell's pages for a refused or unavailable `me.get` look right (main's screens), and K6.
