# Assistant rows, share 2: `read` and `write` rows of inbox.ts to workflows.ts

Read only, in the worktree `/tmp/claude-0/s/558872763876/scratchpad/tree`. Nothing was run and no
file of the tree was changed, so every finding below is **unproven** until the named test shows it.
Paths are relative to `packages/server/src/` unless they start with `packages/`.

Rule files of the share: inbox, money, notifications, offline, org, people, portalDomains,
portalSettings, portalUsers, print, push, records, registry, reports, schedule, settings, signin,
signup, staffAccess, tenants, workflowHooks, workflows. Counted in them: **51 rows of class `read`
and 9 of class `write`** (the 9 are exactly `WRITE_ROWS` of `tools/checks/assistant-actions.mjs`).
`push.ts`, `signin.ts`, `signup.ts` and `tenants.ts` hold only `never` rows; `registry.ts` holds no
row. Every one of the 60 procedures has `scope: 'tenant'` and no `access: 'lazy'` in the contract
(the only other scopes in these groups are the `app` procedures of signin, signup and tenants, all
`never`), so `offeredAction` (`assistant/run.ts:75`) offers each and the gate checks feature and
grant as for a request.

What "followed" means in the table: the handler and every helper it calls were read to the last
statement, looking for a write (`commitChange`, `insert`, `update`, `delete`), a lazily created
row, a "seen" mark, an outbound call, a model call, a signed address, and a token or secret in the
output.

## Table

