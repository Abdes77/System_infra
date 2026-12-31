# TAS8S11r: independent review of the whole track (reviewer, 25 December 2026)

Read at `82f7a8ce4` (after both merges of `main` and the repairs F-90 to F-94). One finding, repaired with a case that failed first (F-95, low). Nothing else was changed in the code.

**How I read.** The brief, design part 46 (D3 to D6, 4.1, 5.1 to 5.4) and clause 5.7, then the code of the eight points from the track's diff against `main` (`b0f3c081f`), without `autobuild/`. The reports under `autobuild/reports/` I opened only after my own findings. Before that I had seen the lines of TAS8S11r in `docs/DECISIONS.md` and the titles in `docs/security/findings.json`, because they are part of the diff.

## Finding

| Id | Severity | What | Repair |
| --- | --- | --- | --- |
| F-95 | low | The reaction `access` (F-40) looked at the rules of `read`, `update` and `delete` only. A role can also give a named action a rule of its own with `when` and `via` (`actions.export`: who may export a record as CSV or PDF, `docs/contracts/permissions.md` 1.3). An unasked `records.update` of a field such a rule names moved the record into or out of what a role may export, and `reactsTo` said no. | `decidingFields` in `packages/server/src/assistant/access.ts` also reads the rule of every named action that allows. Case `F-95` in `packages/server/test/assistant/reactions.test.ts` (a `when` and a `via`; no reaction for another field, another type, a create, or an action that allows nothing). It failed before the repair: "expected false to be true". Recorded in `docs/security/findings.json`, `findings.lock.json`, `docs/BUILD_REPORT.md` (by its command) and one line at the end of `docs/DECISIONS.md`. |

## The eight points

### 1. `gate.ts` against the old `rpcStage`, and both merges of `main`

Read: `packages/server/src/middleware/gate.ts`, `rpc.ts` at HEAD, and `git diff b0f3c081f..HEAD` of `middleware/`, `context.ts` and `api-keys/`.
The diff against `main` is exactly this: the four checks at the end of `authorizeInState` (stage, feature, access, grant, quota) are now the one call of `gateProcedure`, in the same order with the same codes; `holdsGrant` is split into a plain `grantHeld` and the old function; `busyRefusal` is `main`'s two lines as a function. Session, switched-off sign-in, front door, both rate buckets, scope, membership and "tenant not active" are `main`'s lines, untouched. The quota reads `ctx.runtime.limits` where it read `ctx.limits`; the request path sets both from the same value. A lazy procedure still gets `buildAccess` and no grant. `api-keys/stage.ts` and `portal/rpc.ts` are unchanged from `main`; the only change under `api-keys/` is the new read `rolesOfWorkingKeys`.
Tried: nothing new; the parity test (`parity.test.ts`, 305 procedures in 16 cells through both doors) ran in the KPI gate: 8752 of 8752 the same.
Verdict: right. Nothing a request had before is missing. Both merges are right for sign-in, permissions, tenant isolation and API keys.

### 2. Rows

Read: the class, effect, grant, feature and scope of all 305 rows from the registry and the contract; the member names of every output of the 94 `read` rows and of every input and output of the `write` and `always` rows, looking for a secret or a link; the handlers of the rows where a save, a send, a call outside or a secret seemed possible (`inbox.*` reads, `knowledge.search`, `schedule.slots`, `billing.status`, `.plans`, `.preview`, `connections.oauth.status`, `emailSuppressions.check`, `formulas.status`, `notifications.list`, `.prefsGet`, `members.list`, `limits.status`, `money.context`, `workflowHooks.list`, `files.*`). I did not read all 94 handlers line by line; what covers the rest is `grounds.test.ts`, which runs every `read` row on data, compares a fingerprint of the whole tenant before and after, and watches every request to the outside. I read that test: it is honest.
Verdict: every `read` and `write` row is right (lists below). The closed list of nine in the check is right. No `always` row takes or returns a secret or a link that works by itself (`inbox.widget.rotateKey` does not answer the new secret; `members.invite` answers no link). `domains.list`, `portalDomains.list`, `schedule.calendars.list` and `dataSources.rows` are `always` although their effect is `read`, and `me.get`, `audit.list`, `apiKeys.*`, `webhooks.list` are `never`: all on the stricter side, with their reasons in `docs/DECISIONS.md`.

