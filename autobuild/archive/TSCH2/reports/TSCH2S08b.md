STATUS: DONE

Model: fable

Verify: exit 0 in 1289 s

Test files: 1512 passed, 28 skipped (1540). Tests: 57889 passed, 50 skipped (57939). The run started at 18:03:12 UTC, after my last change to code and tests, with nothing else running beside it (`.tmp/tsch2-verify.log`, last line `TSCH2-EXIT 0 in 1289 s`). After it I changed only `autobuild/FINDINGS.md` and this report.

## Independence

I started with the brief only and read every diff with `-- . ':!autobuild'`. I wrote my own findings down (in the scratch folder, then as code and tests) before I opened any builder report, with one exception that I disclose: early in the work I ran a `grep` for "low" over `autobuild/reports/TSCH2S07b.review.md`, the file the brief names as the source of the third restore gap. It printed two lines: that reviewer's note on the verify line, and the low finding itself. I opened no other file of `autobuild/reports/`, by reading or by search, at any time.

## Findings of this review

| Id | Severity | What | Repair | Test that fails without it |
| --- | --- | --- | --- | --- |
| F-3731 | low | The calendar connectors asked for wider OAuth scopes than their operations need: Google `calendar.readonly` (also reads the account's settings, a calendar's sharing rule, free/busy of other people), Microsoft `User.Read` (the profile; no operation reads the account) | Google: `calendar.calendarlist.readonly` and `calendar.events`. Microsoft: `offline_access` and `Calendars.ReadWrite` | `packages/server/test/connectors/registry.test.ts`, "F-3731: the calendar connectors ask for the least scopes their operations need" |
| F-3732 | low | A chosen calendar whose first read kept failing in a way that may pass (timeout, 503, 429) stored no code and blocked no time for as long as that lasted | `readCalendarBusy` blocks every time when a chosen calendar is still unread 120 s after its row last changed (`FIRST_READ_GRACE_SECONDS`, database clock) | `packages/server/test/schedule/calendars.test.ts`, "F-3732: …" (runs for Google and for Microsoft) |

Both tests were run against the code without the repair and failed (F-3731: `expected [ …(2) ] to deeply equal [ …(2) ]`; F-3732, both vendors: `expected 16 to be +0`), then the repairs were put back.

Not security findings, corrected or recorded:

- The two live tests (`packages/server/test/live/schedule-google.live.test.ts`, `schedule-microsoft.live.test.ts`) expected each `free_busy` item to have the keys `event` and `own`; the operation answers `event`, `id` and `own`. The owner's live check would have failed on any calendar with an event in the coming week. Corrected to the three keys. They are skipped without a token, so I could not run them.
- `autobuild/FINDINGS.md` TSCH2-08b-1 (a restore case that does not prove the lock; case added), TSCH2-08b-2 (one booking whose event keeps failing with a passing error holds up the events after it), TSCH2-08b-3 (`inertLine` breaks bare host names only for 22 listed endings), TSCH2-08b-4 (verify time).

## Done when

1. Full verify: the line above.
2. `node tools/checks/findings.mjs --closed TSCH2S08b` → `findings ok: every finding of TSCH2S08b is closed by its test`, exit 0. `--schema` → `findings ok: docs/security/findings.json, docs/security/findings.lock.json and docs/THREAT_MODEL.md agree`, exit 0. `--report` → `findings ok: docs/BUILD_REPORT.md tells what docs/security/findings.json says`, exit 0. `docs/BUILD_REPORT.md` was changed only by `findings.mjs --report --write` (40 findings, 34 closed by a test, 5 accepted, 1 open).
3. `pnpm test packages/server/test/isolation/schedule.test.ts packages/server/test/schedule packages/scheduling/test packages/server/test/connectors packages/server/test/procedures/schedule-calendars.test.ts packages/server-admin/test/restore packages/db/test/schedule-calendars.test.ts packages/db/test/tenant-tables.test.ts` → `Test Files 52 passed (52)`, `Tests 815 passed (815)`, exit 0, 153 s. Run before the full verify, which ran the same files again.
4. `pnpm kpi:k1 --gate`, in the background, alone → `K1: 0 leaks (2564 cases, 0 failed; tenant tables covered 98 of 98; tenant procedures covered 229 of 229; tenant jobs covered 50 of 50)`, exit 0 in 164 s. It wrote `autobuild/kpi.json`.
5. `autobuild/FABLE_OWED.md`: `autobuild/plan.json` holds `fable` for both TSCH2S08a and TSCH2S08b, so no TSCH2 row is owed and I wrote none. The gate's own command for it exits 0 (rows 0, owed 0).
6. `node tools/verify.mjs --only typecheck` (28.9 s), `--only lint` (6.7 s) and `--only check` (58.6 s) each ended `verify: ok`, exit 0.
7. The eight points, the spot-checks and `For the chain session:` are below.

## The spot-checks of TSCH2S07a

