VERDICT: pass

# Independent review of track T21C before the merge (sign-in, tenant isolation, permissions)

Reviewed: `git diff 869ea4c4d81716812603a96ee5150bb897d3442c HEAD -- packages apps docs/contracts docs/THREAT_MODEL.md`
against `docs/design/part-21.md` sections 2 to 5, `autobuild/archive/T21C/SPEC.md` and permissions §5.5. I did not
see the work. One defect found (medium), repaired with tests that fail without the repair. No frozen contract file
changed. Nothing copied from elsewhere.

Ran after the last change: `pnpm test packages/runtime apps/client` (95 files, 1540 tests passed),
`node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each exit 0. The full `pnpm verify` was not run.

## Finding

**F1, medium, repaired: a user the server refuses keeps the working sets and the `wrap` for good.**

Sequence: a member enrols a device and holds working sets (up to 5,000 rows). An admin removes the member; their
session is not ended, so every procedure answers `FORBIDDEN` (`packages/server/src/middleware/session.ts`, no
membership). The same happens with `NOT_FOUND` when the tenant is closed. At the next start `device.open` is refused
and T13A wipes `profiles` and `entries`. `offline.check` is refused too, so no grant answer ever reaches `applyGrant`,
and `me.get` is refused, so the binding never starts again (`followWithoutCopy` waits for a successful `me`). Result:
the stores `rows` and `worksets`, the `wrap` and the offline key stayed on the device without any later trigger, and
in a page that was open the working sets were still answered to reads once the connection went, until the old window
ended. This contradicts design 2.16 (every end of offline use takes the working sets and the `wrap`), the note of
T21BS05 in `docs/DECISIONS.md` ("`offline.check` answers `not_eligible` or `unknown` for them": it answers
`FORBIDDEN`), and the "shared browser" row of `docs/THREAT_MODEL.md` ("a refused session removes the copies, the
working sets and every `wrap`").

Repair: where T13A wipes its copy because `device.open` was refused (`keepsProfile` false), the working sets and the
`wrap` go with it; the queue and the grant stay, as after `UNAUTHENTICATED`.
- `packages/runtime/src/offline-app/wipe.ts`: new `wipeOnRefusal(profile?)` (exported through `offline-app/index.ts`).
- `packages/runtime/src/device/boot.ts`: the refused start (also `openAgain` after a start without a connection) calls it
  for the profile it asked about.
- `apps/client/src/device.ts`: `stopCopy(refused)`; the re-check of the tenant's mode (page shown, every 15 minutes)
  calls it for every profile when `device.open` was refused. Mode `memory` is left to `offline.check` (`not_eligible`).
- `docs/THREAT_MODEL.md`: the "shared browser" row names the case. `docs/DECISIONS.md`: one line.

Tests (each fails without the repair: `sets: 2, wrap: true` where `0, false` is expected):
- `packages/runtime/test/offline-app/wipe.test.ts`, "device.open refused by the server": `FORBIDDEN` and `NOT_FOUND`
  take the working sets and the `wrap` of that profile only, the queue still opens, no start without a connection; a
  network error, a 503 and `TENANT_LOCKED` take nothing.
- `apps/client/test/offline-start.test.ts`, "a user the server refuses while the app is open": the app downloads a
  working set, then every procedure answers `FORBIDDEN`; after the re-check no row of `rows` or `worksets` is left, the
  `wrap` is null, the grant stays.

What remains, accepted: a page that stays open hears the refusal through `device.open` only (at the start, when the
page is shown again, every 15 minutes). A device that loses its connection inside that time still answers reads from
its working sets until the window ends, as a device that was offline all along does by design.

## Per subject

1. **Server (`offline.check`, `checkItems`, eligibility, revocation).** Read `device/check.ts`, `offline/check.ts`,
   `offline/devices.ts`, `offline/eligibility.ts`, both procedures, the contract and the feed filter. The device row is
   read by tenant, id and the session's user; anything else is `unknown` with empty lists. Rows come only from
   `getMany` of the caller's store, so a hidden id and a missing id both vanish, with version 0 too. `device.open`
   answers what it answered before the move (same bounds, same order, types also on a fresh start). Eligibility comes
   from the session, the header, the roles and the settings, never from input. The feed subject is written for an
   admin's revocation only and filtered by user (`feed/filter.ts`). No defect.
2. **`erp-device` version 2, keys, stamp, window.** The upgrade only adds stores. The offline key is made with
   `extractable: false`, a stored row with an extractable key is refused, the key goes to `seal`/`unseal` and
   `idbQueueStorage` only, into no message, error or log. `wrap` and stamp are bound to the profile by additional data.
   `windowOpen` is `now < until` and `now >= seenAt - 10 min`; `until` is capped by the device's own clock; no write
   lowers `seenAt`. Only an `active` `offline.check` renews the window (stricter than §5.5 allows). No defect.
3. **One sender, profile check.** `binding.ts`, `channel.ts`, `idb-queue.ts`, `entries.ts` read whole. The lock holder
   alone writes and sends; every message is read by profile and shape. Before each send: the item's profile, a `me.get`
   of this page at most one second old, no support session, and the grant asked first on each connection and for a
   change that waited. A `me` from the device confirms nothing. Sends go only through `records.create/update/remove`.
   What is left is the second between `me.get` and the command, which the threat model states. No defect.
4. **Start without the server.** `bootOffline` is asked only when the browser says offline or `device.open` gave no
   answer (a 5xx is an answer). It reads the latest profile only, needs an open window, a `wrap` that opens the index,
   a stored `me` naming that profile, and shows only entries of the stamp's versions. The loaders take the cache only
   while the boot is offline or the binding has no connection. Another user's runtime client waits until the binding
   before ended. No defect beyond F1.
5. **Wipes and sign-out.** Checked the table of 2.16 trigger by trigger against `wipe.ts`, `binding.ts` (`end`,
   `leaveWhenSent`), `boot.ts`, `apps/client/src/api.ts` and `offline.ts`: sign-out (asks, revokes, wipes all, also
   without an answer), `UNAUTHENTICATED` (queue and grant kept, `wrap` cannot be written back), admin revocation
   (sending stops before the first wait, nothing sent), the other ends (queue first), `permissionsVersion`, another
   user (14 days), closed window, new format. The missing trigger was F1.
6. **Permissions §5.5.** Every sentence holds in the code. "Until the app has that notice it offers no way to enrol":
   `enrollDevice` has no caller under `apps/`. The `- CONTRACT` line is in `docs/DECISIONS.md`. Not changed.
7. **`docs/THREAT_MODEL.md`.** The four rows match the code; the "shared browser" row was wider than the code for a
   refusal other than `UNAUTHENTICATED` (F1) and now says what happens.

## Seen, not defects of this track

- A user's revocation of their own lost device (reason `user`) lets that device send its queue first; only another
  member's revocation (`admin`) discards it. Design 2.16 says so; the runbook's "end their sessions" is what stops it.
- A sign-out without a connection empties the device but the server's session stays (the request fails, `signOut`
  rejects). This is the MVP's behaviour, outside the track; offline use makes it more likely to be met.
- A sign-out on a page that can name no profile (no `me`, no profile row) deletes a kept queue without the question;
  the threat model already states that a sign-out deletes every queue of the address.
- `offline.check` does not check that an item's id is a UUID; a malformed one ends in the 500 of the store check,
  naming no id, as `device.open` does for its index.

## Not checked

- No browser: real IndexedDB, Web Locks, `BroadcastChannel` and a stored `CryptoKey` in Chrome, Safari and Firefox; no
  `e2e` or `test:pwa` run. All proof is on fake-indexeddb and Node's Web Crypto.
- The full `pnpm verify`, the server suites (no server file changed), the KPI scripts.
- T21A's engine (`packages/runtime/src/offline`): used as built.
- In depth: the overlay and write-first code of `RuntimeDataProvider.tsx`, the cap and chunk arithmetic of
  `workset.ts`, the service worker beyond reading `sw-navigate.ts`, the catalog texts.