### 3. `decide`, `permitCovers`, `readPermit`, `resolveName`, `resolvePerson`

Read: `decide.ts`, `permit.ts`, `permit-forms.ts`, `resolve.ts`, `rules/records.ts` (`recordCovers`), whole.
What makes it safe: the permit is made from the typed text and the looked-up names alone. The model's answer is read only by `isAnswer`, which can refuse and can add nothing. Every doubt ends in "ask": a second typed part or a mark for other text, a question mark, a line break, more than one result among all readings, a reading without a result, a name that is missing from the map, a shorter name that is there.
Tried, with a harness that gives `readPermit` every answer a model could give (every stretch of the message as record and as piece, every field, both kinds, with and without type): about 90 sentences in three worlds of data. No permit came out that the sentence does not say. F-94 in particular, which had no independent reading: with "Acme" beside "Acme ASAP", "Anna Berg" beside "Anna Berg ASAP", "Roof" beside "Roof TOO" and "Nordic Group" beside "Bosch Nordic Group", all eleven forms ask, the quoted name is saved, and with the longer name alone it is taken as typed (the documented limit). `namesIn` and `readPermit` agree on which names are needed: where `namesIn` does not ask for a shorter name, `readPermit` gives no permit anyway.
The update without a type (D6 as TAS8S08cr read it): safe. The name must be the only one among all types the user may read, a type whose answer is missing or unclear stops it, and a record of that name in a second type stops it also when it lacks the field. That is stricter than "one of the type".
`permitCovers` compares kind, type, record and each field with its value as exact texts, refuses an object with a getter, another prototype or a member nobody knows, and `takeCovered` takes the entry before anything is waited for. `decide` compares each condition with the one value that lets it pass.
`resolveName` reads with the caller's store, folds case in the database with ICU (`lower(... collate "und-x-icu")`), stops at 50 rows, and counts a twin that only looks the same.
Verdict: right. No finding.

### 4. `reactsTo`

Read: `reactions.ts`, `assistant/access.ts`, `assistant/api-keys.ts`, `webhooks/reaction.ts`, the registrations in `jobs/`, `inbox/sweep.ts`, `schedule/`, every `onEvent`, `outboxHandlers` key and `defineSchedule` of `packages/server/src`, and where jobs are defined outside it (only `packages/server-admin/src/jobs/tenant-restore.ts`, which reads no record event).
Tried: F-95 (above). Looked for an `always` effect a plain update can have: a booking and a conversation are covered by the stored bindings, an approval and a waiting run by the open runs, a webhook also by a call that still waits. Looked for a job that polls: a workflow on a schedule cannot read a record it did not make (its formulas name no record and `updateRecord` declares no variable), notifications come from workflows, comments, approvals and imports only, and the reply to customers reads the bound inbox and schedule types. No reader of record events is missing from the registry; a process that did not load all eleven names answers yes.
Verdict: right after F-95.

### 5. `runAction`

Read: `run.ts`, `find.ts`, `card.ts`, `names.ts`.
`outsideAssistant` is the first line of `runAction`, `findActions` and `cardOf` and refuses a support session, either preview header, an API key and a context without member, tenant or store before anything is read. `approves`: `none` only for `read`, `permit` for `read` and for a `write` row with `covers`, never for `always`; an unknown word approves nothing. The mode is asked before the handler; a word nobody knows stops. Scope and lazy access are judged by `offeredAction` whatever the row says. Caches: the index of `findActions` and `contractProcedures` hold nothing of a context and `findActions` hands out copies; a card reader lives for one card; `callAsUser` copies the context; the two `WeakMap`s of `permit.ts` hold what follows from the message and the schema object alone.
Verdict: right. No finding.

### 6. Who may set the mode, and the user's own switch