- **TSCH2 attack 7** guards `const call = calendarCall(ctx.db, ctx.actor, …)` in `syncCalendars` (`packages/server/src/schedule/calendars/sync.ts`): the connection is read through the run's own tenant. I replaced `ctx.db` by the database handle of the tenant that owns the connection. The case failed at `expect(vendor.requests).toEqual([])`: B's run read A's calendar and made an event in it with A's token. Restored; the case passes.
- **TSCH2 attack 9** guards `audit: () => ({ connectionId, provider })` in `changeLink` (`packages/server/src/schedule/calendars/link.ts`). I added the sign-in URL to that audit detail. The case failed with `audit: state (plain)` and `audit: state (url-encoded)`. Restored; the case passes. The case's comment also names `cleanCall` and the code-only message of `CalendarCallError`; neither has a token in reach to leak, so I did not mutate them.

## The eight points

1. **Tokens and secrets.** `git diff origin/main...HEAD -- packages/server/src/connectors/oauth packages/egress packages/jobs` is empty: TOAU's flow is unchanged. The only place a token goes is `AUTH` in `connectors/types/calendar-inputs.ts`, as `{{secret:oauthAccessToken}}`. The gate fills placeholders in the URL and headers only, never in a body; every id and page token is percent-encoded before it reaches a URL, so a customer or a vendor cannot plant a placeholder that gets filled. Audit and outbox details of `schedule.calendars.*` hold a connection id, a booking id, a result and a code. `CalendarCallError`'s message is a code, which is all a job failure stores. The track's source has no log line. The call record keeps method, host and path; a Google calendar id that is an address is cleaned from it (`clean` of `calendarCall`). No finding.
2. **The connectors.** Calendar and event ids become one `encodeURIComponent` segment, with `.` and `..` refused; page tokens and times go in through `URLSearchParams`; of Graph's `@odata.nextLink` only the `$skiptoken` or `$skip` value is kept, after an `https`, host and no-credentials check; no input reaches a header. An over-long or empty page token from an answer is refused (`invalid_input`), which fails closed. The gate follows no redirect by default. `OAUTH_*` variables are read when a sign-in starts (`oauth/flow.ts`), not at load; without them the sign-in is refused `oauth_not_configured` (existing tests). Scopes: **F-3731**, repaired.
3. **Calendar writes.** Google's event id is derived from the booking id and a repeat answers 409, then `get_event`; Microsoft uses `transactionId`. Two runs at once store one id; a run whose id lost deletes its own event. A delete of an event already gone counts as done. A final failure stores `calendar_error_code` and the selection has `calendar_error_code is null`. `draftOf` sends the title, the customer's name, phone and email through `inertLine`, and who booked; no location, no notes. The connection is read through `ctx.db` (spot-check 7). Every vendor call is outside a transaction: reads end before it, writes are separate `commitChange` calls. `bookedEvents` reads only `tenant.schedule_holds` of `tx.tenantId`, and `readBusyEvents` leaves an event out only when its id is in that map and its times lie inside that hold's. `calendar_event_id` is written only by this job, so no Calendly hold carries one. No security finding; see TSCH2-08b-2 and TSCH2-08b-3.
4. **`busy_cache`.** The job stores `{ start, end }` only, and the table's checks refuse any other key, type or form. No finding.
5. **The procedures.** All four name `schedule.calendars`, scope `tenant`, grant `customize`; `list` is `read`, the others `change`. `connect` also checks `config.edit.workflows` in the handler and `connectors.oauth` in `connectCalendar`, and `startOAuthFlow` checks `connectors.core`, `connectors.oauth` and the connector's feature again. The connection is read through the tenant's own handle, so another tenant's id is `NOT_FOUND`. `choose` accepts only a calendar the vendor lists now for that connection and that may be written, and emits `schedule.calendars.changed`, on which the job runs at once. `list` calls the vendor only when the workspace is not read-only. The window between `choose` and a first read that never works: **F-3732**, repaired.
6. **The tables.** 3730 and 3732 are protected with `tenant_fn.protect` and their keys start with `tenant_id`; 3731 adds nullable columns with checks that allow a UUID for `inbox_lead` and 64 hex digits for `website_visitor` and nothing else; 3732's `caller_key` and `slot_id` checks do the same; 3733 is concurrent in its own file. `schedule_calendars` and `schedule_offers` are restore kind `keep`. No finding.
7. **The restore lock.** `lockBeforeSwap` runs before `RESTORE_SWAP_SQL`, takes its table names from the manifest and its identifiers from `pg_class` through `quote_ident`. Lock order: hold writers and `chooseCalendar` take the settings row first; the calendar job takes the calendar's row (a `keep` table the swap never touches) and then one hold row, and never the settings row; so the swap can wait for the job but no cycle forms. The replay steps run inside the swap's transaction, after the lock. With `await lockBeforeSwap(…)` commented out, the three TSCH2S07b cases run together all fail. Run alone, only the first fails; the second passes without the lock (TSCH2-08b-1). I added one case to the same `describe`, which begins a booking after the swap has its lock and before the holds are replaced. Alone and without the lock it fails: the booking is written (`status: 'fulfilled', value: { written: true }` instead of the refusal `schedule_not_bound`). With the lock all four pass. No existing case was changed.
8. **Reuse.** No `fetch`, HTTP module, token field or secret box call in the track's source outside `connectors/call.ts`. `plainLine` exists twice in the repository (`@erp/scheduling` and the older `print/email.ts`); the track moved the Calendly one, it did not add a third. The link uses `readConnection`, `lockConnection`, `startOAuthFlow` and `readOAuthStatus`. No duplicate found.

