STATUS: DONE

Nothing under tools/checks needs an entry: every check is green as it stands.

## Done when

1. **Each procedure by each kind of caller; ids of another workspace or site.** `pnpm test packages/server/test/procedures/site-entries.test.ts`: 18 cases pass. Admin, member without the grant, member who may not read the lead, one with the e-mail hidden, nobody signed in (401), support session, API key, portal user, `restricted` and `shut`, feature off, ids of another workspace and of nobody (`NOT_FOUND`; "not there" and "not allowed" give the same answer).
2. **Accept, discard and the job at once.** `packages/server/test/sites/entries/decide.test.ts`, 4 cases: 200 rounds over the real connections, the job stopped at each of its steps, among them between fixing and making the lead; a lead exactly where the entry was not discarded; `site_entry_in_work` from the fixing on. Beside S05's erasing and clearing: no lead, no deadlock, only `CONFLICT` or `NOT_FOUND`.
3. **An accepted entry tells the assigned person once**, 100 in 5 minutes are two notices, 100 doubtful ones a day are one and one more the next day: `packages/server/test/sites/entries/tell.test.ts`, 15 cases, with a given clock.
4. **The words stay inside.** Same file: marked values in every field; the real jobs `notifications.deliver` and `notifications.digest`, the push and the rows of `tenant.notifications` have none; `notifications.list` has them only for a reader with the grant now, not after an erasure or a discard; 10,000 characters, direction marks and HTML are shown cut and as text.
5. **The day's limit.** `packages/server/test/sites/entries/day.test.ts`, 6 cases through the real form route: everybody solves the sum and the administrators' notice is queued once; without script stored as suspect; nobody refused; only what was stored is counted; many at once read the limit once; a limit, count or telling that fails changes nothing for the sender. `tell.test.ts`: the notice comes beside the one of the morning.
6. **The two figures and the alert.** `packages/server-admin/test/fleet/site-rules.test.ts`, 5 cases: an entry without a binding gives the figures 1 and 1 and the condition; bound and worked off: 0 and 0 and no condition; another workspace has none; the alert opens, mails nobody and is resolved. The figures are read from `platform.usage_daily`, the table `usage.daily` shows; the page itself was not opened in a browser.
7. **The phone and two e-mails.** `packages/server/test/sites/entries/phone.test.ts`, 7 cases through the queue's runner. Taken out by hand, the rule in records.ts makes 3 of them fail and the one in match.ts 1; both were put back (folder compared with its copy).
8. **Commands.**
   - `node tools/checks/assistant-actions.mjs`: exit 0, "418 procedures have a row".
   - The test command of the brief was run in parts. procedures, billing-stage, isolation, sites, notifications, fleet, module-registry, jobs, permissions contract, tools/checks: 14,276 of 14,281 passed. The five failures were four cases in sites.test.ts, which did not know the group `entries`, and one of the isolation suite of jobs, where my own seeding fell in the five minutes of an earlier case. Both repaired; the two files with my new tests: 180 of 180. assistant, api-contract, isolation/procedures: 4,727 of 4,727. After moving the assistant rows to their own file, assistant, sites/entries and the procedures of sites again: 3,174 of 3,174.
   - Wider, for what names the changed files (apps, runtime, builder, blocks, permissions, i18n, server-admin lifecycle, auth and databases, and others): 46,101 of 46,102; the one counted the fleet rules (40, now 41), corrected, its file 18 of 18.
   - `pnpm kpi:k1 --gate`: exit 0, 0 leaks in 5,643 cases, 432 of 432 procedures, 95 of 95 jobs. `pnpm kpi:k2 --gate`: exit 0, 28,214 of 28,214.
   - `node tools/verify.mjs --only typecheck`, `lint` and `check`: each ok, run last. The 9 parts of the gate were not run as such.

Used: the caller's own record store and `tenantContext` of the request; the cursor of `email/log.ts`; `notifyAll` with `dedupeKey` and `tenantAdmins`; `countDoor` and `siteLimitsOf`; `platformApi().usage_add`; `defineAlertRule`; `defineOperation`; `phoneForms`, `personKeys` and `normalizeEmailKey`; `jobEvent` and `commitChange`. All specific to the platform, so no package was searched for and none was added; nothing was copied.