Read: `mode.ts`, `platform-api.ts` (`readWithin`, `assistant_mode`), migrations 4600 and 4601, `procedures/assistant.ts`, `server-admin/src/procedures/assistant-switch.ts`.
Only staff with `jobs.manage` write the mode, in one transaction with the audit row. The client role holds nothing on the table and reads one word through the function. A mode that cannot be read: the last value for less than five minutes, then `off`; never read at all: `off`; reported once a minute. The read is cancelled after 4 s and gives its connection back only when the cancel is served (F-46), so the open point on the pool is closed. Only `assistant.settingsSet` writes `tenant.assistant_settings`, always the caller's own row, refused for a support session and a preview, and "do not ask" refused without `assistant.autosave`. Its row is `never`, so the assistant cannot change it.
Verdict: right. No finding.

### 7. Cards and results

Read: `card.ts`, `names.ts`, `rules/records.ts` (`recordCard`, `removalCard`), the other rows with a card of their own, `forModel` and `issuesOf` in `run.ts`, `unseen.ts`.
A member that is not in `used` gets a row; an input with a member the contract drops, an id without a name and a bare id hide the card. Every name is read behind the gate (`callAsUser`), through the caller's store or from the caller's configuration. A failure answers code and issues, never the message of the error, the input, or the stored record of a conflict. `grounds`: named by the row, and `overflow` for every row behind a grant.
Verdict: right. No finding.

### 8. The walls of design 5.3