| # | Procedure | Class | Handler | Followed to | Verdict |
| --- | --- | --- | --- | --- | --- |
| 1 | inbox.ai.settings.get | read | procedures/inbox.ts:273 | `aiSettingsVersion` :188 (select), `readAiSettings` (inbox/ai/settings.ts:411, select, defaults when no row; no row is created). Settings schema :322 holds texts, hours, prices, triggers; no secret. | right |
| 2 | inbox.settings.get | read | procedures/inbox.ts:301 | `publishedSchema`, `readBinding` (inbox/binding.ts:166 → binding/by-keys.ts:235, select), `resolveBinding` (pure). Output: type and field ids, issue codes. | right |
| 3 | inbox.channels.list | read | procedures/inbox.ts:323 | `listChannels` (inbox/channels/store.ts:212, one select) → `channelSummary` :176: secret **names** only, never the box. `settings` of a mailbox: hosts, ports, user names, `loopToken` (inbox/email/config.ts:62-66: sent in a header of every mail, "not a secret"). No network. | right |
| 4 | inbox.conversations.list | read | procedures/inbox.ts:380 | `boundInbox` (inbox/leads.ts:42), caller's `store.list`, `conversationItems` :233 → `threadStates` :102 (select for ids the store returned). Cursor is the store's (`packages/records/src/store/cursor.ts:38`: id of the last row shown), so `rowsGrounds` names all. | right |
| 5 | inbox.conversations.get | read | procedures/inbox.ts:392 | `readableConversation` (inbox/leads.ts:316, caller's `store.get`), `conversationItems`. No read mark. | right |
| 6 | inbox.messages.list | read | procedures/inbox.ts:424 | `conversationMessages` (inbox/leads.ts:330): caller's `store.get` and `store.list`, `threadStates`, `deliveryStates` :138 (selects). No read mark, no file address. `overflow` is right (`conversationId` without type). | right |
| 7 | inbox.leads.list | read | procedures/inbox.ts:471 | `listLeads` (inbox/leads.ts:585): `store.list`, or `unreadLeads` :641 (`unreadStates` select, `store.getMany`), `leadItems` :271 → `leadStates` :178. `pageGrounds` answers `overflow` when the unread cursor names a lead the filter left out (:641-705); both cursor forms are base64url JSON with `id`. | right |
| 8 | inbox.leads.timeline | read | procedures/inbox.ts:476 | `leadTimeline` (inbox/leads.ts:707): `store.get`, `leadConversations` :379, `store.list`, `threadStates`, `deliveryStates`. No read mark (the unread count is touched only by `markLeadRead`). | right |
| 9 | inbox.leads.markRead | write | procedures/inbox.ts:483 | `markLeadRead` (inbox/leads.ts:737): one `commitChange`, `unread_count = 0` for every member, audit `inbox.lead.read`, event `inbox.lead.read` (no reader of that topic in `packages/`). Nothing sets the count back but a new inbound message (inbox/ingest.ts:625). No `covers`: always asked. | see F3 (correction: `always`, or record the exception) |
| 10 | money.context | read | procedures/money.ts:92 | `listEntitiesFor` (money/entities.ts:403 → `listEntities`, select; `ensureDefaultEntity` is called only by `provision.ts:195`), `usableCurrencies`. | right |
| 11 | money.currencies.list | read | procedures/money.ts:145 | `currencyList` :53: `enabledCurrencies`, `usableCurrencies` (selects). | right |
| 12 | money.entities.list | read | procedures/money.ts:117 | `listEntitiesFor`, `ctx.limits`. Legal entities are rows of `tenant.legal_entities`, not records: `none` holds. | right |
| 13 | money.rates.list | read | procedures/money.ts:159 | `listRates` (money/manual-rates.ts, select with cursor). | right |
| 14 | money.rates.table | read | procedures/money.ts:166 | `ratesTable` (money/rates-table.ts:52): `defaultEntity`, `usableCurrencies`, `rateSourceFor` (money/rates.ts): manual rates by select, ECB rows through the platform function `fx_rates_on`, kept 10 minutes in process memory. No fetch from outside (`fx-fetch.ts` is a job), nothing stored. | right |
| 15 | notifications.defaultsGet | read | procedures/notifications.ts:485 | `readDefaults`, `readUserSettings` (notifications/prefs.ts:182, :233, selects). | right |
| 16 | notifications.list | read | procedures/notifications.ts:230 | One read tx (page, `readUserSettings`, `unreadCount` :82), `renderMany` (notifications/render.ts:214: caller's `store.getMany` + `labels`, `listPeople`). No row is marked read. A record the caller cannot read: neutral title, `typeId`, `recordId`, `link` null (:281-298). `link` is an in-app path (`/approvals/<id>`, `/outputs`, `/settings/connections`; notifications/kinds.ts:106, :160, :225). Author text is the workflow step's own language map (workflows/steps/notify.ts:101), not record values. Grounds name each readable record. | right |
| 17 | notifications.prefsGet | read | procedures/notifications.ts:395 | `effectiveChannels`, `readUserSettings`, `readDefaults` (selects; no row created), `vapidConfig`: the **public** push key only. | right |
| 18 | notifications.archive | write | procedures/notifications.ts:349 | One `commitChange`: `archived_at = now()` on the caller's own rows (`user_id`), audit count, event with ids. No statement in the tree sets `archived_at` back (`list` :241 leaves archived rows out for good). No `covers`: always asked. | see F3 |
| 19 | notifications.markRead | write | procedures/notifications.ts:310 | One `commitChange` on the caller's own rows; with `ids` it is undone by `read: false`; with `all: true` the audit row and the event hold a count only (:338-343), so which rows were unread is lost. No `covers`. | right; note in F3 |
| 20 | notifications.prefsSet | write | procedures/notifications.ts:434 | One `commitChange`: `writePrefs`, `writeUserSettings` for the caller (`t.user.id`); refused for a kind the workspace locked. Takes no address and no push registration; undone by a second call. No `covers`. | right |
| 21 | offline.devices | read | procedures/offline.ts:109 | `listMine` (offline/devices.ts:159, select, own `user_id`). Output: id, label, times. The id is no key: nothing outside `offline/devices.ts` and `offline/settings.ts` reads `tenant.offline_devices`. | right (D4 names only `offline.enroll` and `device.*` as `never`) |
| 22 | offline.devicesAll | read | procedures/offline.ts:114 | `listAll` (offline/devices.ts:171, select); grant `manageMembers` at the gate. | right |
| 23 | offline.policy | read | procedures/offline.ts:85 | `readSettings` (offline/settings.ts:154, read tx; no row created), `eligibilityOf` (pure), `readableWorkingSets` :47. `overflow` is right (a filter can hold a record id). | right |
| 24 | offline.settingsGet | read | procedures/offline.ts:60 | `readSettings`. | right |
| 25 | org.groupsList | read | procedures/org.ts:102 | `holdsGrant`, `listGroups` (packages/permissions/src/server/org.ts:795, read). | right |
| 26 | org.membershipGet | read | procedures/org.ts:72 | `findMember` (sign-in library, asked with the request's headers), `getMembership` (…/org.ts:517, read). | right |
| 27 | org.unitsList | read | procedures/org.ts:61 | `listOrgUnits` (…/org.ts:167, read). | right |
| 28 | people.list | read | procedures/people.ts:10 | `listPeople` (notifications/people.ts:99): members of the request's tenant, `{ id, name }` only. | right |
| 29 | portalDomains.list | read | procedures/portal-domains.ts:21 | `listDomainsOn` (custom-domains.ts:316) → for **each pending** name `recordOf` :300 → `checkDomain` (adapters/hosting.ts:257) → `providerCheck` :193: `GET` the project domain, **`POST …/verify`** (:205) when it is not verified, `GET …/config`, all with the platform's hosting token (:180). Nothing is stored on our side. | see F1 (correction: no provider call for a `read`, or class `always`) |
| 30 | portalSettings.get | read | procedures/portal-settings.ts:44 | `readPortalSettings` (select; defaults when no row), `tenantPortalUrl` :35 (platform read; the portal's public address). | right |
| 31 | portalUsers.list | read | procedures/portal-users.ts:294 | One read tx (`PAGE` :58), `labelsOf` (caller's store), `toRow`. No code, session or invitation link in a row. Grounds name each linked record, also one the caller cannot read (the stricter side: the answer is then withheld later). | right |
| 32 | print.emailPreview | read | procedures/print.ts:322 | `findTemplate`, `buildPrint` (print/build.ts, print/load.ts: caller's store only; no `commitChange`, `insert` or `update` in build.ts, load.ts, images.ts, email.ts, template.ts), `emailOf` (pure). Nothing sent. | right |
| 33 | print.outputGet | read | procedures/print.ts:430 | `readOutput` (print/outputs.ts:185, select with `user_id`), `outputOf` :150: page title from the configuration, state, codes; no record id, no address. | right |
| 34 | print.outputList | read | procedures/print.ts:439 | `listOutputs` (print/outputs.ts:366, select with `user_id`); no state is changed on read. | right |
| 35 | print.preview | read | procedures/print.ts:275 | `templateOf`, `brandingOf` (branding.ts:21, read), `buildPrint`. Images are read as bytes and inlined (print/images.ts:1-18), never as a signed address. No number is taken, no file made. | right |
| 36 | print.templates | read | procedures/print.ts:268 | `listTemplates` over `ctx.config` (pure). | right |
| 37 | print.outputAttach | write | procedures/print.ts:482 | `ownOutput`, caller's `store.get`, `copyAllowed` (print/outputs.ts:422), `attachableField` :209, then `attachStart` :522, the caller's `store.update` (a record save: audit, `record.updated`, so workflows can start), `attachFinish` :564, `attachUndo` :611 on failure. Stays in the workspace. No `covers`: always asked. | right |
| 38 | print.render | write | procedures/print.ts:356 | One `commitChange`: `lockRequester`, `claimCommand`, `refuseTooMany` (10), `createOutput` for `user.id`, audit, event, job `print.render` (jobs/print-render.ts: renders as the person through the platform's own Gotenberg, adapters/pdf.ts; writes the file row; tells nobody). No `covers`. | right |
| 39 | records.list | read | procedures/records.ts:51 | `list` (packages/records/src/store/list.ts): read tx, `countIndexPlan` (a counter in memory), cursor of the last row shown. | right |
| 40 | records.get | read | procedures/records.ts:54 | `get` (packages/records/src/store/get.ts): read only; no "viewed" row. | right |
| 41 | records.totals | read | procedures/records.ts:57 | `totals` (…/store/totals.ts:492; the totals memory, at most 60 s, key holds the access rule), or `convertedTotals` (money/convert-totals.ts: caller's `store.totals`, then the rate source of row 14). `overflow` is right (a group key can be a record id). | right |
| 42 | records.labels | read | procedures/records.ts:67 | `labels` (…/store/labels.ts, read). Grounds from the keys of the output. | right |
| 43 | records.computed | read | procedures/records.ts:89 | `readComputed` (…/store/computed.ts:1593): `reader.getMany`, `evalOnRecords` through the caller's own store; writes nothing (the writes of that file are in the job functions). | right |
| 44 | records.search | read | procedures/search.ts:38 | Select on `tenant.search_index`, `store.getMany`, match again on visible fields. No query is logged. | right |
| 45 | records.history | read | procedures/records.ts:94 | `history` (…/store/history.ts, read). Grounds: the record of the input and each `cause` with a type. | right |
| 46 | records.importStatus | read | procedures/csv.ts:371 | `ownImport` (select, `created_by`). `errors[].message` is a code in every writer: procedures/csv-import.ts:230-258 (`too_many_cells`, `invalid_type`, `invalid_format`, `invalid_id`), `rowErrors` :293 (`i.code`, `forbidden`, `not_found`, `conflict`), jobs/records-import.ts:298-392. `none` holds. | right |
| 47 | records.uniqueStatus | read | procedures/records-unique.ts:49 | `publishedSchema`, one select, `store.getMany` cuts the sample to readable ids. Grounds name them. | right |
| 48 | records.create | write (`covers`) | procedures/records.ts:70 | `create` (…/store/write.ts:232-405): one `commitChange`, `afterSave` (after-write.ts:36: search index, record index, links, unique keys, files, history), event `record.created`. Readers of `record.*`: `workflows.trigger`, `formula.recompute`, `records.links.apply`, each registered as a reaction; plus `access`, `schedule`, `inbox`. `recordCovers` (rules/records.ts:103-117) refuses any member beside `typeId`, `id`, `values`, `commandId`, `expectedVersion`. | row right; see F2 for the `access` reaction on a create |
| 49 | records.update | write (`covers`) | procedures/records.ts:76 | `update` (…/store/write.ts:477-600): as row 48 with `record.updated`; `access` reaction answers for the saved fields (assistant/access.ts:38-46). | right (note N3) |
| 50 | reports.export | write | procedures/reports.ts:155 | `checkVars`, one `commitChange` (lock, command, count, `createOutput` with `source: 'report'` for `user.id`), job `reports.export.<format>`; the job tells the person with `report.ready` or `report.failed` (jobs/reports-export.ts:159-165). The file's address is `print.outputDownload` only (`never`). No `covers`. | right (note N4) |
| 51 | schedule.bookings.upcoming | read | procedures/schedule.ts:241 | `boundSchedule`, `upcomingBookings` (schedule/book.ts:305, caller's `store.list`). Booking fields (schedule/binding.ts:31-42) hold no cancel or reschedule address. | right |
| 52 | schedule.settings.get | read | procedures/schedule.ts:137 | `readScheduleSettings` (schedule/settings.ts:54, select), `bindingOf` :97, `readCalendly` (schedule/calendly.ts:140, select) → `calendlyOf` :108 answers the connection id, time and code only (route key, subscription URI and signing box stay inside). No call to Calendly. | right |
| 53 | schedule.slots | read | procedures/schedule.ts:179 | `scheduleSlots` (schedule/slots.ts:144): caller's `store.list` of busy bookings, then pure. No hold is written. | right |
| 54 | settings.module.get | read | procedures/settings.ts:91 | `viewOf` :52: reader `view` and `resolve` (settings-module/resolver.ts, no write). Only `shellSettings` is declared (settings-module/modules.ts:9); no secret setting exists. | right |
| 55 | staffAccess.list | read | procedures/staff-access.ts:33 | One read tx on `tenant.staff_access`, `userNames`. Names and times; no session id or token. | right |
| 56 | workflowHooks.list | read | procedures/workflow-hooks.ts:36 | `listHooks` (select; the secret box is not read), `hooksBase`. The address needs a signature made with the secret: `receiveHook` (workflows/hooks.ts:414) answers 404 without it, so the address does not work by itself. | right |
| 57 | workflows.check | read | procedures/workflows.ts:557 | `draftWithLayers`, `loadConfigInput`, `holderAttributes`, `getUserRoleIds` (reads), `workflowCheck` :170 (pure). | right |
| 58 | workflows.list | read | procedures/workflows.ts:582 | `localeOf`, `publishedConfig`, one read tx with `monthUsage`, `dayUsage` (workflows/usage.ts:71, :80: sums; the row of zeros is written only by `lockUsage`). | right |
| 59 | workflows.runs | read | procedures/workflows.ts:638 | One select, `runItems` :315: `readableRecords` (caller's store), names. `record` is null unless readable; grounds name it. | right |
| 60 | workflows.runGet | read | procedures/workflows.ts:675 | `runWithSteps` :434 (read tx), `runItems`, `stepItems` :465 → `reducedOutput` :384: branch, approval id, decision, readable record id, mail status code, HTTP status, waited; no connector output, no secret. | right |

## Findings (all unproven)

### F1. `portalDomains.list` asks the hosting provider, with a `POST`, on every call. Severity: low.

- Row: `assistant/rules/portalDomains.ts:5-11`, class `read`.
- Path: `procedures/portal-domains.ts:21-24` → `custom-domains.ts:316-325` (`listDomainsOn`) →
  `custom-domains.ts:300-308` (`recordOf`, once per pending name) → `adapters/hosting.ts:257-263`
  (`checkDomain`) → `adapters/hosting.ts:193-226` (`providerCheck`): `GET` at :194,
  `POST <domain>/verify` at :205, `GET /v6/domains/<name>/config` at :214, each with
  `authorization: Bearer <platform token>` (:177-184).
- Why: a `read` runs without a question, also in a turn that injected text steers, and must send
  nothing. This one makes up to three calls to a third party per pending name with the platform's
  own token, and one of them asks the provider to verify the name: the half of
  `portalDomains.verify` that happens at the provider, and that procedure is `always`. The
  provider's limit for that token is shared by all tenants. Our own row stays `pending`, which is
  why this is low and not higher.
- Test: a tenant with `portal.domains`, a member with `customize`, one pending portal name, and a
  stand-in for `fetch` with `HOSTING_API_TOKEN` and the portal project set; `runAction(ctx, 'portalDomains.list', undefined,
  'none')`; assert that no request left the process (today: three, one of them `POST`).
- Correction: answer the stored row without asking the provider when nobody asked for a check, or
  make the row `always`. `domains.list` (not in this share) uses the same `listDomainsOn`
  (`custom-domains.ts:329`).

### F2. A create saved without asking can change who sees another record. Severity: medium.

- Row: `assistant/rules/records.ts:157-164` (`records.create`, `covers` at :163). The cause is in
  the helper the unasked path depends on, not in the row: `assistant/access.ts:33`,
  `if (event === 'created') return false;`.
- Why: the same file says, for an update, that a computed field a role's rule compares "can take
  its value from any field, also of a record of another type" (:41-42) and answers yes for every
  type then. A create feeds such a field just as an update does: with a field on type A computed
  from records of type B (a count or a sum over the B records that point at it) and a role rule
  "read A when that field > 0", a new B record moves an A record into that role's sight. The
  comment "A create is no change of access: the record is new, and nobody saw it before" (:4-5) is
  true of the new record only. `formula.recompute` is registered as "never a reason to ask"
  (`jobs/formula-recompute.ts:140-142`), so nothing else catches it. Changing access is `always`.
- Test: a configuration with types A and B, A's field computed from B (stored, mode `job`), a role
  whose `read` rule on A compares that field; `reactsTo(ctx, B.id, 'created')` must be true
  (today, with no workflow, inbox or schedule on B: false). End to end: with `assistant.autosave`,
  the switch off and a permit that covers the create, `decide` must say `ask`.
- Correction: in `access.ts`, run the computed-field test (:41-42) before the early return for
  `created`.

### F3. Three `write` rows do something no procedure changes back. Severity: low.

- `notifications.archive`: `assistant/rules/notifications.ts:35-41`; handler
  `procedures/notifications.ts:349-372`. No statement in `packages/server/src` or the contract sets
  `archived_at` to null again for a notification, and `notifications.list` leaves archived rows out
  (:241). For the user it is a delete.
- `inbox.leads.markRead`: `assistant/rules/inbox.ts:163-169`; `inbox/leads.ts:737-763`. The unread
  count is the lead's, shared by every member ("for everybody" in the row's own text), and only a
  new inbound message raises it again (`inbox/ingest.ts:625`); there is no "mark unread".
- `notifications.markRead` with `all: true`: `procedures/notifications.ts:310-346`; the rows that
  were unread are not kept anywhere (:338-343), so "unread" for exactly those cannot be restored.
- Why: D4 defines `write` as "can be seen and changed back", and "in doubt the stricter class".
  D4 also names these three as `write`, so this is a difference inside D4, not a slip of the rows.
  There is no difference in behaviour today: none has `covers`, and a `write` row without `covers`
  is asked every time (`assistant/run.ts:94-105`, `assistant/decide.ts:46-56`). It starts to
  matter the day one of them gets `covers`.
- Test: for each, run the action confirmed, then try to restore the state before with every
  procedure of the group; assert the state before is reached (fails for the two first, and for
  `markRead` with `all`). Or a unit test of the check: a row of `WRITE_ROWS` needs a named
  procedure that undoes it.
- Correction: class `always` for `notifications.archive` and `inbox.leads.markRead` (and their
  removal from `WRITE_ROWS`), or one line in `docs/DECISIONS.md` that these stay `write` and never
  get `covers`.

## Checked and found right (grounds, secrets, links)

- Grounds `none`: every such row (1-3, 10-15, 17, 21, 22, 25-30, 33, 34, 36, 46, 52, 54-58) answers
  configuration, settings, people, devices, legal entities, rates or codes; none carries a record id
  or a record's value. Row 46 was checked writer by writer because its `message` is a free string
  in the contract.
- Grounds by function (4, 5, 7, 16, 31, 39, 40, 42, 44, 45, 47, 51, 59): each names the rows or
  references of its output. Cursors hold only the id of a row shown, or the helper answers
  `overflow` (row 7).
- No `read` row returns a secret, a session, a code or an address that works by itself: channel
  secrets by name only (3), the hook address needs a signature (56), outputs without a download
  address (33, 34), notification links are in-app paths (16), preview images are inlined (35).
- No `read` row writes, marks anything as seen, creates a row on first read, or calls a model.
  The one outbound call is F1.

## Notes (not findings)

- N1. Class `write` and class `always` behave the same for the seven `write` rows without
  `covers`; only `records.create` and `records.update` can run unasked.
- N2. `records.list`, `.get`, `.search` and `.history` return stored computed fields, whose values
  come from other records, and name only the row; `records.computed` is `overflow`. This is
  consistent: a stored value belongs to the row and any reader of the row gets it now, while a
  value computed on read depends on what the caller could read at that moment. The limit for link
  fields is written in `assistant/rules/grounds.ts:5-6`.
- N3. An id taken out of an attachment field by `records.update` cannot be put back: the file is
  marked detached (`packages/records/src/store/attachments.ts:70-76`) and a claim needs
  `record_id is null` (:85-92). Not reachable unasked today: a permit made from words reads no
  attachment field (`assistant/permit.ts:321-343`). A permit made from a file (TAS2) must not
  cover such a save.
- N4. `reports.export` ends in a notification to the person who asked. By default it stays in the
  inbox (`notifications/kinds.ts:228-234`); it goes out as e-mail or push only where that person's
  own settings or the workspace's defaults say so. `notifications.test` is `always` for sending
  the same person a mail (`assistant/rules/notifications.ts:62-67`); here the row is asked anyway.
- N5. The portal reads no record in this tree (`portal/rpc.ts:120`, `store: null`). When it does,
  it has to register a reaction, or a save without a question shows to people outside the
  workspace.
