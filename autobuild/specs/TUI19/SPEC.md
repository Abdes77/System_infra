# TUI19 · Looking after customers as staff: health, alerts, upgrades in waves, restoring one customer, the staff's own workspace app

Part 59 (missing screens). Branch `claude/final-build-tui19`, planned on commit 89bf35750 on 23 December 2026. Requirement numbers: **QU19.n**.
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
- Calls `alerts.list` (`limit` 50, "Load more"), `alerts.acknowledge`, `isolation.checks` (`limit` 10), `isolation.run`; `tenants.list({ health: 'bad', limit: 100 })` for the names of customers in alerts, only when an alert is about a customer and the reader holds `tenants.read`.
- Open alerts first. Filters as pills: open, resolved, all; severity. A row: severity (word and colour), title, what it is about, first and last seen, acknowledged by whom. A row opens to the server's text (`title`, `body` as they come) and one link to the place that settles it: customer's health, waves, Operations, Service credits.
  A customer without a known name is "Open the customer", never a bare id.
- "Acknowledge" says that somebody looks after it; the alert stays open until its cause is gone. `alert_resolved`: said, and the list is read again. The acting person's own alerts show "you"; for others the name comes from `staffUsers.list` when the reader holds `staff.manage`, else "a colleague".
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
- Calls `templates.list`, `templates.versions`, `tenants.plans`, `tenants.list` (choice of customers), `rollouts.list/create/get/targets`.
- List: template and version, state, customers, wave now, who and when; filter by state in the address.
- "New upgrade in waves" (drawer, board 25): template, version (newest first), for whom (everybody on an older version, some plans, some regions, chosen customers; and who is left out), sizes of the waves (up to 10, default 10, 50, 250; everybody left over makes one last wave), minutes to watch after each wave (0 to 1,440, default 30), failures allowed in a wave (default 0), errors that stop it (default 5), note (up to 500). The form can be opened filled in: `?new=1&template=&version=`.
- Creating only plans: "Nothing changes at a customer before you start." `rollout_open` names and links the open one. `VALIDATION` is shown at its field.
- Preview report: counts per state, waves with their sizes (wave 0 is the staff's own workspace), targets filtered by state and wave: customer, wave, from version, what is added, changed, removed, kept, merged, and in words why a customer is left out or cannot be upgraded.
  While `planning` the screen says how many are looked at so far; it knows no total and shows none. `empty` says that nobody needs this version.

**QU19.5 Upgrades in waves: start, pause, resume, cancel, take back.** On the page of QU19.4. Calls `rollouts.start/pause/resume/cancel/rollback`.
- Each action opens a confirmation that names template, version, how many customers and the first ten by name with "and N more" (from `rollouts.targets`). `pause` asks for a reason (the only one of the five that takes one; the server keeps 200 characters, the field allows 200).
- Resuming after a gate stopped the waves says in words what the gate found and that going on overrides it. Cancel says what stays: customers already upgraded keep the new version until taken back.
- Take back: all, one wave, or chosen customers. The server takes at most 100 per call: the page calls again while `left > 0` and the last call took at least one back, shows the server's sums, and lists every refused customer with the reason in words. Closing the page stops the calls after the one under way; what is left can be taken back later.
  Offered while not `running` and at least one target is `applied`; `rollout_running` and `rollout_busy` are said in words.
- Progress by phase (QU19.11): planning, ready, each wave with applied of size, failed, the time it is watched until, what the gate said, done. Read every 5 s while the state is open, from the server alone; it survives a reload. The server works in ticks of about 30 s, and the page says so instead of moving a bar.
- Someone else's action in between (`not_ready`, `not_running`, `not_paused`, `not_open`): said, and the newest state is shown.

**QU19.6 Change sets.** Routes `/upgrades/change-sets` and `/upgrades/change-sets/$changeSetId`. Seen with `templates.read`, made and applied with `templates.write`. Calls `changeSets.create/list/get/preview/apply`, `templates.list`.
- Create: a name and 1 to 200 operations, pasted as JSON or built one at a time (add, change, remove, restore; kind, key, id, body). What was pasted and built is one list that can be read, reordered and removed from. A new object's id comes from `newId()`. The form checks the shape with `draftOpSchema` of the contract and shows the server's issues at the operation.
- Preview for chosen templates (at most 50 at once): fits or not, open draft, base version, added, changed, removed, issues in words.
- Apply asks once more, names the templates, and says: "This publishes a new version of these templates. No customer changes until you start the waves." It is offered only for templates of the shown preview. Per template the result: new version, skipped because a draft is open, already applied, failed with issues.
- Per new version one button "Start waves with version N" for `upgrades.run`: it opens the filled-in form of QU19.4 and starts nothing.

**QU19.7 Restore a customer to a past moment: choose, preview, report.** `/tenants/$tenantId?tab=restore&run=`, seen with `tenants.read`, done with `tenants.restore` (owner). Calls `overrides.get/setFeature`, `tenantRestore.preview/get/list`.
- While the customer's feature `tenant_restore` is off nothing else is shown or asked: what a restore is, and "Allow restoring for this customer" (`overrides.setFeature`, `plans.write`) with a confirmation that names the customer. The same place takes it back.
- A date and a time in the reader's own zone with the UTC time beside it; a reason of 3 to 500 characters; "Show what would change". Confirmation names the customer; a preview changes nothing at the customer.
- The report in plain words, only counts and ids as the server sends them: rows per table that go, come back and stay (grouped, tables with nothing last and folded); records per record type; events set aside; people who lose access, whose role goes down, whose access is not brought back, invitations, sessions ended, with names from the customer's member list (`tenants.get`) and "a former member" for others; missing files; changes of the database since then; refusals.
  Names of record types come from `tenantConfig.draftGet` for a reader with `config.edit`, else the short id.
- Every refusal in words at its field: `at_in_future`, `at_too_old`, `invalid_time`, `reason_length`, `source_unavailable`, `run_open` (with a link to that run), `feature_off`.

**QU19.8 Restore: start, progress, cancel, past runs.** Same tab. Calls `tenantRestore.start/cancel/get/list`.
- Start is offered from a finished preview of the last 24 hours: the customer's name, the moment in both zones, the subdomain typed, "give removed people their access back" (`restoreRemovedAccess`), "I have read who loses or gets access" (`confirmAccessChanges`, needed when the server says so). `preview_required`, `preview_expired`, `subdomain_mismatch`, `access_review_required` are said at their field.
- Progress by phase (QU19.11) with the server's own states; read every 3 s while the run is open; it survives a reload through `?run=`. `needs_command` says that the platform's operator finishes the run with `pnpm tenant:restore`, and how.
- Cancel is offered before the swap only, asks once more with the customer's name, and shows what the server answered: "Cancelled. Nothing was changed at the customer." `not_cancellable`: "It is too late: the data is being exchanged", and the state is read again.
- Past runs: when, to which moment, preview or real, state, by whom; opening one shows its report and, for a real run, the undo point ("Restore to this moment to undo it") that fills the form.

### The staff's own workspace app

**QU19.9 The client app as an entry, and the first staff block.**
- `@erp/client/app` exports `mountClientApp({ root, register?, kind? })`. `apps/client/src/main.tsx` calls it and behaves as before. `register(registry)` adds block types to the app's one registry before the first render. `kind: 'workspace'` registers no service worker.
- `@erp/blocks-staff/workspace` exports `registerWorkspaceBlocks(registry)` and `STAFF_WORKSPACE_MARKER` = `STAFF_WORKSPACE::blocks-staff::7f3a`; it imports neither the marker nor anything else of the console entry. The console's `registerStaffBlocks` calls `registerWorkspaceBlocks` too.
- Block `staffws.note` (feature `staff`, which exists and which no plan has): settings `markdown` (at most 5,000 characters, `x-widget: markdown`) and `tone` (`info`, `warning`); drawn with the Markdown elements of the `text` block; a `print`; texts in the namespace `staffws`. It reads no data.

**QU19.10 The app and the check of what it may contain.** `apps/workspace` (`@erp/workspace`), section 5. `pnpm check:markers` builds it too and fails when a `STAFF_ONLY::` marker is in `apps/workspace/dist`, when a `STAFF_WORKSPACE::` marker is in `apps/client/dist`, and when `STAFF_WORKSPACE::blocks-staff::7f3a` is **not** in `apps/workspace/dist` (else the check would prove nothing).
`pnpm dev:workspace` runs it at `work.localhost:5175` with its API on 3005.

**QU19.12 The staff workspace in the browser.** Tenant one's admin signs in at the workspace host, finds "Note for the team" in the builder's palette, places, publishes and sees it; the same page in the client app shows the placeholder of an unknown block; the host of another customer answers 404 there.

### For all

**QU19.11 One progress by phase.** `PhaseProgress` of `@erp/blocks-staff` (section 4), used by waves and restore and later by TUI20 (moves). It shows what the server reported and nothing else: no percentage, no estimate, no moving bar.

**QU19.13 States.** Every page and tab has: loading (named, `role="status"`), empty (what it is for, and the main action when the reader may do it), error with "Try again", no permission (the pattern of `/credits`), read only (the actions are absent, and one line says who may do them). Proven in component tests.

**QU19.14 Phone, keyboard, screen reader.** At 390 px no sideways scrolling of the page; tables become row cards or scroll in their own box; controls at least 44 px high; drawers full width. Everything works from the keyboard; dialogs and drawers take and return the focus; results through `role="status"`, refusals through `role="alert"` tied to their field; state is never told by colour alone. No serious or critical finding, desktop and phone, English and `ar-XB`.

**QU19.15 Texts, tokens, one place.** Built-in text from the catalog under the step's own object (section 7), logical directions, colours from tokens. The menu entries of this track stand in `apps/admin/src/views/care/nav.ts`, its routes in `views/care/routes.tsx`, its page head with the one main button in `views/care/parts.tsx`.

**QU19.16 Safety.** No screen works out a right: it shows what `staff.me` and the answers say, and the server refuses. Nothing is done by opening a page or an address. Every change goes through the existing procedures with their audit rows and asks first. Staff code stays in the four staff packages; no client file imports it; no customer bundle holds it. No feature key, migration, permission or frozen contract is added or changed.

**QU19.17 Budgets.** Browser time and first load, section 8. **QU19.18 Pictures** of every screen in its main states, desktop and phone. **QU19.19 Documents** follow the code.

## 3. Screens in short

| # | Screen | Address | Sees, does | Component tests | Browser and scan |
| --- | --- | --- | --- | --- | --- |
| 1 | Alerts | `/alerts` | `fleet.read`, `alerts.manage` | `apps/admin/test/alerts.test.tsx` | `e2e/a11y/staff-care.spec.ts` |
| 2 | Health of a customer | `/tenants/$tenantId?tab=health` | `fleet.read`, `jobs.read` | `apps/admin/test/tenant-health.test.tsx` | same file |
| 3 | Customer list with health and figures | `/tenants` | `tenants.read`, `fleet.read` | `apps/admin/test/tenants-health.test.tsx` | same file |
| 4 | Upgrades in waves: list, create | `/upgrades/waves` | `upgrades.run` | `apps/admin/test/waves.test.tsx` | `e2e/a11y/staff-waves.spec.ts` |
| 5 | One upgrade in waves: report, control, progress | `/upgrades/waves/$rolloutId` | `upgrades.run` | `waves.test.tsx`, `apps/admin/test/waves-control.test.tsx` | same file |
| 6 | Change sets | `/upgrades/change-sets`, `/upgrades/change-sets/$changeSetId` | `templates.read`, `templates.write`, `upgrades.run` | `apps/admin/test/change-sets.test.tsx` | same file |
| 7 | Restore: choose, preview, report | `/tenants/$tenantId?tab=restore` | `tenants.read`, `tenants.restore`, `plans.write` | `apps/admin/test/tenant-restore.test.tsx` | `e2e/a11y/staff-restore.spec.ts` |
| 8 | Restore: start, progress, cancel, past runs | same, `&run=` | same | `apps/admin/test/tenant-restore-run.test.tsx` | same file |
| 9 | The staff workspace and `staffws.note` | `work.<domain>` | members of tenant one | `apps/client/test/app-entry.test.tsx`, `packages/blocks-staff/test/workspace` | `e2e/a11y/workspace.spec.ts` |

The states of QU19.13 and every refusal are proven in component tests with a faked staff API (pattern: `apps/admin/test/page-data.test.tsx`); the browser proves one real path per screen and the scans.
The browser specs stand in `e2e/a11y/`, so one journey is the browser test **and** joins `pnpm test:a11y`, without a second sign-in elsewhere.

Who gets what today (`packages/api-contract-admin/src/roles.ts`): owner all; support `tenants.read`, `templates.read`, `jobs.read`, `fleet.read`, `alerts.manage`, and **not** `upgrades.run`, `templates.write`, `tenants.restore`, `plans.write`. So support sees alerts, health and change sets, reads past restores, and sees no waves.

## 4. The shared parts

**`PhaseProgress`**, `packages/blocks-staff/src/progress/phase-progress.tsx`, exported by `@erp/blocks-staff`, test `packages/blocks-staff/test/progress/phase-progress.test.tsx` (its header is the documentation). Built by TUI19S01, used by TUI19S06, TUI19S09 and by TUI20.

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

**Other parts of `packages/blocks-staff`** (props only, no fetching): `HealthBadge({ state })`, `FigureStrip({ figures })` with `{ key, label, value, note?, href?, tone? }`, `MetricChart({ label, points })` with its table. They are components, not registered block types: block types of the console read data through hooks that TUI22 builds first (`useHostQuery`, `useHostMutation`); until then `apps/admin` fetches and hands the data over, so TUI22 only wraps them.

**Parts of the pages**, `apps/admin/src/views/care/parts.tsx`: `StaffPage({ title, intro, action?, permission, children })`, `PageState`, `FormDrawer`, `ConfirmDialog({ title, subject, names?, more?, reason?, confirmLabel, busy, problem, onConfirm })`, `TableBox`, `issueText`. The names and signatures are those of TUI08S04's `apps/admin/src/views/page-parts.tsx`:
when that file is in the tree, `care/parts.tsx` re-exports it and adds only what is missing.

## 5. The staff workspace app

**Where: `apps/workspace`, a hosting project of its own** (design part 19, 2.35 and 2.37). Reasons: the client project may not hold a staff block in its files, not even hidden; the console project serves the control plane and may not serve a tenant's app. `CLAUDE.md`'s "staff-only code in the four staff packages only" holds: `apps/workspace` contains no staff-only code, it puts together the client app and `@erp/blocks-staff/workspace`; every staff block stays in `packages/blocks-staff`. The check of QU19.10 proves both sides.

- `package.json` (`@erp/workspace`), `index.html` (no manifest link), `tsconfig.json`, `vite.config.ts` (the client's `locales()` way and its `define`s, `__SERVICE_WORKER__` false, no PWA plugin), `tailwind.ts` (the client's sources plus `apps/client/src`, `packages/blocks-staff/src/workspace`), `src/{main.tsx,index.ts,marker.ts}` (`STAFF_WORKSPACE::workspace::7f3a`), `server/{index.ts,hosted.ts}`, `vercel.json` (region `fra1`, no deployment by git, the client's headers without the `sw.js` rule, plus `X-Robots-Tag: noindex, nofollow`; no cron).
- Server: `createApp({ routes: [...routes, brandingColors, designDefault], workspace: { host: WORKSPACE_HOST, tenantHost: WORKSPACE_TENANT_HOST } })`. `start()` refuses an unsafe database role, a wrong egress or sign-in configuration, and a missing name. `hosted.ts` without the two names answers 503 on every path (`workspace-not-configured`) and never serves another host. The client's and the console's deployments get no new variable: **Deploy: nothing** for them.
- Who may import what (`.dependency-cruiser.cjs`): `apps/workspace` only `@erp/client/app`, `@erp/blocks`, `@erp/blocks-staff/workspace`, `@erp/ui`, `@erp/i18n`, and in `server/` `@erp/server`, `@erp/db`; never `@erp/blocks-staff` itself, `api-contract-admin`, `server-admin`, `apps/admin`. `packages/blocks-staff/src/workspace/**` only `@erp/blocks`, `@erp/ui`, `@erp/i18n`, `@erp/config` types. Nobody imports `apps/workspace`.
- Browser suite: `tools/dev/workspace.mjs` starts app and API; the spec starts and stops it itself. The shared stack (`tools/dev/stack.mjs`) stays as it is, so no other suite pays for two more processes.
- Sign-in there is by emailed code (sessions belong to the host; T19W's server side); passkey and social sign-in lead to the tenant's own host.

## 6. Look

Board 27 for the frame and title (h1 26 px bold, muted line below, one main button at the end), 13 and 19 for lists (pills for filters, table in a card with an uppercase head; row cards of 14 px radius on the phone), 25 for drawers (480 px, Cancel and Save at the foot), 24 for tabs, 26 for figures (label 13 px muted, value 30 px bold with tabular numbers, note 12 px). Progress by phase has no board: a vertical list in a card, made of the same parts; the closing report shows its picture to the owner.
Class names to copy: page `flex flex-col gap-6`; title `m-0 text-2xl font-bold`, intro `m-0 text-sm text-muted-foreground`; figure card `rounded-xl border bg-card p-4`; status pill `Badge`. Tokens only: `card`, `border`, `muted-foreground`, `primary`, `destructive`, `signal`.

## 7. Catalog and shared files: who writes what

| Step | Object in `packages/i18n/locales/en.json` | Other shared file |
| --- | --- | --- |
| S01 | `admin.phases`, `admin.careParts` | `.dependency-cruiser.cjs`, `tools/checks/literal-text.mjs` (now also `blocks-staff`), `packages/blocks-staff/src/index.ts`, `pnpm-lock.yaml` |
| S02 | `admin.care`, `admin.alerts` | `router.tsx` and `shell.tsx` (one line each, for the whole track), `views/care/{parts.tsx,nav.ts,routes.tsx}` |
| S03 | `admin.healthTab`, `admin.tenant.tabs.health` | `views/tenants/detail.tsx`, `views/care/tenant-tabs.tsx`, the tenant route in `router.tsx` (`?tab=`) |
| S04 | `admin.figures`, `admin.tenantsList.health*` | `views/tenants/list.tsx`, `src/api.ts` |
| S05 | `admin.waves` | `views/care/upgrade-tabs.tsx`, its line in `routes/upgrades/page.tsx`, two routes in `care/routes.tsx` |
| S06 | `admin.wavesRun` | none |
| S07 | `admin.changeSets` | its tab in `upgrade-tabs.tsx`, two routes in `care/routes.tsx` |
| S08 | `admin.restore`, `admin.tenant.tabs.restore` | its tab in `tenant-tabs.tsx` |
| S09 | `admin.restoreRun` | none |
| S11 | none | `apps/client/package.json` |
| S12 | `staffws`, `builder.pages.block.staffws.note` | `packages/blocks-staff/{package.json,src/index.ts}`, `packages/blocks/package.json`, `packages/i18n/test/i18n.test.ts` (the list of namespaces) |
| S13 | none | `.dependency-cruiser.cjs`, `tools/checks/{layout,markers,deploy-config,deploy-build}.mjs`, `package.json`, `pnpm-lock.yaml`, `.env.example` |

`ar-XB.json` is always generated: `pnpm i18n:test-language`. After a merge of two worktrees it is generated again. Lines of `docs/DECISIONS.md` go to its end.

**Side by side** in worktrees of their own, once their `depends_on` are done: S01 with S11 · S03 with S04 and S05 · S06 with S07, S08 and S09 · S12 with everything of S02 to S09 · S13 with S02 to S09. Not together: S01 with S12 (one package), S08 with S09 (one tab), S10, S14 and S15 with any other browser run.

**With other tracks.** TUI08 owns `apps/admin/src/views/tenants/plan.tsx`; no step of this track touches it, nor `billing.tsx`, `usage.tsx`, `routes/plans`. TUI08S07 also puts the customer's open tab into the address: both use `?tab=<key>`, unknown or forbidden opens `overview`, a click replaces the address. Whoever merges second keeps the other's code in `detail.tsx` and adds its own keys through `careTenantTabs`.
TUI08S04 and this track each add entries to the console's menu; here it is one spread line. TUI01 touches nothing in `apps/admin`; it rebuilds `apps/client/src/{router,page-data}` and `views/shell.tsx`, which S11 therefore leaves alone. When `MainAction` of `@erp/ui` (TUI01S05) is in the tree, `StaffPage` draws its main button with it: one line in `care/parts.tsx`.
TUI05S02 adds one line to `apps/admin/tailwind.ts`; this track does not need that file. TUI20 uses `PhaseProgress` as it is.

## 8. Budgets

**Browser time: at most 90 s for the whole track**, the workspace's suite included. `pnpm test:e2e` last took 2,103 s of 2,400 s and 25 screen tracks share the 297 s left; `pnpm test:a11y` last took 371 s of 600 s and gets the same 90 s, because the specs stand in its folder. No limit is raised, no suite entry is added, no existing test is loosened.

| Journey | Budget | What it does |
| --- | --- | --- |
| one staff sign-in for three journeys | 5 s | kept as `storageState` in the worker's memory |
| `staff-care.spec.ts` | 21 s | an alert and two health rows written by the test; figures and filter of the list, the alert of a mail link acknowledged, the health tab; three screens scanned |
| `staff-waves.spec.ts` | 26 s | one customer, a change set made, previewed and applied, its waves created from the button, planned, started, done, taken back; four states scanned |
| `staff-restore.spec.ts` | 16 s | the feature switched on, a finished preview read, the start's confirmation, progress over a reload, cancel, past runs; two states scanned |
| `workspace.spec.ts` | 22 s | QU19.12; the note's page scanned |

A scan is four readings (desktop and phone, English and `ar-XB`) without a reload. How room is found, by measurement and in this order: (1) S10 and S14 write the seconds of each new test, as Playwright's list reporter prints them, into the report line `Browser seconds: <n>`; every other step that adds no browser test writes `Browser seconds: 0`;
(2) over budget: fewer page loads, setup through the staff API and `e2e/db.ts` in place of clicks, conditions in place of waits; (3) the phone and desktop readings of one state share one load. A test is never loosened, skipped or shortened in what it proves.

**Speed of the pages at 5,000 customers.** Figures: one read of stored rows of platform tables. Lists: keyset pages of 20 to 50. The longest polling is one `get` every 3 s by the one person who looks at a running restore, and it stops when the run ends or the window is hidden. No page asks per row.

**First load.** Client: `pnpm bundle:report` grows by at most 0.5 kB through S11 and stays under 350 kB (K6). Console: the pages and the two tabs of this track are chunks of their own, loaded when opened; `node autobuild/steps/tui19-checks.mjs lazy` proves that none of their code is in the first load.

**Killed, doubled, switched off.** Nothing runs in the page but the loop of "take back", which can stop after any call. Two people acting at once: the server lets one win and the page says so. A restore is off per customer until staff allow it; the staff workspace is off for every tenant without the feature `staff` and nowhere served until its project exists; waves do nothing until started.

## 9. Procedures found missing

**None.** Every screen was held against the contract and its handlers. What looked missing and why it is not:

| Looked missing | Why nothing is added |
| --- | --- |
| One alert by its id (link of the mail) | `alerts.list` pages 100 at a time; a mail is about an open alert; the page looks through at most 500 and says when it is not among them |
| The customer's name in an alert | one `tenants.list({ health: 'bad' })` names the customers of the one rule about customers (`tenant_bad`) |
| "Run" of an alert | the only thing that can be run is the isolation check (`isolation.run`); there is no other action on an alert |
| A reason for start, resume, cancel, take back, apply, cancel of a restore | these procedures take none; the confirmation asks for none where none can be kept |
| The template's name of a wave upgrade | `templates.list` |
| Undo point in the list of past runs | `tenantRestore.get` of the opened run holds it |
| A switch for `tenant_restore` | `overrides.setFeature` |
| Names of record types in a restore report | `tenantConfig.draftGet` for readers with `config.edit`; the others see the id |

A builder who proves one missing after all reports `STATUS: BLOCKED` with the proof; it is not built without the chain's word.

## 10. KPIs

| Id | Target | Measured by |
| --- | --- | --- |
| KU1 Browser time added | at most 90 s in `test:e2e`, and `test:e2e` under 2,400 s, `test:a11y` under 600 s | list reporter (S10, S14), `pnpm accept:run --only test:e2e --strict` and `--only test:a11y --strict` (S15) |
| KU2 Accessibility | 0 serious or critical findings on 9 screens, 2 widths, 2 languages | the four specs (S15) |
| KU3 Staff code outside | 0 `STAFF_ONLY::` in the workspace app, 0 `STAFF_WORKSPACE::` in the client app, 1 or more in the workspace app | `pnpm check:markers`, `pnpm check:selftest` (S13, S15) |
| KU4 Honest progress | for every state the server has, the shown phases follow from the answer alone (100 % of 12 restore states and 7 wave states) | `waves-control.test.tsx`, `tenant-restore-run.test.tsx` (S15) |
| K1 Isolation | 0 leaks | `pnpm kpi:k1 --gate` (S15) |
| K6 First load, navigation | under 350 kB, p95 at most 150 ms | `K6_STEP=TUI19S15 pnpm kpi:k6 --gate` (S15) |

## 11. Reviews owed

No permission changes. Two steps change what staff can reach and are reviewed by Opus at high, who did not see the work; their rows for `autobuild/FABLE_OWED.md` (builders may not write there: the caller adds them when the step is committed):
- `| TUI19 | TUI19S11 | independent review of the client app's entry (one registry per page, no way for a client page to load a staff block) done on Opus at high; Fable second look owed | <commit> |`
- `| TUI19 | TUI19S13 | independent review of the staff workspace app (host option always set, 503 without its names, both bundle checks, import rules) done on Opus at high; Fable second look owed | <commit> |`

## Decisions

Each is a default taken because nobody could be asked. The step named adds the sentence to the end of `docs/DECISIONS.md` exactly as it stands.

1. (S02) `- TUI19 plan: the start page of the staff console stays the customer list for every role (defaults 2 and 9 of docs/design/part-59-screens-first-cut.md); the platform's figures stand in a strip above it for roles with fleet.read, from one call of fleet.overview.`
2. (S02) `- TUI19 plan: "run" on the alerts page is the isolation check (isolation.run), the only thing about an alert that can be run; it asks once more but names no customer, because it reads the rules of every database and changes nothing at a customer.`
3. (S02) `- TUI19 plan: the console's menu gets one new entry, "Alerts" (fleet.read), kept in apps/admin/src/views/care/nav.ts; upgrades in waves and change sets are tabs of the page "Upgrades" at /upgrades/waves and /upgrades/change-sets, in place of the routes "rollouts" and "change-sets" of design part 11, 4.5.`
4. (S01) `- TUI19 plan: the shared parts of these staff pages are components of packages/blocks-staff that get their data by props, not registered block types: block types may read data only through hooks, and the console's hooks are the first step of TUI22, which then wraps the parts; blocks-staff may import @erp/ui, @erp/i18n and types of @erp/config for them, and the literal-text check covers it from now on.`
5. (S01) `- TUI19 plan: progress by phase is one component, PhaseProgress of @erp/blocks-staff, without a percentage or an estimate, because the server reports phases and counts and no share of the work; it has no mock-up, and its picture is shown to the owner at the closing.`
6. (S03) `- TUI19 plan: the open tab of a customer stands in the address as ?tab=<key>, as TUI08 plans it, so that a long restore survives a reload; an unknown or forbidden key opens the overview.`
7. (S06) `- TUI19 plan: confirming a start, resume, cancel or take back of an upgrade in waves asks for no reason, because rollouts.start, resume, cancel and rollback take none and a typed reason would be lost; pause asks for one. The confirmation names the first ten customers and how many more there are.`
8. (S06) `- TUI19 plan: "take back" of more than 100 customers is a loop of rollouts.rollback in the open page; closing the page stops it after the call under way, and what is left is offered again from the server's state.`
9. (S07) `- TUI19 plan: operations of a change set are pasted as JSON or built one at a time with their body as JSON; a visual editor for them is not built, because the template editor makes the same operations for one template.`
10. (S08) `- TUI19 plan: the switch for restoring (feature tenant_restore) stands on the restore tab and calls overrides.setFeature (plans.write); the customer's plan tab stays TUI08's.`
11. (S09) `- TUI19 plan: a restore run that ended failed or cancelled shows as stopped the last phase for which its report has a duration, and the phases after it as not reached; without durations no phase is named.`
12. (S11) `- TUI19 plan: the client app's entry takes a function that adds block types to the app's one registry before the first render, in place of the RegistryProvider of T19W's Q19.80: one page load is one app with one registry, and the files a provider would change are being rebuilt by TUI01.`
13. (S13) `- TUI19 plan: the staff workspace app is apps/workspace, as design part 19 (2.35, 2.37) says; it holds no staff-only code of its own, so the four staff packages of CLAUDE.md stay four, and check:markers builds it and proves both bundles.`
14. (S13) `- TUI19 plan: the hosted workspace app answers 503 on every path while WORKSPACE_HOST or WORKSPACE_TENANT_HOST is missing, in place of failing to load, and never serves another host; no other deployment gets a new variable.`
15. (S13) `- TUI19 plan: the staff workspace app is started for the browser by its own suite (tools/dev/workspace.mjs), not by the shared stack, so that no other suite pays for two more processes.`
16. (S10) `- TUI19 plan: the browser tests of these staff screens stand in e2e/a11y, so that one journey is the browser test and the accessibility run of its screens in pnpm test:a11y and pnpm test:e2e; planned at 90 s for the whole track (board order 109).`
17. (S10) `- TUI19 plan: the browser's stack has no restore source and no fleet ticks (.env.e2e), so the browser tests write a finished preview and a running restore as the worker would, answer tenantRestore.start in the browser, and tick one upgrade in waves by its id with tools/e2e/rollout-tick.ts; the real runs are proven by packages/server-admin/test/restore and test/rollouts.`
18. (S10) `- TUI19 plan: the pictures for the owner are made by the browser tests when CARE_PICTURES=1 is set and stand in docs/pictures/TUI19 (JPEG, at most 3 MB together).`