Deviations:
- Who is responsible for a lead is read with the rights of administrators (up to five are tried), not with `systemPolicy()`, so clause 6.1 and 6.2 of docs/contracts/permissions.md stay as they are. If that person is no member or may not read the lead, the administrators are told.
- The reader given to `openDetail` has `features`, `schema` and `policy` beside `db`, `grants` and `locale`; otherwise it could not hide a hidden field or know whether `sites.forms` is on.
- `sites.entries.discard` also queues `sites.entries.tell`, so the figures fall at once.
- People who share an entry wait together for the five minutes.
- New small files beside those named: `notice.ts` (the words in the notice) and `day.ts` (the day's limit) in packages/server/src/sites/entries.
- No case of S03 said the opposite of the new phone rule; none was changed.
- Counts and lists in existing tests follow the new parts: the namespaces in packages/i18n/test/i18n.test.ts, the number of fleet rules in packages/server-admin/test/fleet/alert-rules.test.ts (26) and packages/server-admin/test/lifecycle/alert-rules.test.ts (41).
- docs/ARCHITECTURE.md got two rows in section 10 (a test of the contract compares them) and docs/RUNBOOK.md the line of the alarm. `autobuild/kpi.json` was written by the KPI commands.

Refused: none

Other tracks' files:
- TWS1: packages/server/test/procedures/sites.test.ts, one pattern and its comment: that file's list is about `sites.*` and `siteImages.*` without `sites.entries.*`, whose cases (feature off, no grant, nobody signed in, each stage, every procedure known) are in site-entries.test.ts.
- TWS1: packages/server/test/isolation-inputs/sites.ts and types.ts (inputs of the five procedures), packages/server/test/isolation/world.ts (two entries per site).
- TWS7, TWS18: none.

Screens owed:

Nothing of it is coded by hand, so there is no `NOT FROM BLOCKS` line. It is placed when TBLK5 is in main:

- **The page "Enquiries"**, a standard page `site_entries`: a `list` with `source` the view `sites.entries` (columns: when, page, kind, name, e-mail, phone, state, doubtful; filters: site, state, doubtful; sorted by when), row actions `sites.acceptEntry` and `sites.discardEntry` (`runOperation`, the second with its question), a tap opens a drawer.
- **The drawer**: `summary` with `source` the view `sites.entry` (kind `one`): the answers, the state, the lead with `openPage`.
- **At the lead**: a panel through `registerRecordPanel` with `blockPanel`, in the block `module_panels`: a `list` with `source` the view `sites.entriesOfRecord`, params `typeId` and `recordId`.
- **The setting** `sites.binding`: the settings registry, drawn by `/settings/modules/sites`, later by the block `settings`. No table and no form of its own.
- **Registered by S04**: the operations `sites.acceptEntry` and `sites.discardEntry`, when main is merged. The views can be registered only from TBLK2 on, because the check wants their procedures `views.sites.*`; they stand on `sites.entries.list`, `.get` and `.forRecord`.
- **Until then** a company reads and decides by the notice (with what was sent), the lead itself, the assistant and the procedures. The page is not needed to go live; it is owed with TBLK2, TBLK3 and TBLK5 (NOTES.md).

For the chain session:
- The views `views.sites.*` cannot be registered before TBLK2; the two operations are registered.
- `site_entries_stuck` is not in `KNOWN_RULES` of apps/admin/src/routes/alerts/alerts-view.tsx, which is not of this step: the page shows the alert with its code and params too, and loses nothing. One line adds it.
- An entry that is not suspect and has no `error_code`, but whose job died for good, is not among those that wait: it is seen among the failed jobs of staff only.
- T12I: taking the visit off outcomes when a record is removed for good, see docs/DECISIONS.md.
- The change of who sees what in `notifications.list` and `sites.entries.*` is owed the independent review.
- One point for the track session, told in the final message.
