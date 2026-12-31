# TUI19 · Looking after customers as staff: health, alerts, upgrades in waves, restoring one customer, the staff's own workspace app

Part 59 (missing screens). Branch `claude/final-build-tui19`, planned on commit 89bf35750 on 23 December 2026 and changed after three reviews the same day (`autobuild/PLAN_REVIEW.md`). Requirement numbers: **QU19.n**.
Words: **staff** work in the staff console (`apps/admin`); a **customer** is a tenant; **waves** are what the code calls a rollout; **take back** is `rollouts.rollback`;
the **staff workspace** is the workspace of tenant number one, served at its own address by an app of its own.

Order of the sources: `docs/REQUIREMENTS.md` section 23, the mock-ups of `autobuild/designs/vanyre` (boards 27, 13, 19, 24, 25, 26), `docs/design/part-59-screens-first-cut.md`
(TUI19, TUI22, defaults 2 and 9), the rows T11D, T11E, T19W (four) and TRST1 of `autobuild/UI_DEFERRED.md`, `docs/design/part-11.md` 4.4 and 4.5, `part-19.md` 2.35 to 2.38 and 4.5, `part-38.md` 2.13 and 3.3.

## 1. What stands, and is extended

All server work is in main. Nothing here is built a second time.

| Area | Stands (verified in the code) | This track adds |
| --- | --- | --- |
| Procedures | `fleet.overview/health`, `alerts.list/acknowledge`, `isolation.checks/run`, `rollouts.*` (9), `changeSets.*` (5), `tenantRestore.*` (5), `tenants.list` with `health` in and out: contract `packages/api-contract-admin/src/contract.ts`, handlers `packages/server-admin/src/procedures/{fleet,rollouts,change-sets,tenant-restore,tenants}.ts` | their screens; no procedure |
| Staff console | `apps/admin/src/router.tsx` (every page a static import, no lazy one), `views/shell.tsx` (entries by permission), `views/tenants/{list,detail}.tsx` (seven tabs, the open tab only in memory), `routes/upgrades/page.tsx` (one after the other), `routes/operations` | four pages, two tabs, one strip, one column |
| `packages/blocks-staff` | an empty `registerStaffBlocks`, the marker; may import `@erp/blocks` only | shared parts of the staff pages; the entry `./workspace` with its first block |
| Alert mail | links to `<console>/alerts?id=<alert id>` (`packages/server-admin/src/fleet/alerts.ts:595`); today this answers "not found" | the page behind it |
| Staff workspace host | `createApp({ routes, workspace: { host, tenantHost } })` (`packages/server/src/middleware/workspace.ts`), sessions, isolation case 11 (`packages/server/test/isolation/workspace.test.ts`) | the app that uses it |
| Client app | `apps/client/src/main.tsx` starts it; the registry is a module constant of `views/shell.tsx`; no entry for another app | the entry `@erp/client/app` |

## 2. Requirements

### Staff console

**QU19.1 Alerts.** Route `/alerts?state=&severity=&id=`. Seen with `fleet.read`, acted on with `alerts.manage`.
- Calls `alerts.list` (`limit` 50, "Load more"), `alerts.acknowledge`, `isolation.checks` (`limit` 10), `isolation.run`; for names, only with `tenants.read`: `tenants.list({ health: 'bad', limit: 100 })` once when the list has an alert about a customer, and `tenants.get` for the customer of an alert that is opened and has no name yet (a resolved alert is about a customer who is no longer `bad`).
- Open alerts first. Filters as pills: open, resolved, all; severity. A row: severity (word and colour), title, what it is about, first and last seen, acknowledged by whom. A row opens to the server's text (`title`, `body` as they come) and one link to the place that settles it: customer's health, waves, Operations, Service credits.
  A customer without a known name is "Open the customer", never a bare id. A link the reader may not follow (waves without `upgrades.run`, Operations without `jobs.read`, Service credits without `credits.read`) is a sentence that says who can, not a link.
- "Acknowledge" says that somebody looks after it; the alert stays open until its cause is gone. `alert_resolved`: said, and the list is read again. Who it was: "you" for the reader, the name from `staffUsers.list` for a reader with `staff.manage`, else "a colleague". **This rule for the name of a staff member holds on every screen of the track** (`createdBy` of waves and change sets, `requestedBy` of a restore).
- `?id=`: the alert of the mail is opened and gets the focus; it is looked for in the open alerts, then in all, at most five pages of 100; not found is said.
- "Run the isolation check now" asks once more and says what it does (reads the rules of every database, changes nothing at a customer). It shows the time taken, databases and defects. `isolation_running` is said in words. The last ten checks are listed below.
- The list is read again every 60 s while the page is open.

**QU19.2 The health tab of a customer.** `/tenants/$tenantId?tab=health&days=30|90`, for `fleet.read`. Calls `fleet.health`, and `jobs.failures({ tenantId, state: 'open', limit: 5 })` for `jobs.read`.
- State in words with its reasons (value and limit from the server), when it was measured, last active day; figures: calls, errors, mails, AI tokens, records, seats, storage, open failed jobs, configuration version.
- For every metric that the series holds a small chart with a table of the same numbers behind "Show as a table"; 30 or 90 days in the address. Names from the catalog; an unknown metric shows its key.
- Open failed jobs with a link to `/operations`. No snapshot yet: "Not measured yet", never a zero. A closed customer shows its last snapshot and says so.

**QU19.3 Health in the customer list, figures on the start page.** The start page stays the customer list (`/` leads to `/tenants`) for every role.
- A strip above the list for `fleet.read`: customers well, to watch, in trouble, not measured; open alerts by severity; age of the oldest measurement; last isolation check. All from **one** call of `fleet.overview`, which counts stored rows of the platform's own tables. A figure is a link that sets the filter or opens `/alerts`. The strip loads beside the list, never before it, and an error of it leaves the list as it is.
- Column "Health" and filter `health=ok|watch|bad` through the input and output that `tenants.list` has.

**QU19.4 Upgrades in waves: list, create, preview report.** Routes `/upgrades/waves` and `/upgrades/waves/$rolloutId`, `upgrades.run`.
- Calls `rollouts.list/create/get/targets` (`upgrades.run`), and beside them `templates.list`, `templates.versions` (`templates.read`), `tenants.plans`, `tenants.list` (`tenants.read`). Staff roles can be edited, so each second permission can be missing: without `templates.read` the template is shown by its id and nothing can be created; without `tenants.read` the form has no choice of plans, regions and customers and creates for everybody.
  Each time one line says why, and no call is made that would be refused.
- List: template and version, state, customers, wave now, who and when; filter by state in the address.
- "New upgrade in waves" (drawer, board 25): template, version (newest first), for whom (everybody on an older version, some plans, some regions, chosen customers; and who is left out), sizes of the waves (up to 10, default 10, 50, 250; everybody left over makes one last wave), minutes to watch after each wave (0 to 1,440, default 30), failures allowed in a wave (default 0), errors that stop it (default 5), note (up to 500). The form can be opened filled in: `?new=1&template=&version=`.
  No procedure lists the regions: a region is typed, and beside each stands how many customers it has, from the `total` of `tenants.list({ region, limit: 1 })`. A region with none is refused in the form, so a mistyped one never makes an empty upgrade.