## The three restore gaps left by TSCH2S07b

- **TSCH2-07b-2** (a swap commits between `bookSlot`'s hold and its record). Ends in a confirmed booking record without a hold. A lead, a visitor, the AI and any member who can read the record still see the time as taken, because the slot search reads records; a member whose role reads only their own bookings could book the same time, so a double booking is possible. It needs a swap to commit in the few milliseconds between two transactions of one booking: very unlikely. Not repaired: the repair is in `packages/server/src/schedule/book.ts`, outside this step's paths and in the booking core that TSCH2S08a reviewed, and it is not small (see below).
- **TSCH2-07b-3** (no live settings row to lock). Cannot end in a double booking. It needs a schedule bound for the first time and booked while one swap is between two of its deletes. What is left is a hold without a record, which the sweep cancels, or a complete booking the restore did not rewind. No repair needed for safety.
- **The low finding of the TSCH2S07b review** (a waiting sweep applies its old plan). Can free a booked time: the sweep cancels a restored hold whose restored record is live again, and the same kind of member as above could then book it. It needs a sweep that planned such a cancel before the swap and waited for it: unlikely. Not repaired: `packages/server/src/schedule/sweep.ts` is TSCH's file, which this track did not change.

## Deviations

- `docs/HUMAN_TODO.md`: I corrected the scope names inside the owner's items 12.TSCH2-1 and 12.TSCH2-2 (this track's own lines) instead of adding a line, and "for the first scope" became "for both scopes". The brief gives this file one item per open finding only. Left as they were, the items would have had the owner set up OAuth apps with scopes the sign-in no longer asks for. Recorded in `docs/DECISIONS.md`.
- `docs/ARCHITECTURE.md` and `docs/THREAT_MODEL.md`: one sentence each, extended to say what F-3732 changed. Neither is in the brief's list; the old sentences would have been untrue.
- `packages/server/test/schedule/google-calendar.test.ts` and `microsoft-calendar.test.ts`: the registration tests named the old scopes; they now name the new ones (the Microsoft title says "two scopes"). Not attack or KS cases.
- The Microsoft half of F-3731 rests on Graph's permission reference as I know it (`Calendars.ReadWrite` covers `/me/calendars`, `calendarView` and events; no operation reads the profile). Microsoft's pages are not reachable from the build, so I did not re-read it here; the owner's live check 12.TSCH2-2 will show it.
- Rule 14: one search, for the scopes of Google's methods. GitHub access to Google's API description was refused for this session, so I downloaded the published client `@googleapis/calendar` 20.2.0 (Apache-2.0) from the npm registry into the scratch folder and read the scopes it documents per method. It was not installed, nothing was copied from it, and no dependency was added.
- For the spot-checks and the "fails without" runs I changed `sync.ts`, `link.ts`, `swap.ts`, `busy.ts` and the two connector files for a moment and put each back from a copy; `git status` shows only the intended changes.
- `autobuild/state.json` was already modified when I started; I did not touch it.

## Skipped

- The live calls to Google and Microsoft: no OAuth app or token exists in the build. They are the owner's existing items 12.TSCH2-1 and 12.TSCH2-2 of `docs/HUMAN_TODO.md` (`pnpm test:live schedule-google`, `pnpm test:live schedule-microsoft`). No new item.

No screen or UI part was built or left out by this step.

## For the chain session:

- TSCH2-07b-2, not repaired: in `finish` of `packages/server/src/schedule/book.ts`, when the confirm finds no hold row at all (not merely another state), write the hold again under the booking lock with the overlap check and, if that is refused, cancel the record and refuse the booking. `setHoldState` must tell "no row" from "wrong state" for that. A test needs a store that deletes the hold between the two transactions.
- TSCH2-07b-3, no repair needed for safety. To close it fully: one advisory lock per tenant, taken by `writeHold`, by the first bind of the schedule and by the swap, since a row that does not exist cannot be locked (`holds.ts`, `settings.ts`, `swap.ts`).
- The waiting sweep (TSCH, `packages/server/src/schedule/sweep.ts`, `apply`): stop the run when the settings lock finds no row, as `writeHold` and `followRecords` do. Same class of harm as TSCH2-08a-1.
- `docs/HUMAN_TODO.md` items 12.TSCH2-1 and 12.TSCH2-2 now name other scopes than before (F-3731). If the owner has already set up either OAuth app with the old list, the consent screen or app registration needs the new one.
- TSCH2-08b-2 and TSCH2-08b-3 of `autobuild/FINDINGS.md` are open observations for whoever plans the next work on the calendars; neither is a security finding.
- TSCH2S09's acceptance run: a calendar chosen and left unread for more than 120 seconds now blocks every time (F-3732). A scenario that chooses a calendar, waits that long without a sync and then expects free times would be refused.

Plan changes needed: none.
