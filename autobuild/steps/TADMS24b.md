# TADMS24b · Closed accounts are looked at until they are gone

- Mark: after TADS, TADH. All of them must be in `origin/main`, and `main` merged into this branch, before this step starts. Read
  the lines "TADM: names that differ from the specs" in docs/DECISIONS.md first: the merged code wins over this brief.
- Requirements: Q41.1251, Q41.1253, Q41.1261. Print them in full: `node autobuild/steps/tadm-checks.mjs req Q41.1251 Q41.1253
  Q41.1261`.

## Outcome

The account of a tenant that is closed, deleted or forced out cannot spend again without being stopped and seen within a day, at
every platform, and a reading that fails is never taken for "nothing spent".

## Read

- the parts of autobuild/steps/TADM-contract.md this step needs, by `node autobuild/steps/tadm-checks.mjs part 1 2 4 6.23 6.24 6.25
  6.26 6.39 8`: these points win over the requirements
- with `req`: Q41.1251, Q41.1253, Q41.1261
- `packages/server/src/advertising/managed/{daily-check,door,leave,force,rules}.ts`;
  `packages/db/migrations/platform/4126_ads_closed_accounts.sql`
- `packages/server/src/cron.ts`; `packages/server/src/advertising/transport/managers-job.ts` (an entry for the whole installation)
- `packages/server/src/advertising/sync/` (how pages, figures and reports are read to their end)
- `packages/server/test/advertising/managed/sim/`

## Owns

- `packages/server/src/advertising/managed/watch.ts`
- `packages/server/test/advertising/managed/{watch,closed-tenant}.test.ts`
- `packages/server/src/cron.ts` (one entry), `packages/server/src/advertising/managed/locales/en.json` (the text of `close_by_hand`)

## Do not change

- `autobuild/` but for your report and `FINDINGS.md`; `docs/design/`, `docs/plan/`; what "Owns" does not name, unless it had to
  change and the report says so (`Also changed:`).

## Interfaces and what is settled

- `ads-closed-accounts`, an entry of `cron.ts`: the tenant id it is called with reaches no query, request or log line. From memory
  at once when nothing is due; `ads_watch_next`, the look, `ads_watch_note`, the next one while the budget lasts. Two processes
  never have one slot.
- `watch-rules.ts` is built (TADMS06b, part TADMS24a) and used unchanged: `nothingSeen`, then `nextStep`, send, `seenAfter` with the answer, until
  the step is `note`; `judge` says what `ads_watch_note` gets. All of point 24 stands there; this step sends, keeps `WatchSeen` in the
  cursor and calls. What was not sent, was lost or has no wire goes in as `{ ok: false, error: null }`. `wait`: Microsoft's report, at least
  2 minutes between two polls.
- **`alarm_wrong_account`** is put for `note.wrongAccount`, and by this step itself when `sendForSlot` answers `not_sent` with
  `wrong_account`: `seenAfter` does not hear of that.
- The address of Microsoft's report lies in `WatchSeen`, so in the cursor: in no log line. At Microsoft `sendForSlot` needs the slot's parent.
- It reads and writes slots by the functions of TADMS05c only: no tenant row, no `getTenantDb`, no `commitChange`. A test reads the
  imports.