- Creating only plans: "Nothing changes at a customer before you start." `rollout_open` names and links the open one. `VALIDATION` is shown at its field.
- Preview report: counts per state, waves with their sizes (wave 0 is the staff's own workspace), targets filtered by state and wave: customer, wave, from version, what is added, changed, removed, kept, merged, and in words why a customer is left out, cannot be upgraded or failed: `at_target` "Already has this version or a newer one", `not_active` "The workspace is not active", every issue at its place, and for a failed customer `errorCode` in words with `errorMessage` below it. A code without words is shown as it is.
  Failed customers are not tried again by the waves; the report says so and links to "Upgrades" for a single one.
  While `planning` the screen says how many are looked at so far; it knows no total and shows none. `empty` says that nobody needs this version.

**QU19.5 Upgrades in waves: start, pause, resume, cancel, take back.** On the page of QU19.4. Calls `rollouts.start/pause/resume/cancel/rollback`.
- Each action opens a confirmation that names template, version, how many customers and the first ten by name with "and N more" (from `rollouts.targets`). `pause` asks for a reason (the only one of the five that takes one; the server keeps 200 characters, the field allows 200, and refuses exactly `wave_failures`, `job_failures` and `errors`, the server's own words).
- Resuming after a check stopped the waves says in words what the check found, that going on accepts it and that this wave is not checked again. What can be said later follows from the answer alone: `gate.ok === false` at a wave and the upgrade no longer `paused` at that wave means "Went on although the check failed"; who did it is not in the answer and is not shown. Cancel says what stays: customers already upgraded keep the new version until taken back.
- Take back: all, one wave (wave 0 too), or chosen customers. **Every customer is asked for once, by id.** The server takes the first 100 `applied` ones by id, and a refused one stays `applied`: a loop on `left` would meet the same refusals again and could end before the rest was tried, and `wave: 0` is refused by the server.
  So the page first reads every matching `applied` id from `rollouts.targets` (state, wave, all pages), then calls `rollouts.rollback({ rolloutId, tenantIds })` with at most 100 ids at a time, each id in exactly one call, one call after another. It shows done of all as calls return, the server's sums, and every refused customer once with the reason in words.
  `rollout_busy` waits and repeats that same call three times, 10 s apart, then stops and says what is left. Closing the page stops after the call under way; what is left is read again from the server and can be taken back later.
  Offered while not `running` and at least one target is `applied`; `rollout_running` and `rollout_busy` are said in words.
- Progress by phase (QU19.11): planning, ready, each wave with applied of size, failed, the time it is watched until, what the gate said, done. Read every 5 s while the state is open, from the server alone; it survives a reload. The server works in ticks of about 30 s, and the page says so instead of moving a bar.
- Someone else's action in between (`not_ready`, `not_running`, `not_paused`, `not_open`): said, and the newest state is shown.

**QU19.6 Change sets.** Routes `/upgrades/change-sets` and `/upgrades/change-sets/$changeSetId`. Seen with `templates.read`, made and applied with `templates.write`. Calls `changeSets.create/list/get/preview/apply`, `templates.list`.
- Create: a name and 1 to 200 operations, pasted as JSON or built one at a time (add, change, remove; kind, key, id, body; `restore` is not offered and refused when pasted, because the server restores only what overrides a layer below and a template has none: review of S07). What was pasted and built is one list that can be read, reordered and removed from. A new object's id comes from `newId()`. The form checks the shape with `draftOpSchema` of the contract and shows the server's issues at the operation.
- Preview for chosen templates (at most 50 at once): fits or not, open draft, base version, added, changed, removed, issues in words.
- Apply asks once more, names the templates, and says: "This publishes a new version of these templates. No customer changes until you start the waves." It is offered only for templates of the shown preview. Per template the result: new version, skipped because a draft is open, already applied, failed with issues.
- A template that the preview answers with `no_published_version` cannot be applied to here (the runbook's rule).
- Per new version one button "Start waves with version N" for `upgrades.run`: it opens the filled-in form of QU19.4 and starts nothing.

**QU19.7 Restore a customer to a past moment: choose, preview, report.** `/tenants/$tenantId?tab=restore&run=`, seen with `tenants.read`, done with `tenants.restore` (owner). Calls `overrides.get/setFeature`, `tenantRestore.preview/get/list`.
- While the customer's feature `tenant_restore` is off the tab shows what a restore is, the part "Restoring is switched off" below, and "Allow restoring for this customer" (`overrides.setFeature`, `plans.write`) with a confirmation that names the customer. The same place takes it back, with a guard, because a run whose feature is switched off can no longer be read or cancelled and one past its swap is not finished by the job (`packages/server-admin/src/jobs/tenant-restore.ts:72`):
  - Before "Stop allowing" is offered, and once more right before it is sent, `tenantRestore.list({ tenantId, limit: 1 })` is read. While the newest run is in any state but `done`, `failed` or `cancelled` (so `needs_command` too), or that read fails, the switch is not offered; one sentence says why, with a link to the run.
  - The confirmation names the customer and says: "While restoring is switched off, past restores, their reports and the way to undo them cannot be read. Nothing is deleted."
  - The server itself does not refuse, and the customer's plan tab (TUI08) can switch every feature off: section 9 names this for the chain session.
- **Restoring is switched off, and a run may exist.** `tenantRestore.get`, `list` and `cancel` then answer `FORBIDDEN` `feature_off`; that is said in plain words and never looks like an empty list. The words "no restores" stand nowhere while the feature is off. First sentence, always: "Restoring is switched off for this customer. Past restores, their reports and the way to undo them cannot be read until it is switched on again. Nothing is deleted."
  - *While the page is open:* when a read answers `feature_off`, the last answer of the server stays, with its phases, as `stale`: "This is the last state the server gave, read at 14:03:12 UTC. Restoring was switched off since; whether the restore goes on cannot be read here." Reading again and Cancel stop.
  - *After a reload:* one source is left, the customer's audit log. With `audit.read` (owner and support have it) the tab reads `audit.list({ tenantId, filter: { objectKind: 'tenant_restore_run' }, limit: 50 })` once per opening, never again by itself, and shows per run (`objectId`) its last entry, newest run first, under "From the customer's audit log": `tenant.restore.requested` "Asked for. How far it got cannot be read here.", `.previewed` "The preview was finished. Nothing was changed.", `.applied` "The data was exchanged. Whether the rest was finished cannot be read here.", `.failed` "It failed. The reason cannot be read here.", `.cancelled` "Cancelled. Nothing was changed.", with time and who (rule of QU19.1).
    The opened `?run=` stands first. No entry: "The customer's audit log names none." More than 50 entries: "Older ones are in the tab Audit log", as a link.
  - Without `audit.read`, or when that read fails: the first sentence, and "What was last known can be read by staff who may read the audit log." or "The audit log could not be read" with "Try again". Never an empty table.
  - Reading the audit log writes one row `staff_access.audit_read` into the customer's log, as the tab "Audit log" does. So it is read only while the feature is off, and not on focus or by a timer.
- A date and a time in the reader's own zone with the UTC time beside it (`@erp/scheduling`: `wallClockInstant`, `localMoment`; a time that the change to summer time skips is refused in words, one that happens twice is the earlier one, and the UTC time shows which); a reason of 3 to 500 characters; "Show what would change". Confirmation names the customer; a preview changes nothing at the customer.
- The report in plain words, only counts and ids as the server sends them: rows per table that go, come back and stay (grouped, tables with nothing last and folded); records per record type; events set aside; people who lose access, whose role goes down, whose access is not brought back, invitations, sessions ended, with names from the customer's member list (`tenants.get`) and "a former member" for others; missing files; changes of the database since then; refusals.
  Names of record types come from `tenantConfig.draftGet` for a reader with `config.edit`, else the short id.
- Every refusal in words at its field: `at_in_future`, `at_too_old`, `invalid_time`, `reason_length`, `source_unavailable`, `run_open` (with a link to that run), `feature_off`.

**QU19.8 Restore: start, progress, cancel, past runs.** Same tab. Calls `tenantRestore.start/cancel/get/list`.
- Start is offered from a finished preview of the last 24 hours: the customer's name, the moment in both zones, the subdomain typed, "give removed people their access back" (`restoreRemovedAccess`), "I have read who loses or gets access" (`confirmAccessChanges`, needed when the server says so). `preview_required`, `preview_expired`, `subdomain_mismatch`, `access_review_required` are said at their field.
- Progress by phase (QU19.11) with the server's own states; read every 3 s while the run is open; it survives a reload through `?run=`. `needs_command` says that the platform's operator finishes the run with `pnpm tenant:restore`, and how.
- Cancel is offered before the swap only, asks once more with the customer's name, and shows what the server answered: "Cancelled. Nothing was changed at the customer." `not_cancellable`: "It is too late: the data is being exchanged", and the state is read again.
- A failed run says why: `errorCode` in words, also with its id part (`changed_since:records`), an unknown code as it is. The words stand in the brief of TUI19S09.
- Past runs: when, to which moment, preview or real, state. Who asked is in the opened run only (`tenantRestore.get`), by the rule of QU19.1. Opening one shows its report and, for a real run, the undo point ("Restore to this moment to undo it") that fills the form.

**QU19.21 The catalogue of businesses** (part 39, TLFC; added 24 December 2026, after TLFC came into main). Route `/catalogue?part=`, menu entry "Business catalogue". Seen with `advertising.read`, changed with `advertising.manage`. Calls `finder.catalogue.list/activate`, `finder.changes.list/undo`, `finder.removals.list/add`; the comments of `packages/api-contract-admin/src/finder.ts` are its rules. Everything here holds for every customer at once and every question says so. Putting a release into use sends the `content` that was looked at. A business is "hidden now" only when the server answers `inUse: true`; `false` and null say that nothing was hidden or that nobody looked. The alert `finder_canary_missing` brings its own words. Step S10c.

**QU19.22 Payment alerts to the end** (chain D, 25 December 2026). On `/alerts`: the four billing rules of TUI08 with a sentence per state and reason of what happened and what to do (money is never returned by itself); "Close with a note" (`alerts.resolve`) where the server says `resolvable`, else why a person cannot close it; tabs for open and closed ones; links to the workspace and the sign-up; the count of open alerts beside the menu entry, from `fleet.overview`. A rule nobody knows is shown by its code and params, never dropped. Step S14b.

### The staff's own workspace app

**QU19.9 The client app as an entry, and the first staff block.**
- `@erp/client/app` exports `mountClientApp({ root, register?, kind? })`. `apps/client/src/main.tsx` calls it and behaves as before. `register(registry)` adds block types to the app's one registry before the first render. `kind: 'workspace'` registers no service worker, and the sign-in page then shows one sentence more (design part 19, 2.36; the rest of row 161): "Sign in here with the code we email you. Passkeys and Google or Microsoft sign-in work at your workspace's own address."
- `@erp/blocks-staff/workspace` exports `registerWorkspaceBlocks(registry)` and `STAFF_WORKSPACE_MARKER` = `STAFF_WORKSPACE::blocks-staff::7f3a`; it imports neither the marker nor anything else of the console entry. The console's `registerStaffBlocks` calls `registerWorkspaceBlocks` too.
- Block `staffws.note` (feature `staff`, which exists and which no plan has): settings `markdown` (at most 5,000 characters, `x-widget: markdown`) and `tone` (`info`, `warning`); drawn with the Markdown elements of the `text` block; a `print`; texts in the namespace `staffws`. It reads no data.

**QU19.10 The app and the check of what it may contain.** `apps/workspace` (`@erp/workspace`), section 5. `pnpm check:markers` builds it too and fails when a `STAFF_ONLY::` marker is in `apps/workspace/dist`, when a `STAFF_WORKSPACE::` marker is in `apps/client/dist`, and when `STAFF_WORKSPACE::blocks-staff::7f3a` is **not** in `apps/workspace/dist` (else the check would prove nothing), when `apps/workspace/src` holds any file but `main.tsx`, `index.ts` and `marker.ts`, so that the app cannot grow staff code of its own. `check:deploy-build` fails when the app's server function holds a file of one of the four staff packages.
`pnpm dev:workspace` runs it at `work.localhost:5175` with its API on 3005.

**QU19.12 The staff workspace in the browser.** Tenant one's admin signs in at the workspace host, finds "Note for the team" in the builder's palette, places, publishes and sees it; the same page in the client app shows the placeholder of an unknown block; the host of another customer answers 404 there. The sign-in page shows its sentence, and the client app's sign-in page does not.

### For all

**QU19.11 One progress by phase.** `PhaseProgress` of `@erp/blocks-staff` (section 4), used by waves and restore and later by TUI20 (moves). It shows what the server reported and nothing else: no percentage, no estimate, no moving bar.

**QU19.13 States.** Every page and tab has: loading (named, `role="status"`), empty (what it is for, and the main action when the reader may do it), error with "Try again", no permission (the pattern of `/credits`), read only (the actions are absent, and one line says who may do them). Proven in component tests.

**QU19.14 Phone, keyboard, screen reader.** At 390 px no sideways scrolling of the page; tables become row cards or scroll in their own box; controls at least 44 px high; drawers full width. Everything works from the keyboard; dialogs and drawers take and return the focus; results through `role="status"`, refusals through `role="alert"` tied to their field; state is never told by colour alone. No serious or critical finding, desktop and phone, English and `ar-XB`: every screen, the read-only ones too, is read at least twice in the suite (desktop in English, phone in `ar-XB`), and in all four combinations by the gates of S10b and S14 (section 8).

**QU19.15 Texts, tokens, one place.** Built-in text from the catalog under the step's own object (section 7), logical directions, colours from tokens. The menu entries of this track stand in `apps/admin/src/views/care/nav.ts`, its routes in `views/care/routes.tsx`, its page head with the one main button in `views/page-parts.tsx`, TUI08's file.

**QU19.16 Safety.** No screen works out a right: it shows what `staff.me` and the answers say, and the server refuses. Nothing is done by opening a page or an address. Every change goes through the existing procedures with their audit rows.
**These ask first, with the customer's or the template's name:** start, pause, resume, cancel and take back of waves; apply of a change set; the restore switch, preview, start and cancel; and, without a name, the isolation check. Creating a plan of waves or a change set is a form with its own button and changes no customer. **The one exception is "Acknowledge"**: it changes nothing at a customer and is not asked twice.
 Staff code stays in the four staff packages; no client file imports it; no customer bundle holds it. No feature key, migration, permission or frozen contract is added or changed.

**QU19.17 Budgets.** Browser time and first load, section 8. **QU19.18 Pictures** of every screen in its main states, desktop and phone. **QU19.19 Documents** follow the code.

**QU19.20 Ready to become blocks.** Each page is a thin container (`page.tsx`: queries, changes, address) and a view (`*-view.tsx`) that gets data, callbacks and link targets by props and imports neither the staff API nor the router, the query library or oRPC. No framework: ordinary props. One view per block name that `docs/design/part-19.md` 4.4 gives TUI22:

| View | Block of TUI22 | Step |
| --- | --- | --- |
| `routes/alerts/alerts-view.tsx` | `console.alerts` | S02b |
| `views/care/health/health-view.tsx` | `console.tenantHealth` | S03 |
| `views/care/figures/figures-view.tsx` | `console.fleetHealth` | S04 |
| `routes/waves/waves-view.tsx` | `console.rollouts` | S05a |
| `routes/waves/wave/wave-view.tsx` | `console.rollout` | S05b, S06 |
| `routes/change-sets/change-sets-view.tsx` | `console.changeSets` | S07 |
| `views/care/restore/restore-view.tsx` | `console.tenantRestore` (new name; the design has none) | S08, S09 |

`node autobuild/steps/tui19-checks.mjs views <folder>` proves it, helpers included. A link in a view is an ordinary `<a href>` with `onNavigate(href)`, as the shell's `AppShell` does it, so it opens without a reload and TUI22 can give other targets.

## 3. Screens in short

| # | Screen | Address | Sees, does | Component tests in `apps/admin/test` | Browser and scan in `e2e/a11y` |
| --- | --- | --- | --- | --- | --- |
| 1 | Alerts | `/alerts` | `fleet.read`, `alerts.manage` | `alerts.test.tsx` | `staff-care.spec.ts` (S02b) |
| 2 | Health of a customer | `/tenants/$tenantId?tab=health` | `fleet.read`, `jobs.read` | `tenant-health.test.tsx` | `staff-care.spec.ts` (S10b) |
| 3 | Customer list with health and figures | `/tenants` | `tenants.read`, `fleet.read` | `tenants-health.test.tsx` | `staff-care.spec.ts` (S10b) |
| 4 | Upgrades in waves: list, create | `/upgrades/waves` | `upgrades.run` | `waves.test.tsx` | `staff-care.spec.ts` (S10a) |
| 5 | One upgrade in waves: report, control, progress | `/upgrades/waves/$rolloutId` | `upgrades.run` | `wave.test.tsx`, `waves-control.test.tsx` | `staff-care.spec.ts` (S10a) |
| 6 | Change sets | `/upgrades/change-sets`, `/upgrades/change-sets/$changeSetId` | `templates.read`, `templates.write`, `upgrades.run` | `change-sets.test.tsx` | `staff-care.spec.ts` (S10a) |
| 7 | Restore: allow, choose, preview, report | `/tenants/$tenantId?tab=restore` | `tenants.read`, `tenants.restore`, `plans.write` | `tenant-restore.test.tsx` | `staff-care.spec.ts` (S10b) |
| 8 | Restore: start, progress, cancel, past runs | same, `&run=` | same | `tenant-restore-run.test.tsx` | `staff-care.spec.ts` (S10b) |
| 9 | The staff workspace, its sign-in page and `staffws.note` | `work.<domain>` | members of tenant one | `apps/client/test/app-entry.test.tsx`, `packages/blocks-staff/test/workspace` | `workspace.spec.ts` (S14) |

The states of QU19.13 and every refusal are proven in component tests with one faked staff API, `apps/admin/test/care-support.tsx`; the browser walks one real path through all of them and scans each (section 8).
The browser specs stand in `e2e/a11y/`, so one journey is the browser test **and** joins `pnpm test:a11y`, without a second sign-in elsewhere.

Who gets what today (`packages/api-contract-admin/src/roles.ts`): owner all; support `tenants.read`, `templates.read`, `jobs.read`, `fleet.read`, `alerts.manage`, and **not** `upgrades.run`, `templates.write`, `tenants.restore`, `plans.write`. So support sees alerts, health and change sets, reads past restores, and sees no waves. Roles can be edited (`staffRoles.save`), so no page takes one permission as proof of another.

## 4. The shared parts

**`PhaseProgress`**, `packages/blocks-staff/src/progress/phase-progress.tsx`, exported by `@erp/blocks-staff/progress`, test `packages/blocks-staff/test/progress/phase-progress.test.tsx` (its header is the documentation). Built by TUI19S01, used by TUI19S06, TUI19S09 and by TUI20.

```ts
export type PhaseState = 'waiting' | 'current' | 'done' | 'failed' | 'stopped' | 'skipped';
export interface Phase {
  key: string;                       // the server's own word, also data-phase
  label: string;                     // already translated
  state: PhaseState;
  detail?: string;                   // one sentence, already translated
  count?: { done: number; total: number; failed?: number }; // only when the server sent both numbers
  at?: string | null;                // ISO time the server gave for this phase
}
export interface PhaseProgressProps {
  title: string;                     // names the list for screen readers
  phases: readonly Phase[];
  status: { tone: 'running' | 'waiting' | 'done' | 'failed' | 'cancelled'; text: string };
  readAt: string | null;             // when the shown answer came from the server
  stale?: boolean;                   // the last read failed: the old answer stays, and this is said
}
```

An ordered list with `aria-current="step"` on the current phase; the state of a phase is an icon **and** a word; `status.text` stands in one `role="status"` and is announced only when it changes, not at every read. No fetching, no timer, no percentage. `readAt` is shown as "Read at 14:03:12 UTC".

**Other parts of `packages/blocks-staff`** (props only, no fetching): from `@erp/blocks-staff/parts` `HealthBadge({ state })` and `FigureStrip({ label, figures, onNavigate })`; from `@erp/blocks-staff/chart` `MetricChart({ label, points })` with its table. The main entry `@erp/blocks-staff` exports none of them, because `apps/admin/src/blocks.ts` imports it at the start: what it exports would come with the first load. The package gets `"sideEffects": false`.
They are components, not registered block types: block types of the console read data through hooks that TUI22 builds first (`useHostQuery`, `useHostMutation`).
`MetricChart` follows the private `Chart` of `views/tenants/usage.tsx`, a file TUI08 owns; the two are one drawing twice until TUI22 lifts that tab (S16 names it for TUI22).

**Parts of the pages: TUI08's, used here.** Commit 442d25f13 holds `apps/admin/src/views/page-parts.tsx` with its test and `admin.pageParts`, the test helpers `apps/admin/test/staff-page.tsx`, and `e2e/plan-pages.ts`. It is merged into this branch before S02a. No step writes, copies or rebuilds them.

| Export of `page-parts.tsx` | Props |
| --- | --- |
| `StaffPage` | `title, intro, action?: { label, onSelect }, permission, said?, children`; asks `staff.me` itself, without the permission it says so and draws no children |
| `PageState` | `query, loading, failed, empty?: (data) => { title, text, action? } \| null, children: (data) => node` |
| `EmptyBox`, `TableBox` | `title, text, action?`; `label, children` |
| `FormDrawer` | `open, title, onSubmit, onClose, dirty, busy, problem?, readOnly?, children` |
| `ConfirmDialog` | `open, title, text, confirm, cancel?, reason?` (the label; 1 to 500 characters)`, busy?, problem?, onConfirm(reason), onClose` |
| `Field`, `ChoiceRow` | `id, label, required?, help?, error?, children: (control) => node`; `control, children` |
| functions | `useMay(permission)`, `issueText(ns, error)`, `issueKeys`, `conflictReason`, `changedFields`, `mergeNewest`, `REASON_MAX` |

`e2e/plan-pages.ts`: `scanEverywhere(page, label)`, `scanPhone(page, label)`, `scanOpen(page, label)`. Its phone readings also fail for sideways scrolling and for a control under 44 px in `main` or a dialog. It has never run; S02b is its first proof. TUI08 will still make its scan faster and add `sizePhone` and `accessProblems`; the names above stay, and S02b uses the new ones if they are in the tree.

- **They are changed only by adding, and only when a step proves the need**; the step names the change under "For the chain session". Known needs: `ConfirmDialog` with `children?`, `confirmDisabled?`, `destructive?` and the export of `TOUCH` (S02a), `scanTwice` (S02b: `scanOpen` waits for an open dialog, and most pages have none).
- **They had no independent review and no full verify when they were merged.** S02a's reviewer reads them too and reports problems, without rewriting.
- What this track adds of its own: `ConfirmCare` in `apps/admin/src/views/care/confirm.tsx`, a thin wrapper that draws subject, up to ten names, "and N more" and a reason with its own bounds inside `ConfirmDialog` (props in S02a's brief); and `apps/admin/test/care-support.tsx`, the faked staff API and the page by its address on top of `staff-page.tsx`.

## 5. The staff workspace app

**Where: `apps/workspace`, a hosting project of its own** (design part 19, 2.35 and 2.37). Reasons: the client project may not hold a staff block in its files, not even hidden; the console project serves the control plane and may not serve a tenant's app. `CLAUDE.md`'s "staff-only code in the four staff packages only" holds: `apps/workspace` contains no staff-only code, it puts together the client app and `@erp/blocks-staff/workspace`; every staff block stays in `packages/blocks-staff`. The check of QU19.10 proves both sides.

- `package.json` (`@erp/workspace`), `index.html` (no manifest link), `tsconfig.json`, `vite.config.ts` (its `define`s as the client's, `__SERVICE_WORKER__` false, no PWA plugin; the catalogs by the client's own plugin: it imports `../client/vite.config.ts`, calls it and takes the plugin named `erp-locales`, so there is no third copy and no change of the client; tried on 23 December 2026 with Vite 8.4.1, in `serve` and `build`), `tailwind.ts` (the client's sources plus `apps/client/src`, `packages/blocks-staff/src/workspace`), `src/{main.tsx,index.ts,marker.ts}` (`STAFF_WORKSPACE::workspace::7f3a`), `server/{index.ts,hosted.ts}`, `vercel.json` (region `fra1`, no deployment by git, the client's headers without the `sw.js` rule, plus `X-Robots-Tag: noindex, nofollow`; no cron).
- Server: `createApp({ routes: [...routes, brandingColors, designDefault], workspace: { host: WORKSPACE_HOST, tenantHost: WORKSPACE_TENANT_HOST } })`. `start()` refuses an unsafe database role, a wrong egress or sign-in configuration, and a missing name. `hosted.ts` without the two names answers 503 on every path (`workspace-not-configured`) and never serves another host. The client's and the console's deployments get no new variable: **Deploy: nothing** for them.
- Who may import what (`.dependency-cruiser.cjs`): `apps/workspace` only `@erp/client/app`, `@erp/blocks`, `@erp/blocks-staff/workspace`, `@erp/ui`, `@erp/i18n`, and in `server/` `@erp/server`, `@erp/db`; never `@erp/blocks-staff` itself, its other entries, `api-contract-admin`, `server-admin`, `apps/admin`. Its `vite.config.ts` alone may import `apps/client/vite.config.ts`. `packages/blocks-staff/src/workspace/**` only `@erp/blocks`, `@erp/ui`, `@erp/i18n`, `@erp/config` types. Nobody imports `apps/workspace`.
- Browser suite: `tools/dev/workspace.mjs` starts app and API; the spec starts and stops it itself. The shared stack (`tools/dev/stack.mjs`) stays as it is, so no other suite pays for two more processes.
- Sign-in there is by emailed code (sessions belong to the host; T19W's server side). That passkeys and Google or Microsoft belong to the tenant's own host is said by the sentence of QU19.9, which S11 builds: `mountClientApp` keeps `kind` in a small module `apps/client/src/app-kind.ts`, and `views/login.tsx` gets one line that reads it. No sign-in code changes.
- Changes to checks, each with its rule (nothing else under `tools/checks` is touched):

| File | Change | Rule |
| --- | --- | --- |
| `markers.mjs` | builds `apps/workspace` too, the three marker rules and the three allowed files of QU19.10 | the bundle check of step 10; `CLAUDE.md`, four staff packages |
| `layout.mjs` | `workspace` in the list of apps | the check refuses an app it does not know |
| `deploy-config.mjs` | the workspace app: `X-Robots-Tag`, no cron, no rule for `sw.js` | every hosting project is held by this check, as the portal is |
| `deploy-build.mjs` | the environment of the app's start, `/api/health` 200 at its host and 404 at another; no file of the four staff packages in its function (as `PORTAL_FORBIDDEN_INPUT`) | it runs for every `apps/*/vercel.json`; `CLAUDE.md`, four staff packages |
| `.dependency-cruiser.cjs` | the folder `apps/workspace`, who may import what; `@erp/ui`, `@erp/i18n` and `@erp/config` for `blocks-staff` | `check:imports` refuses a folder that is not in its list |
| `fixtures/{markers,imports,deploy-config,deploy-build}` | one failing case per new rule | `docs/HOWTO.md`, "Add a check" |

The literal-text check is not widened to `blocks-staff`: neither HOWTO nor the bundle check asks for it. That these parts have no built-in text is proven by their own tests, which draw them in `ar-XB` and refuse any word outside the marks `⟦ ⟧`.

## 6. Look

Board 27 for the frame and title (h1 26 px bold, muted line below, one main button at the end), 13 and 19 for lists (pills for filters, table in a card with an uppercase head; row cards of 14 px radius on the phone), 25 for drawers (480 px, Cancel and Save at the foot), 24 for tabs, 26 for figures (label 13 px muted, value 30 px bold with tabular numbers, note 12 px). Progress by phase has no board: a vertical list in a card, made of the same parts; the closing report shows its picture to the owner.
Class names to copy: page `flex flex-col gap-6`; title `m-0 text-2xl font-bold`, intro `m-0 text-sm text-muted-foreground`; figure card `rounded-xl border bg-card p-4`; status pill `Badge`. Tokens only: `card`, `border`, `muted-foreground`, `primary`, `destructive`, `signal`.

## 7. Catalog and shared files: who writes what

| Step | Object in `packages/i18n/locales/en.json` | Other shared file |
| --- | --- | --- |
| S01 | `admin.phases`, `admin.careParts` | `.dependency-cruiser.cjs`, `packages/blocks-staff/{package.json,src/index.ts}`, `packages/blocks/package.json` (`./markdown`), `pnpm-lock.yaml` |
| S02a | `admin.care` | `apps/admin/src/views/page-parts.tsx` (additions only) |
| S02b | `admin.alerts` | `router.tsx` and `shell.tsx` (one line each, for the whole track), `views/care/{nav.ts,routes.tsx}`, `e2e/care-pages.ts`, `e2e/plan-pages.ts` (additions only) |
| S03 | `admin.healthTab`, `admin.tenant.tabs.health` | `views/tenants/detail.tsx`, `views/care/tenant-tabs.tsx`, the tenant route in `router.tsx` (`?tab=`) |
| S04 | `admin.figures`, `admin.tenantsList.health*` | `views/tenants/list.tsx`, `src/api.ts` |
| S05a | `admin.waves` | `views/care/upgrade-tabs.tsx`, its line in `routes/upgrades/page.tsx`, a route in `care/routes.tsx` |
| S05b | `admin.wave` | a route in `care/routes.tsx` |
| S06 | `admin.wavesRun` | none |
| S07 | `admin.changeSets` | its tab in `upgrade-tabs.tsx`, two routes in `care/routes.tsx` |
| S08 | `admin.restore`, `admin.tenant.tabs.restore` | its tab in `tenant-tabs.tsx`, `apps/admin/package.json`, `pnpm-lock.yaml` (`@erp/scheduling`) |
| S09 | `admin.restoreRun` | none |
| S11 | `auth.workspaceSignIn` | `apps/client/package.json`, `apps/client/src/{main.tsx,views/login.tsx}` |
| S12 | `staffws`, `builder.pages.block.staffws.note` | `packages/blocks-staff/{package.json,src/index.ts}`, `packages/i18n/src/init.ts` (`NAMESPACES`: a namespace that is not in it is never loaded) and the same list in `packages/i18n/test/i18n.test.ts` |
| S13a, S13b | none | the files of the table in section 5, `package.json`, `pnpm-lock.yaml`, `.env.example` |

`ar-XB.json` is always generated: `pnpm i18n:test-language`. Lines of `docs/DECISIONS.md` go to its end.

**One step at a time**, in the order of the plan: `ab.mjs` has one working tree, one current step and one gate. Independent commands inside a step run beside each other.

**With other tracks.**
- **TUI08** owns `apps/admin/src/views/tenants/plan.tsx`; no step touches it, nor `billing.tsx`, `usage.tsx`, `routes/plans`. Its page parts, their test helpers and the scan helper are used here and changed only by adding: section 4. TUI08S07 also puts the customer's open tab into the address: both use `?tab=<key>`, unknown or forbidden opens `overview`, a click replaces the address. Whoever merges second keeps the other's code in `detail.tsx` and adds its own keys through `careTenantTabs`.
- **TUI01** touches nothing in `apps/admin`, but owns `apps/client/src/**` and `apps/client/test/**` (its step TUI01S04). S11 changes there `main.tsx` and one line of `views/login.tsx` and adds `app.tsx`, `app-kind.ts`, `test/app-entry.test.tsx`. The message to TUI01, sent by the caller before S11 starts:
  > TUI19S11 moves the content of `apps/client/src/main.tsx` into a new file `apps/client/src/app.tsx`, exported as `@erp/client/app` with `mountClientApp({ root, register?, kind? })`. `main.tsx` keeps the style import and one awaited call. Please: (1) change the start of the app in `app.tsx`, not in `main.tsx`, once TUI19S11 is in main; before that, change `main.tsx` as you need and TUI19 carries it over; (2) keep `registry` one exported module constant of `apps/client/src/views/shell.tsx`, created once and used by router, builder and page data: the staff workspace app adds its blocks to it before the first render; (3) keep the line `<SignInNote />` in `views/login.tsx`. Whoever merges second carries the other's change over; `apps/client/test/app-entry.test.tsx` fails if a second registry appears.
- When `MainAction` of `@erp/ui` (TUI01S05) is in the tree, `StaffPage` draws its main button with it: one line in `page-parts.tsx`, by whichever of TUI08 and TUI19 merges later.
- TUI05S02 adds one line to `apps/admin/tailwind.ts`; this track does not need that file. TUI20 uses `PhaseProgress` as it is, and links to `/upgrades/waves/$rolloutId`.

## 8. Budgets

**Browser time: 74 s for the whole track** (board order 132, the keeper of CI, in place of the 60 s of order 112): 52 s for the staff journey `staff-care.spec.ts`, 22 s for `workspace.spec.ts`, which proves sign-in and isolation at the second address. No limit is raised, no suite entry is added, no existing test is loosened.

**Where the seconds count.** `pnpm test:e2e` runs every spec under `e2e/` but `pwa/` and `perf/`, so `e2e/a11y/**` too; `pnpm test:a11y` runs `e2e/a11y` alone. So every scan counts in the 74 s, and once more in `test:a11y`. A spec for `test:a11y` alone would need a filter or a skipped test, and `check:e2e-gate` refuses both.

**The staff journey**: one file, one test, one sign-in, one `test.step` per page, over all eight staff screens, the read-only ones too. By hand: an alert opened by its link and taken on; the isolation check; a change set made in its form, previewed and applied; from its button to the filled-in drawer, the waves made, started, one wave done, taken back; from a figure to the filtered customer list, to the customer, to the health tab with 90 days; the switch for restoring with its guard; moment, reason and "Show what would change"; the start with its confirmation; a running restore over a reload and its cancel; past runs, an opened one, its undo point in the form. What the stack has no worker for (a finished preview, a running restore, the planning of waves) is written by `e2e/db.ts` or done by the tick from outside (Decision 17).

**Every spec file stands alone.** GitHub runs the suite in three parts, each on a fresh database, cut by a hash of the file's path (`tools/e2e/shard.mjs` on main). So no file of ours needs a row that another spec file made, and none leaves one that disturbs another: beyond the seed, `staff-care.spec.ts` and `workspace.spec.ts` each make their own template, customers, alerts, runs and overrides with `unique()` names, and compare only with their own rows, never with totals of the platform. The staff journey is one file, so there is no cut to check; `workspace.spec.ts` makes its own customer and uses nothing of it.
Proof: `pnpm test:e2e <file>` rebuilds `erp_e2e` at its start, and a gate runs each file **alone** that way: `staff-care.spec.ts` in S02b, S10a, S10b (full run) and S15, `workspace.spec.ts` in S14 (full run) and S15. A full run only adds steps, it leaves none out. S10b, S14 and `test:a11y` run them beside other files as well.

**The scanned states are this list.** Each runs inside `test.step('scan: <name>')`; the check `scans` reads the names from Playwright's own record and fails when one is missing. A state is read at least twice: desktop (1600 px) in English, phone (390 px) in `ar-XB`.
**As many states as the seconds allow are read in all four combinations of width and language in the suites too**: the names in `fourTimes` of `e2e/care-pages.ts`. Each costs about 1.7 s more. S10b fills it for the staff journey, S14 for the workspace, in this order: `restore-start`, `wave`, `waves-new`, `tenants`, `restore`, `health`, `change-set`, `restore-run`, `alerts`, `waves`, `change-sets`; `workspace-note`, `workspace-sign-in`. The next name is added while the slowest of three runs then stays 2 s under the limit of its file. By the plan below there is no room yet. Room comes when the journey measures shorter than planned, or by a faster scan: every reading waits 0.5 s today, 11 s in the staff journey, enough for about six names (TUI08's faster scan, or TUI05, board order 110).
All four combinations of every state are read in any case by the **full run** (`CARE_FULL=1`, steps `scan: <name>-full`), which the gates of S10b and S14 start on their own. It also reads `wave-take-back` (the confirmation of taking back, the same dialog as `restore-start`). It is no part of `test:e2e` or `test:a11y`: for a state that is not in `fourTimes`, a later change that breaks only the phone in English or only the desktop in `ar-XB` is not seen by the suites. S16 names those states.

| Name | State | Step |
| --- | --- | --- |
| `alerts` | `/alerts` opened by the link of a mail, one alert open | S02b |
| `change-sets` | list of change sets | S10a |
| `change-set` | one change set with its preview | S10a |
| `waves` | list of upgrades in waves | S10a |
| `waves-new` | the drawer "New upgrade in waves", filled in | S10a |
| `wave` | one upgrade, a wave done: progress, waves, targets | S10a |
| `tenants` | the start page with figures and health | S10b |
| `health` | the health tab, customer in trouble | S10b |
| `restore` | the restore tab with a finished preview's report | S10b |
| `restore-start` | the confirmation of the start, with the typed subdomain | S10b |
| `restore-run` | a running restore with its phases | S10b |
| `catalogue` | the catalogue of businesses, its releases | S10c |
| `workspace-sign-in` | the sign-in page of the staff workspace | S14 |
| `workspace-note` | the published page with the note | S14 |

**Seconds as planned.** Four readings of one screen measured 2.6 to 4.2 s (board order 116), so two are 1.3 to 2.1 s; planned with 1.7 s. The rest is estimated until S02b, S10a, S10b and S14 have measured.

| Part | Journey | Scans | Seconds | Limit of the record |
| --- | --- | --- | --- | --- |
| sign-in 2, alert opened by its link and acknowledged, isolation check run 2 | 4 | 1.7 | 5.7 | S02b: 7 |
| change set: made in its form, previewed, applied; the list | 5.3 | 3.4 | 8.7 | |
| waves: made from the button in the drawer, started, a wave done, taken back; the list | 10.4 | 5.1 | 15.5 | S10a: 32 (all so far) |
| figure, filtered list, customer, health tab with 90 days | 3.6 | 3.4 | 7 | |
| restore: switch and guard, preview asked for, report, start, running over a reload, cancel, past runs | 9.8 | 5.1 | 14.9 | S10b: 52 (whole staff journey) |
| staff workspace (QU19.12): own customer 3, second app and API 5, sign-in 2, block placed and seen 5, client app 3 | 18 | 3.4 | 21.4 | S14: 22 |
| **Together** | **51.1** | **22.1** | **73.2** | **74** |

The plan of the staff journey is 51.8 s of 52 s. With the slowest reading measured (2.1 s for two) it would be 56.2 s, so room may have to be found, in this order: (1) setup through the staff API and `e2e/db.ts` in place of clicks; (2) conditions in place of waits, the planning tick beside the first page; (3) one page load for all readings of a state; (4) parts of the journey that component tests prove as well go back to them, one at a time and each named in the report with its seconds: in S10b first past runs and the undo point, then 90 days and the way from the figure; in S10a the form of the change set. A test is never loosened or skipped, and no name leaves the list. What does not fit after that: `STATUS: BLOCKED` with the measured seconds per `test.step`; the caller decides.
The seconds are read from Playwright's JSON record by the check `seconds`, never typed, and stand in the reports of S02b, S10a, S10b and S14. S14 measures the whole and adds the one line to `docs/DECISIONS.md`: `- TUI19S14: browser time measured: staff journey <n> s, staff workspace <n> s, together <n> s of 74 s (board order 132).`

**The whole suite is not run locally** (board order 139). `pnpm test:e2e` took 2,358 s of its 2,400 s on main 84d043c3e; with this track's seconds one local run does not fit, and no limit is raised. Until chain A's repair (several stacks side by side on one machine) is in main, the browser proof of this track is:
1. S15 runs locally: our two files, each alone on a fresh database; the existing specs our changes can reach: `e2e/admin`, `e2e/device`, `e2e/smoke.spec.ts`, `e2e/signin.spec.ts`, `e2e/support.spec.ts`, `e2e/builder-page.spec.ts`; and `pnpm test:a11y`, whole, with `e2e/a11y/admin.spec.ts` and `e2e/a11y/client.spec.ts` in it.
2. GitHub's `e2e` on the pull request is green: all files, in three parts. It is proven at the closing, not in a step.

The row of `test:e2e` says "not run whole locally" in the reports of S15 and S16, in `docs/BUILD_REPORT.md` and at the closing, never "met" or "passed". The entry `test:e2e` in `docs/acceptance/suites.json` is of an earlier commit and proves nothing about this track.

**Speed of the pages at 5,000 customers.** Figures: one read of stored rows of platform tables. Lists: keyset pages of 20 to 50. The longest polling is one `get` every 3 s by the one person who looks at a running restore, and it stops when the run ends or the window is hidden. No page asks per row.

**First load.** Client: `pnpm bundle:report` grows by at most 0.5 kB through S11 and stays under 350 kB (K6). The base is measured, not remembered: a clean build of commit 2a9f8dcb4 (this plan, no code) gives 321.27 kB, not the 319.73 kB of an older record, so the check `shell` builds the commit the step began from and compares. S01 and S11 run it. Console: the pages and the two tabs of this track are chunks of their own, loaded when opened; `node autobuild/steps/tui19-checks.mjs lazy` proves by a mark in each page, in the figures, in `PhaseProgress` and in `MetricChart` that none of their code is in the first load, and prints its size (449.79 kB gzip before the track).
The catalog `en.json` is loaded whole by every customer (32.3 kB gzip). K6 does not see it. This track adds staff texts to it and does not change the client's build; S15 reports the growth in kB beside K6, and the final report names it for the chain session.

**Killed, doubled, switched off.** Nothing runs in the page but the calls of "take back", which can stop after any one of them. Two people acting at once: the server lets one win and the page says so. A restore is off per customer until staff allow it; the staff workspace is off for every tenant without the feature `staff` and nowhere served until its project exists; waves do nothing until started.

## 9. Procedures found missing

**None.** Every screen was held against the contract and its handlers. What looked missing and why it is not:

| Looked missing | Why nothing is added |
| --- | --- |
| One alert by its id (link of the mail) | `alerts.list` pages 100 at a time; a mail is about an open alert; the page looks through at most 500 and says when it is not among them |
| The customer's name in an alert | one `tenants.list({ health: 'bad' })` names the customers of the one rule about customers (`tenant_bad`) |
| "Run" of an alert | the only thing that can be run is the isolation check (`isolation.run`); there is no other action on an alert |
| A reason for start, resume, cancel, take back, apply, cancel of a restore | these procedures take none; the confirmation asks for none where none can be kept |
| The template's name of a wave upgrade | `templates.list` |
| Who asked, in the list of past restores | the list's answer has no such field (`restoreRunSummarySchema`); `tenantRestore.get` has `requestedBy`, so it is shown in the opened run |
| The regions there are | typed, and counted with `tenants.list({ region })` before the upgrade is created |
| Who overrode a failed check of a wave | not in the answer (`gate` is `{ ok, reasons }`); the page says that the waves went on, not by whom |
| Undo point in the list of past runs | `tenantRestore.get` of the opened run holds it |
| The state of a restore while its feature is off | in part `audit.list` with `objectKind: 'tenant_restore_run'`; what stays unread stands below |
| A switch for `tenant_restore` | `overrides.setFeature` |
| Names of record types in a restore report | `tenantConfig.draftGet` for readers with `config.edit`; the others see the id |

**For the chain session, a weakness and a gap; neither is built here, both change server code:**
- `overrides.setFeature` lets staff switch `tenant_restore` off while a restore runs. The restore tab guards against it (QU19.7), the customer's plan tab cannot. A refusal in the server (`CONFLICT` while a run is open) would close it for every caller.
- While the feature is off nothing reads a run (`get`, `list` and `cancel` answer `feature_off`). The customer's audit log is the one other source, and it is thinner: `audit.list` hides the moment (`at`), `dryRun`, the error `code` and the totals (`cleanDetail` in `packages/server-admin/src/procedures/audit.ts`), and it has no entry for `needs_command` or for the end of a real run (the last one is `applied`, the exchange).
  So these cannot be read: how far an open run is, for which moment it was, why it failed, its report, its undo point. The end of a run stands in the platform's staff log (`tenantRestore.finished`), which no procedure reads. A `get` and `list` that still answer, read-only, while the feature is off would close the gap.

A builder who proves one missing after all reports `STATUS: BLOCKED` with the proof; it is not built without the chain's word.

## 10. KPIs

| Id | Target | Measured by |
| --- | --- | --- |
| KU1 Browser time added | at most 74 s (staff journey at most 52, staff workspace at most 22), and `test:a11y` under 600 s. The whole `test:e2e`: **not run whole locally**; GitHub's `e2e` on the pull request, at the closing | Playwright's JSON record of the two specs (S14); `pnpm accept:run --only test:a11y --strict` (S15); section 8 |
| KU2 Accessibility | 0 serious or critical findings in the 13 named states | the check `scans` on the same record (S14), `test:a11y` (S15) |
| KU3 Staff code outside | 0 `STAFF_ONLY::` in the workspace app, 0 `STAFF_WORKSPACE::` in the client app, 1 or more in the workspace app | `pnpm check:markers`, `pnpm check:selftest` (S13b, S15) |
| KU4 Honest progress | for every state the server has, the shown phases follow from the answer alone (100 % of 12 restore states and 7 wave states) | `waves-control.test.tsx`, `tenant-restore-run.test.tsx` (S15) |
| K1 Isolation | 0 leaks | `pnpm kpi:k1 --gate` (S15) |
| K6 First load, navigation | under 350 kB, p95 at most 150 ms; the growth of `en.json` is reported beside it | `K6_STEP=TUI19S15 pnpm kpi:k6 --gate`, `tui19-checks.mjs catalog` (S15) |

## 11. Reviews owed

No permission changes. By `autobuild/COORDINATION.md` section 13 a second look by Fable is owed only for isolation, sign-in, permissions, money and guards. One step falls under it; its row for `autobuild/FABLE_OWED.md` (builders may not write there: the caller adds it when the step is committed):
- `| TUI19 | TUI19S13a | independent review of the staff workspace app's server entry done on Opus at high: it decides which tenant answers at an address and issues sign-in cookies there (option workspace always set, 503 without its names, 404 elsewhere); Fable second look owed | <commit> |`

S11 owes none: it adds a sentence to the sign-in page and moves the start of the app; no sign-in call, session or tenant check changes. S13b (bundle and import border) is reviewed by Opus at high, who did not see the work, and that is final.

## 12. Out of scope

- **Row 97 of `autobuild/UI_DEFERRED.md`** (the waiting states of single upgrades with a link to the upgrade in waves, and the `OPS_*` warning on Operations): TUI20.
- Turning the pages into blocks, the console's hooks, a start page per role: TUI22. The customer's plan tab: TUI08. The shared frame, navigation, tokens and `MainAction`: TUI01.
- Server code, migrations, permissions, feature keys, frozen contracts. The client's build of the catalog.
- Creating the hosting project of the workspace app (`docs/HUMAN_TODO.md`, S16).

## Decisions

Each is a default taken because nobody could be asked. The step named adds the sentence to the end of `docs/DECISIONS.md` exactly as it stands.

1. (S04) `- TUI19 plan: the start page of the staff console stays the customer list for every role (defaults 2 and 9 of docs/design/part-59-screens-first-cut.md); the platform's figures stand in a strip above it for roles with fleet.read, from one call of fleet.overview.`
2. (S02b) `- TUI19 plan: "run" on the alerts page is the isolation check (isolation.run), the only thing about an alert that can be run; it asks once more but names no customer, because it reads the rules of every database and changes nothing at a customer.`
3. (S02b) `- TUI19 plan: the console's menu gets one new entry, "Alerts" (fleet.read), kept in apps/admin/src/views/care/nav.ts; upgrades in waves and change sets are tabs of the page "Upgrades" at /upgrades/waves and /upgrades/change-sets, in place of the routes "rollouts" and "change-sets" of design part 11, 4.5.`
4. (S01) `- TUI19 plan: the shared parts of these staff pages are components of packages/blocks-staff that get their data by props, not registered block types: block types may read data only through hooks, and the console's hooks are the first step of TUI22, which then wraps the parts; blocks-staff may import @erp/ui, @erp/i18n and types of @erp/config for them. Each page of the track is a container and a view that gets everything by props.`
5. (S01) `- TUI19 plan: progress by phase is one component, PhaseProgress of @erp/blocks-staff/progress, without a percentage or an estimate, because the server reports phases and counts and no share of the work; it has no mock-up, and its picture is shown to the owner at the closing.`
6. (S03) `- TUI19 plan: the open tab of a customer stands in the address as ?tab=<key>, as TUI08 plans it, so that a long restore survives a reload; an unknown or forbidden key opens the overview.`
7. (S06) `- TUI19 plan: confirming a start, resume, cancel or take back of an upgrade in waves asks for no reason, because rollouts.start, resume, cancel and rollback take none and a typed reason would be lost; pause asks for one. The confirmation names the first ten customers and how many more there are.`
8. (S06) `- TUI19 plan: "take back" reads the ids of every matching upgraded customer first and names each in exactly one call of rollouts.rollback with at most 100 tenantIds, because the server's own order would take refused customers again on every call and could end before the rest was tried, and wave 0 can only be taken back by ids.`
9. (S07) `- TUI19 plan: operations of a change set are pasted as JSON or built one at a time with their body as JSON; a visual editor for them is not built, because the template editor makes the same operations for one template.`
10. (S08) `- TUI19 plan: the switch for restoring (feature tenant_restore) stands on the restore tab and calls overrides.setFeature (plans.write); it is not offered to be switched off while the customer's newest restore has not ended, because that run could then no longer be read, cancelled or finished. The customer's plan tab stays TUI08's.`
11. (S09) `- TUI19 plan: a restore run that ended failed or cancelled shows as stopped the last phase for which its report has a duration, and the phases after it as not reached; without durations no phase is named.`
12. (S11) `- TUI19 plan: the client app's entry takes a function that adds block types to the app's one registry before the first render, in place of the RegistryProvider of T19W's Q19.80: one page load is one app with one registry, and the files a provider would change are being rebuilt by TUI01.`
13. (S13a) `- TUI19 plan: the staff workspace app is apps/workspace, as design part 19 (2.35, 2.37) says; it holds no staff-only code of its own, so the four staff packages of CLAUDE.md stay four, and check:markers builds it and proves both bundles.`
14. (S13a) `- TUI19 plan: the hosted workspace app answers 503 on every path while WORKSPACE_HOST or WORKSPACE_TENANT_HOST is missing, in place of failing to load, and never serves another host; no other deployment gets a new variable.`
15. (S13a) `- TUI19 plan: the staff workspace app is started for the browser by its own suite (tools/dev/workspace.mjs), not by the shared stack, so that no other suite pays for two more processes.`
16. (S02b) `- TUI19 plan: the browser tests of these staff screens stand in e2e/a11y, so that one journey is the browser test and the accessibility run of its screens in pnpm test:a11y and pnpm test:e2e; 74 s for the whole track (board order 132), 52 s for one staff journey over all staff screens and 22 s for the staff workspace, because every spec of e2e/a11y counts in test:e2e too. 13 named states are read at least twice (desktop in English, phone in ar-XB) in the suites, as many as the seconds allow in all four combinations, and every one in all four by the gates of S10b and S14; all other states are proven in component tests. Each of the two spec files passes alone on a fresh database, because GitHub runs the suite in parts.`
17. (S10a) `- TUI19 plan: the browser's stack has no restore source and no fleet ticks (.env.e2e), so the browser tests write a finished preview and a running restore as the worker would, answer tenantRestore.start in the browser, and tick one upgrade in waves by its id with tools/e2e/rollout-tick.ts; the real runs are proven by packages/server-admin/test/restore and test/rollouts.`
18. (S02b) `- TUI19 plan: the pictures for the owner are made by the browser tests when CARE_PICTURES=1 is set and stand in docs/pictures/TUI19 (JPEG, at most 3 MB together).`
19. (S01) `- TUI19 plan: the steps are built one after another, because autobuild/ab.mjs has one working tree, one current step and one gate.`
20. (S11) `- TUI19 plan: the sign-in page of the staff workspace says that passkeys and Google or Microsoft sign-in belong to the workspace's own address (design part 19, 2.36); mountClientApp({ kind: 'workspace' }) switches the sentence on, and no sign-in code changes.`
21. (S05a) `- TUI19 plan: regions of an upgrade in waves are typed and counted before it is created, and the name of a staff member is shown as "you", by name for readers with staff.manage, else as "a colleague", because no procedure gives more.`
22. (S08) `- TUI19 plan: while the feature tenant_restore is off, the restore tab says that past restores cannot be read and shows the last entry of each run from the customer's audit log (audit.list, permission audit.read), because tenantRestore.get and list answer feature_off; it reads that log once per opening, and each reading leaves its staff_access.audit_read row as on the audit tab.`
