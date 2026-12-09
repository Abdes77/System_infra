# Spec of track T07A: notifications and the inbox

Part 7 of `docs/plan/BUILD_ORDER.md`, first half of work group F3 of `docs/plan/ROADMAP.md`.
The design is `docs/design/part-07.md`; it holds the exact names (tables, columns, functions,
procedures, files), and this spec points at its sections. Step ids are `T07AS01` to `T07AS17`.
Migrations of this track: tenant `0700` to `0702`; no platform migration, no online step.
Branch `claude/final-build-t07a`. Needs: T02A merged. It does not need T03 or T04; the files it
shares with them are in design section 10.6 and get added lines only.

Words: a *notification* is one row for one user that says something happened. A *kind* is the
sort of event (`comment.mention`, `system.test`). A *channel* is how it reaches the user:
`inbox`, `email` (`instant` or `digest`, a daily summary), `push` (a message to the installed
app through the browser's push service). The *bell* is the header button with the unread count.

## Where the track starts

- Jobs exist (`@erp/jobs` of T02A): `defineJob`, `defineSchedule`, `enqueueJob`, queues,
  `runJobsUntilIdle`, and the K1 rule that every job has a case.
- No notification table, no inbox, no preference exists. `sendEmail` in
  `packages/server/src/adapters/email.ts` sends through Resend or writes to the fake inbox.
- The service worker `apps/client/src/pwa/sw.ts` has no `push` listener.
- `me.get` is polled every 30 seconds by `apps/client/src/views/shell.tsx`.
- Members are known only to the sign-in library (`listTenantMembers`); `members.*` needs the
  grant `manageMembers`. A `user` field is typed and shown as a raw id.

## Requirements

- **Q7.1 Tables.** The four tables of design 3.1 exist with their indexes, are protected with
  `tenant_fn.protect`, have Drizzle descriptions, row factories and `client-role.extras.json`
  lines. The table tests of the isolation suite cover them.
- **Q7.2 Kinds.** `defineNotificationKind`, `notificationKinds`, `getKind` as design 4.1; kind
  `system.test`; a kind key registered twice throws at start.
- **Q7.3 Preferences decide.** `effectiveChannels` follows design 2.5 in this order: locked
  tenant default, user row, tenant default, kind default. A channel whose feature key the tenant
  lacks is off.
- **Q7.4 `notify()`.** Signature and behaviour of design 4.1: at most 200 recipients, the actor
  is dropped, a repeated `dedupeKey` creates nothing, no row when every channel is off, states
  set, the deliver job enqueued in the same transaction, nothing for a tenant without
  `notifications.inbox`. `archiveNotifications` and `commitNotify` exist. Check `notify-only`
  fails on any other insert into `tenant.notifications`, with fixtures in `pnpm check:selftest`.
- **Q7.5 People lookup.** `people.list` returns `id` and `name` of active members of this
  tenant, never an email, filtered by `query` (case-insensitive, start of any word of the name)
  or `ids`. `BlockRuntime.people` and the wrappers `usePeople`, `usePeopleNames` exist; the
  frozen hooks test is untouched.
- **Q7.6 Person fields show people.** The `user` case of `FieldInput` is a combobox of people
  and of `FieldValue` a name; a person who left shows the catalog text `records:user.unknown`.
- **Q7.7 Inbox procedures.** `notifications.list`, `markRead`, `archive`, `test` as design 4.1.
  Every statement carries the caller's `user_id`.
- **Q7.8 Text is built for the reader.** `renderNotification` builds title and body from
  catalog or author text; `{record}` is the label the reader's store returns. Without a
  readable record the item has the `.noRecord` title and null `typeId`, `recordId`, `link`.
  `me.get` returns `inbox.unread` (capped at 100) when the feature is on.
- **Q7.9 Preferences procedures.** `prefsGet`, `prefsSet`, `defaultsGet`, `defaultsSet` as
  design 4.1; the two `defaults` procedures need the grant `customize`; a locked kind cannot be
  changed by `prefsSet` (`VALIDATION`, code `locked`).
- **Q7.10 Recipient access.** `recipientAccess` gives the store a request of that user would
  get, by calling the same code, and null for someone who is no longer a member.
- **Q7.11 Instant email.** `notifications.deliver` sends one email per notification with
  `email_state = 'queued'` in the three moves of design 2.11, rendered in the recipient's
  `locale` under the recipient's permissions, with the link `/inbox?n=<id>`. No send happens
  inside a transaction. States end as `sent`, `skipped` or `failed`.
- **Q7.12 Digest.** `notifications.digest` sends one email per user per day at the user's hour
  in the user's time zone with at most 50 items, and never twice for the same day.
- **Q7.13 Cleanup.** `notifications.cleanup` removes notifications older than 180 days, those
  of former members, and push subscriptions with 10 or more failures, 1,000 rows per slice.
- **Q7.14 Push adapter and procedures.** `sendPush` posts without a body with the VAPID header
  (design 4.1, 2.6, 2.7); `push.subscribe` stores only endpoints allowed by `PUSH_HOSTS`
  (design 2.8) and never one that resolves to a private address; `push.unsubscribe`; the deliver
  job pushes to every subscription, deletes on `gone`, counts `failed`. `pnpm push:keys` prints
  a key pair. Without the VAPID variables push is off everywhere.
- **Q7.15 Bell and inbox.** The bell shows the count from `me.get`; `/inbox` lists, filters
  unread, marks read on open, marks all read, archives and opens the record through
  `detailHref`; `?n=<id>` scrolls to and marks that item.
- **Q7.16 Settings pages.** `/settings/notifications` (kinds by channel, digest hour, time
  zone, "Send me a test") and `/settings/notification-defaults` (grant `customize`).
- **Q7.17 Push in the app.** `sw.ts` handles `push`, `notificationclick` and the message
  `PUSH_TEXT`; `enablePush` asks for permission only after a click, updates the worker first and
  stores the neutral text; `disablePush` unsubscribes on both sides.
- **Q7.18 Browser proof.** The specs of design section 9 for T07A pass, including the
  accessibility scans of the inbox and the settings page and the push spec of the pwa
  configuration.
- **Q7.19 Isolation holds.** The ten attack cases of design section 5 (T07A) and the three job
  cases are in the isolation suite and pass; every new procedure has isolation inputs and, if
  `ProcedureMeta.effect` exists, its `effect`.
- **Q7.20 Stand-ins are named.** The lines of design section 8 for push and email are in
  `docs/HUMAN_TODO.md`; `pnpm test:live push` exists and is skipped without real keys.

## Owner rule 16: no new UI (9 December 2026)

Builder rule 16 of `autobuild/RULES.md`: no new screen, page, visual part of a block or layout
until the owner's mockups; new features are built as data, logic, API procedures and background
work, proven by API-level and unit tests. The replan of 9 December (`autobuild/PLAN_REVIEW.md`)
removed T07AS10 (bell and inbox page) and T07AS11 (settings pages), cut the button and the pwa
push spec out of T07AS12, and turned T07AS13 into a server-level integration step. Q7.15, Q7.16,
Q7.18 and the button half of Q7.17 are not built in this track: T07AS17 lists the screens and
specs in `autobuild/UI_DEFERRED.md` and the build report marks those requirements deferred. The
step outline below is the outline before the replan; `autobuild/plan.json` is the plan.

## KPIs of this track

| KPI | Target | Command |
| --- | --- | --- |
| K1 isolation | 0 leaks, with the new tables, procedures and three jobs | `pnpm kpi:k1 --gate` |
| K2 permission matrix | 100 % | `pnpm kpi:k2 --gate` |
| K4 upgrade | passes with `0700` to `0702` | `pnpm kpi:k4 --gate` |
| K3, K5, K6, K7 | not worse than the last reading on `main` | `pnpm accept:run --only kpi:k3,kpi:k5,kpi:k6,kpi:k7` |
| KN1 inbox list p95, 10,000 notifications | at most 50 ms | `pnpm test packages/server/test/notifications/kpi.test.ts` |
| KN2 `me.get` with unread count | at most 5 ms more at p95 | the same file |
| KC checks prove themselves | `notify-only` fixtures fail as written | `pnpm check:selftest` |

## What changes for people using the app

With `notifications.inbox` on: a bell with a count, an inbox page, a settings page for their
own notifications. With `notifications.email` on: emails for kinds set to email, at once or as a
daily summary. With `notifications.push` on and the keys set: a button "Turn on notifications
on this device"; the browser asks for permission after that click; a push says only that there
is something new. For everyone, with no feature key: person fields show names and are filled by
typing a name. Administrators get a page for the workspace's defaults.

## Frozen clauses changed

None. If a frozen test fails, the step stops and reports.

## Out of scope

Comments and mentions (T07C). Workflow and approval notifications (part 8). Live updates of the
bell (T06A). Email from the tenant's domain and bounces (part 9). A push with a message body.
An email to the uploader of an infected file (design section 11). SMS and chat tools.

## Decisions taken by default

- Push has no body; the device shows a stored neutral text (design 2.6).
- One VAPID key pair for the platform (design 2.7).
- The unread count rides on `me.get` (design 2.9); the bell needs no request of its own.
- Retention 180 days; digest default 07:00 UTC until the user sets a time zone; the settings
  page proposes the browser's time zone.
- `web-push` is not used (believed MPL-2.0). T07AS09 writes the VAPID token on `node:crypto`.
  It checks RFC 8030 and RFC 8292 and the push hosts in the vendors' documentation if they can
  be reached; if not, it keeps the design's values and adds the line of design section 8 to
  `docs/HUMAN_TODO.md`.
- If `ProcedureMeta.effect` does not exist when a step adds a procedure, the step leaves it out
  and T07AS14 adds it after merging `main` if it exists then.
- A subscribe with an endpoint another user of the tenant holds moves the row to the caller.

## Step outline

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| T07AS01 | Tables | build | Tenant migrations `0700`, `0701`, `0702` (design 3.1); Drizzle descriptions; row factories; `client-role.extras.json` lines; `packages/db/test/notifications-tables.test.ts`. Proven by `pnpm db:migrate`, the test, `pnpm kpi:k1 --gate` | opus, medium | fable, high (isolation) | Q7.1 |
| T07AS02 | Kinds, preferences and `notify()` | build | `packages/server/src/notifications/{kinds,prefs,notify}.ts`; the three feature keys; job definition `notifications.deliver` as a stub that marks `skipped`; check `tools/checks/notify-only.mjs` with fixtures; `packages/server/test/notifications/{notify,prefs}.test.ts`. Proven by the tests, `pnpm check:selftest` | opus, high | opus, medium | Q7.2, Q7.3, Q7.4 |
| T07AS03 | People lookup | build | `notifications/people.ts`; contract and procedure `people.list`; isolation inputs; `BlockRuntime.people`, wrappers, runtime wiring; `packages/server/test/procedures/people.test.ts`; K1 case 3. Proven by the test, `pnpm kpi:k1 --gate` | opus, medium | fable, high (permissions) | Q7.5 |
| T07AS04 | Person fields show people | build | `packages/blocks/src/fields/UserPicker.tsx`; the `user` cases of `FieldInput.tsx` and `FieldValue.tsx`; catalog keys; `packages/blocks/test/user-picker.test.tsx`. Proven by the test, `pnpm verify` | sonnet, high | opus, medium | Q7.6 |
| T07AS05 | Inbox procedures and text for the reader | build | `notifications/render.ts`; contract `notifications.ts` and handlers `list`, `markRead`, `archive`, `test`; `me.get` member `inbox`; catalog namespace `notifications`; isolation inputs; `packages/server/test/procedures/notifications.test.ts`, `notifications/render.test.ts`; K1 cases 1, 2, 6, 7. Proven by the tests, `pnpm kpi:k1 --gate` | opus, high | fable, high (permissions) | Q7.7, Q7.8 |
| T07AS06 | Preferences procedures | build | `prefsGet`, `prefsSet`, `defaultsGet`, `defaultsSet`; isolation inputs; tests in `procedures/notifications.test.ts`; K1 case 8. Proven by the test | opus, medium | opus, medium | Q7.9 |
| T07AS07 | Recipient access and instant email | build | `notifications/recipient.ts`; the email half of `packages/server/src/jobs/notifications-deliver.ts`; `emails/notification.tsx` and its locale texts; `packages/server/test/notifications/deliver.test.ts` (fake inbox, a crash between the moves, a removed member); K1 cases 9 (deliver) and 10. Proven by the test, `pnpm kpi:k1 --gate` | opus, high | fable, high (permissions) | Q7.10, Q7.11 |
| T07AS08 | Digest and cleanup | build | `jobs/notifications-digest.ts`, `jobs/notifications-cleanup.ts`, their schedules; `emails/digest.tsx`; `notifications/{digest,cleanup}.test.ts` (time zones, the same day twice, slices); K1 cases for both jobs. Proven by the tests, `pnpm kpi:k1 --gate` | opus, medium | opus, medium | Q7.12, Q7.13 |
| T07AS09 | Push adapter and procedures | build | `packages/server/src/adapters/push.ts`; contract `push.ts` and handlers; the push half of the deliver job; `tools/push/keys.mjs` and script `push:keys`; `notifications/push-adapter.test.ts` (token verified with the public key, fake service, `gone`, hosts, private addresses), `procedures/push.test.ts`; K1 cases 4, 5. Proven by the tests | opus, high | opus, high | Q7.14 |
| T07AS10 | Bell and inbox page | build | `apps/client/src/views/inbox/{Bell,InboxPage}.tsx`; `views/record-link.ts` (moved `detailHref`); route `/inbox`; the line in `shell.tsx`; catalog keys; component tests. Proven by `pnpm verify` | sonnet, high | opus, medium | Q7.15 |
| T07AS11 | Settings pages | build | `views/settings/notifications.tsx`, `notification-defaults.tsx`, their routes and menu entries; component tests. Proven by `pnpm verify` | sonnet, high | opus, medium | Q7.16 |
| T07AS12 | Push in the app | build | `apps/client/src/pwa/push.ts`; the listeners in `sw.ts`; the button on the settings page; `e2e/pwa/push.spec.ts`. Proven by the pwa suite command of `docs/HOWTO.md` | opus, high | opus, medium | Q7.17 |
| T07AS13 | Browser suites | test | `e2e/inbox.spec.ts`, `e2e/notification-settings.spec.ts`, `e2e/a11y/inbox.spec.ts`; `minPassed` raised in `tools/accept/suites.json`. Proven by `pnpm test:e2e` | opus, medium | opus, medium | Q7.18 |
| T07AS14 | Hardening | harden | Any attack case of design section 5 (T07A) not yet present; `effect` on every new procedure if the member exists; `packages/server/test/notifications/kpi.test.ts` (KN1, KN2); repairs of what the cases find. Proven by `pnpm kpi:k1 --gate`, the kpi test, `pnpm verify` | opus, high | fable, high (isolation) | Q7.19 |
| T07AS15 | Live check and stand-ins | build | Live check `push` for `pnpm test:live`; the lines of design section 8 in `docs/HUMAN_TODO.md`. Proven by `pnpm test:live push` reporting "skipped: no keys" and `pnpm verify` | sonnet, medium | opus, medium | Q7.20 |
| T07AS16 | Acceptance | accept | `pnpm accept:run --only verify,test:e2e,test:a11y,check:selftest,frozen:reviewed,e2e-gate:reviewed,kpi:k1,kpi:k2,kpi:k4 --strict`; `pnpm accept:run --only kpi:k3,kpi:k5,kpi:k6,kpi:k7`; `node tools/accept/run.mjs --floor`; the kpi test; the pwa suite; the latest run of GitHub job `e2e` read and its id recorded | opus, medium | opus, medium | all |
| T07AS17 | Documents | docs | Added lines only: `docs/ARCHITECTURE.md` (notifications, people lookup, push), `docs/RUNBOOK.md` (a stuck `sending`, a failed digest, rotating the VAPID keys), `docs/HOWTO.md` ("How to add a notification kind"), `docs/BUILD_REPORT.md`, `docs/DECISIONS.md` (design 2.6, 2.9 against decision 020), `docs/DATA_MODEL.md` names. Proven by `pnpm verify` | sonnet, medium | opus, medium | all |

Order and dependencies: T07AS01 first. T07AS02 after it. T07AS03 needs only the branch start and
may run beside T07AS01 and T07AS02; T07AS04 after T07AS03. T07AS05 after T07AS02 and T07AS03
(actor names). T07AS06 after T07AS02. T07AS07 after T07AS05 (it uses `render.ts`). T07AS08 after
T07AS07. T07AS09 after T07AS02; it does not need T07AS07, and both edit
`jobs/notifications-deliver.ts`, so they run one after the other. T07AS10 after T07AS05; T07AS11
after T07AS06; T07AS12 after T07AS09 and T07AS11. T07AS13 after T07AS10 to T07AS12. T07AS14
after every build step; T07AS15 after T07AS12; T07AS16 and T07AS17 last, in that order. The
Fable reviews sit where the reviewed change is made (tables, the lookup open to all members,
reading as another user, the final isolation pass); no step waits for them beyond its own gate.