- What was read of one account over several runs (a page, Microsoft's report) is kept in the platform's cursor by slot id and
  forgotten after 24 hours: the reading then counts as failed.
- `ads_watch_note` gets parent, currency and zone as `getAccount` answered them (at Microsoft the parent from the daily list): a
  slot can lack them. Without a currency no amount can be read: the reading is not whole.
- A removal, pause, cap or closing without a certain answer is not repeated in this run; the next look reads first.
- `ads_watch_note` says when an account is due again: after an hour while something still runs or the reading was not whole, else after 20
  hours, also when it was only capped.
- No wire, or a wire without one of the operations: "not read". Never a cap where contract point 23 has none.
- The text of `close_by_hand` says for each platform what a person does there, and for `spending` and `unread` why it is asked
  again. At Google: the account may go to the customer with its figures; end the link to our manager last.

## Done when

- `closed-tenant.test.ts`, **on the simulator at each of the five platforms**, for each way to `closed` (leaving, `tenants.close`,
  `force`, billing, deletion) and with no other tenant left on the platform: a paused campaign is switched on at the platform, and a
  new one is made there. After the next look none runs; what was spent stands in `new_minor` and one task with its count; at Meta
  spending stops at the cap although the look is held up; at Google and Microsoft the same test shows that it goes on until the
  look, and says so in its name
- `the look needs no paying customer` (contract section 6, point 39; through the cron route): every tenant left is `shut`: the
  closed accounts are looked at and stopped
- `watch.test.ts`: figures that break off, a list that ends early, a refused token, a sealed platform, a report that is never ready:
  `failed_since`, no whole reading, the task after 48 hours; killed between a removal and its note; an account that leaves the list
  for a day; LinkedIn on day 34 and 35, by the registration of the start (TADMS09)
  and not one of the test; TikTok after `force` on day 29 and 30; a tenant that billing closed: paused until day 30,
  removed then; the closed account of a tenant that is open, while its account on another platform goes on
- `watch-rules.test.ts` passes unchanged
- requests a day for one quiet account are counted: Google and Meta 3; Microsoft 5, and one for each further poll; TikTok 4, from day 31 5;
  LinkedIn 3, from day 32 4
- `attacks --step TADMS24b` passes
- the plan's commands for this step pass: `node autobuild/steps/tadm-checks.mjs needs tads tadh`, `node
  autobuild/steps/tadm-checks.mjs contract`, `node autobuild/steps/tadm-checks.mjs tests
  packages/server/test/advertising/managed/watch.test.ts packages/server/test/advertising/managed/watch-rules.test.ts
  packages/server/test/advertising/managed/closed-tenant.test.ts`, `node autobuild/steps/tadm-checks.mjs attacks --step TADMS24b`,
  `pnpm kpi:k1 --gate`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tadm-checks.mjs scope TADMS24b`
  exit 0; last, **builder only**, `node autobuild/steps/tadm-checks.mjs save TADMS24b` (the full `pnpm verify`, contract section 1)
  ends with exit 0, and the report has its line `Verify: exit 0 in <s> s` and the lines `Rule 14:`, `Provides:`

## Out of scope

- The alert rule on `ads_closed_accounts()` (TADO); the size (TADMS30a); the histories (TADMS29b).

## Review

By an agent that did not see the work, on Opus at high effort. Let a closed tenant's account spend without staff hearing of it: by a
failing read, a lying list, a day's border, a late figure, a tenant that comes back. A reviewer does not run the full `pnpm verify`
(contract section 1).

## From steps that were built before

- TADMS04 (review): `ads_slot_take` answers `taken` for a `used` place whose `closed_at` the look has set (a tenant closed by billing and brought back by hand); that account is closed, so the caller must not treat it as open.
- TADMS05b: `ads_look_note` clears `ended_at` of every listed account. If a platform goes on listing accounts that we closed, a look that ended by `close_ok_at` starts again each day.
- TADMS05c: pass null for `running` when the list did not come whole, and for `newDays` when there are no figures. Days that are passed count even when `ok` is false. The database does not check that a day is after closing.
- TADMS05c: when a closing was accepted and spending is seen afterwards, the look ends by `close_ok_at` only after another accepted closing. Send it again when the account is still usable.
- The chain session, from TADH: what the door gives stands in autobuild/archive/TADH/reports/TADHS17.md, section "For the chain session"; the table to copy for a call through the door is packages/server/test/advertising/transport/door.test.ts. TADH-F8: `feature_off` as the answer to a pause means "not stopped" (a token that ran out, a plan without advertising). A stop pauses campaigns, ad sets or ads, never a Google keyword or a Microsoft insertion order.
- TADMS05c (review): `watch_from` is counted in UTC until the slot has a zone. When the look learns the zone, count the day again before reading: east of UTC the closing day itself could otherwise be booked as spending after closing, and `new_minor` never goes down.
- TADMS05c (review): pass null for a currency, zone, parent or cap that a slot cannot have; the whole note is refused otherwise.
- TADMS05c: a currency, zone, parent, cap or number that a slot cannot have refuses the whole note, also where the slot has a value already: pass null for what the platform answered in another form.
- TADMS24a: a TikTok account that leaving closed has no `close_ok_at` in its slot and, being not usable, is not closed again: its look ends only when the platform no longer knows it.