1 (only what the user may): the gate and the same handler, proven by the parity test. 2 (`always` and `never` depend on neither model nor switch): `offeredAction` and `approves` read the row alone; `decide` runs only a `write`. 4 (the card is the server's): point 7. 8 (all tenants on `ask_always` within 10 s): 5 s of cache and at most 4 s for a read; `runAction` refuses `permit` in that mode. A process whose reads fail keeps its last value for up to five minutes; that is the design.
Verdict: hold for this track.

## Points earlier reviews left open

- Reads of the mode that hang: closed (F-46), read again above.
- Link fields in `grounds`: no fault. Whoever reads the record sees the id in its field, a hidden field changes the access digest, and a name comes only from a call that names the linked record.
- `forModel` with two equal keys: both kept. Ranking of `findActions`: no safety matter, for TAS1 to measure.
- An update that names no type: safe (point 3).
- Create or update, and which field: no longer the model's word; the form of the sentence says it.
- "Acme" inside "Acme Nordic": asked, also the other way round (F-41, F-94).
- Text pasted against a typed part: asked; any message with other text beside the typed part has no permit.
- `meansOpen`: gone; the open record needs a word for "this".
- `permit` for a `write` row without `covers`: refused in `approves` (F-45).
- A run that already waits: counted (F-39).
- A field that decides who may read: counted (F-40, F-51), and now also for a named action (F-95).

## Every `write` row

| Row | Unasked? | Verdict |
| --- | --- | --- |
| `records.create` | with a permit, when nothing reacts | right |
| `records.update` | with a permit, when nothing reacts | right |
| `print.render` | never (no `covers`) | right |
| `print.outputAttach` | never (no `covers`) | right |
| `reports.export` | never (no `covers`) | right |
| `notifications.archive` | never (no `covers`) | right; nothing changes it back, the reason is in `docs/DECISIONS.md` |
| `notifications.markRead` | never (no `covers`) | right; with `all` nothing changes it back, the same line |
| `notifications.prefsSet` | never (no `covers`) | right |
| `inbox.leads.markRead` | never (no `covers`) | right; for everybody and without a way back, the same line. It must never get `covers` |

## Every `read` row

"Behind a grant: yes" means the grounds are `overflow` when it runs, whatever the row says.

| Row | Behind a grant | Grounds of the row | Verdict |
| --- | --- | --- | --- |
| `access.explain` | yes | overflow | right |
| `approvals.get` | none | named | right |
| `approvals.list` | none | named | right |
| `billing.plans` | none | overflow | right |
| `billing.preview` | none | overflow | right |
| `billing.status` | none | overflow | right |
| `builder.versions` | yes | none | right |
| `comments.list` | none | named | right |
| `connections.calls` | yes | overflow | right |
| `connections.list` | yes | none | right |
| `connections.oauth.status` | yes | none | right |
| `connections.types` | yes | none | right |
| `design.settingsGet` | yes | none | right |
| `emailDomains.list` | yes | none | right |
| `emailLog.list` | yes | overflow | right |
| `emailSenders.list` | yes | none | right |
| `emailSettings.get` | yes | none | right |
| `emailSuppressions.check` | yes | none | right |
| `files.info` | none | named | right |
| `files.pending` | none | none | right |
| `finance.tax.codes.list` | none | none | right |
| `finance.tax.registrations.list` | yes | none | right |
| `finance.tax.settings.get` | none | none | right |
| `finance.vat.history` | yes | overflow | right |
| `formulas.check` | yes | none | right |
| `formulas.functions` | none | none | right |
| `formulas.plans` | none | none | right |
| `formulas.status` | yes | none | right |
| `importSchedules.list` | yes | overflow | right |
| `inbox.ai.settings.get` | yes | none | right |
| `inbox.channels.list` | yes | none | right |
| `inbox.conversations.get` | none | named | right |
| `inbox.conversations.list` | none | named | right |
| `inbox.conversations.replyOptions` | none | overflow | right |
| `inbox.leads.list` | none | named | right |
| `inbox.leads.timeline` | none | overflow | right |
| `inbox.messages.list` | none | overflow | right |
| `inbox.settings.get` | yes | none | right |
| `inbox.whatsapp.templates.list` | yes | none | right |
| `knowledge.items.list` | yes | none | right |
| `knowledge.playbook.get` | yes | none | right |
| `knowledge.search` | none | none | right |
| `knowledge.sources.list` | yes | none | right |
| `limits.status` | yes | none | right |
| `members.list` | yes | none | right |
| `money.context` | none | none | right |
| `money.currencies.list` | none | none | right |
| `money.entities.list` | yes | none | right |
| `money.numbering.list` | yes | overflow | right |
| `money.packs.defaults` | none | none | right |
| `money.packs.list` | none | none | right |
| `money.packs.status` | none | none | right |
| `money.rates.list` | yes | none | right |
| `money.rates.table` | none | none | right |
| `notifications.defaultsGet` | yes | none | right |
| `notifications.list` | none | named | right |
| `notifications.prefsGet` | none | none | right |
| `offline.devices` | none | none | right |
| `offline.devicesAll` | yes | none | right |
| `offline.policy` | none | overflow | right |
| `offline.settingsGet` | yes | overflow | right |
| `org.groupsList` | none | none | right |
| `org.membershipGet` | yes | none | right |
| `org.unitsList` | none | none | right |
| `people.list` | none | none | right |
| `portalSettings.get` | yes | none | right |
| `portalUsers.list` | yes | named | right |
| `print.emailPreview` | none | overflow | right |
| `print.outputGet` | none | none | right |
| `print.outputList` | none | none | right |
| `print.preview` | none | overflow | right |
| `print.templates` | none | none | right |
| `records.computed` | none | overflow | right |
| `records.get` | none | named | right |
| `records.history` | none | named | right |
| `records.importStatus` | none | none | right |
| `records.labels` | none | named | right |
| `records.list` | none | named | right |
| `records.search` | none | named | right |
| `records.totals` | none | overflow | right |
| `records.uniqueStatus` | yes | named | right |
| `schedule.bookings.upcoming` | none | named | right |
| `schedule.settings.get` | yes | none | right |
| `schedule.slots` | none | overflow | right |
| `screens.check` | none | overflow | right |
| `settings.module.get` | yes | none | right |
| `staffAccess.list` | yes | none | right |
| `webhooks.deliveries` | yes | overflow | right |
| `webhooks.events` | yes | none | right |
| `workflowHooks.list` | yes | none | right |
| `workflows.check` | yes | none | right |
| `workflows.list` | yes | none | right |
| `workflows.runGet` | yes | overflow | right |
| `workflows.runs` | yes | named | right |

## Frozen contract files

Changed between the step's start (`c9055b6fd`) and HEAD, each by its full path. All of it came in through the two merges of `main`; no commit of the step itself (the track's own line without the merges) touched a frozen file or any other path the builder was not allowed to change. I changed none.

Different from `main` (`b0f3c081f`) at HEAD, the track's own:

- `docs/contracts/permissions.md`: clause 5.7, added by TAS8S10br. The merges put it beside `main`'s 5.5 and 5.6. Record lines in `docs/DECISIONS.md`: the clause (hash `1ddc6e84…`) and the merge (hash `64171ea1…`, which is the file's hash now).
- `tools/contract-frozen.json`: that hash, nothing else.

The same as `main` at HEAD, `main`'s own changes with `main`'s record lines:

- `docs/contracts/configuration.md`
- `docs/contracts/records.md`
- `docs/contracts/tenancy.md`
- `packages/config/test/contract/resolve-cases.json`
- `packages/db/test/contract/client-role.allow.json`
- `packages/db/test/contract/client-role.test.ts`
- `packages/db/test/contract/platform-api.test.ts`
- `packages/db/test/contract/sql-isolation.test.ts`
- `packages/db/test/contract/write-path.test.ts`
- `packages/records/test/contract/field-types.test.ts`
- `packages/records/test/contract/owner-callers.allow.json`
- `packages/server/test/contract/preview-rights.test.ts`

`node tools/checks/frozen.mjs`: 54 frozen files match the manifest.

Other protected paths that differ from `main` at HEAD: `docs/design/part-46.md` (one line, the clause number 5.6 to 5.7, from the replan commit `3b01c926b` before this step) and `tools/kpi/assistant.mjs` with `tools/kpi/test/assistant.test.ts` (earlier steps of the track). This step changed neither.

Copied files: none in the track, so `THIRD_PARTY.md` needs no row.

## Commands

- `pnpm test packages/server/test/assistant packages/server/test/isolation/assistant.test.ts packages/server/test/request-path packages/server-admin/test/assistant-switch.test.ts`: exit 0, 44 files, 1603 tests (1602 before the new case). After formatting the test file, `reactions.test.ts` again: 33 passed.
- `KAS_STEP=TAS8S11r pnpm kpi:assistant --gate`, after the repair: exit 0. KTAS8F p95 2.074 ms; KAS2 0 of 12000 differ; KAS1 8752 of 8752 the same, 305 procedures in 16 cells. It wrote `autobuild/kpi.json` and `docs/KPI_LOG.md`.
- `node tools/checks/findings.mjs --closed TAS8S11r`, `--schema`, `--report`: exit 0 each.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each (222 fixtures of 42 checks). The first lint run failed on the format of my new case; formatted, then green.
- The full `pnpm verify` was not run, as the brief says.

## For the chain session

- `main` has moved to `0f415bde3` and changed `packages/db/src/platform-api.ts` since the merge base; the track's `readWithin` is in that file, so the next merge has to be read there.
- The older AI procedures (`ai.ask`, `ai.converse`, `ai.actionConfirm`, `assistantFiles.*`) do not ask `assistantMode()`: the stop for all reaches `runAction` only. The builder's report says the same; it belongs to TAS1 and to the runbook of TAS8S12r.
- Design part 46, D6, still describes free sentences. The code is stricter (closed forms, one change per message), and KAS11 cannot be met with free sentences. The design needs a note; a step may not edit it.
- A portal user who already sees a record sees an unasked change of it, as any colleague does. I did not count that as a reaction: nothing follows from the save. An API key counts (the builder's stricter choice). If the owner wants the portal treated like a key, it is one more entry in the registry.

## For TAS1

Nothing beyond the builder's list. The three that carry the safety of this track: read the permit once per turn and store it before the save, take entries with `takeCovered` on that stored object; give `reactsTo` the saved field ids, or every field counts; `place` is what the browser had open when the message was sent.

My repair changes `packages/server/src/assistant/access.ts` only, not `permit*.ts`, `resolve.ts` or `decide.ts`.

The track may be merged; TAS1 may build on commit `82f7a8ce4` with this review's working-tree change to `assistant/access.ts` (F-95) on top.

## Protected files changed in this review

Written by the gate: the plan protects these paths, and they differ from the build that was reviewed.

- `tools/contract-frozen.json`
