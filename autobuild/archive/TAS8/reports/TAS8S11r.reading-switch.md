# Who sets what the assistant may do, and whether the stop for all holds (TAS8)

Read-only. Tree: `/tmp/claude-0/s/558872763876/scratchpad/tree` (HEAD 45452db58). No file of the tree was
changed; no test, database, server, install or build was run, so **every finding below is unproven** (read
from the code, with the test that would prove it). `autobuild/reports` was read only after the findings
stood; what `TAS8S11r.reading-permit.md`, `-rows-1.md` and `-rows-2.md` hold is left out (H1 partial
registry, H5 `apps/*/server` and the wrapper, H9 the two-step permit entry, the reads that call out, "no
caller of `decide` yet", "5 minutes is longer than 10 seconds").

The driver is `postgres` 4.2.0 (read in `/home/user/System_infra/node_modules/.pnpm/postgres@4.2.0`, nothing
written there): `reserve()` returns a promise with `cancel()` (`src/index.js:183-196`), `query.cancel()`
returns a promise (`src/query.js:127-129`), a cancel nobody answers destroys the connection after
`cancel_timeout` 5 s (`src/connection.js:717-760`).

## Findings

| # | Severity | What | Where |
| --- | --- | --- | --- |
| S1 | medium, latent | The stop is read at one line; nothing a user reaches today passes it | `packages/server/src/assistant/run.ts:220` |
| S2 | low-medium | A mode that cannot be read is silent, in both directions | `packages/server/src/assistant/mode.ts:68-78` |
| S3 | low-medium | Two staff: a stop can be undone by a set that never saw it | `packages/server-admin/src/procedures/assistant-switch.ts:47-99` |
| S4 | low | "Do not ask" can be stored before it has an effect, and outlives what should end it | `packages/server/src/procedures/assistant.ts:45-90` |
| S5 | low-medium | The lists that close unasked saves are in the file they check, not frozen | `tools/checks/assistant-actions.mjs:40-54` |
| S6 | low-medium | A file that registers is never looked at again; four register a constant `false` | `tools/checks/assistant-actions.mjs:477-485` |
| S7 | low | What follows a save under another topic is no "record event" for the check | `tools/checks/assistant-actions.mjs:191`, `200-206` |
| S8 | low | Nothing ties the user's switch to class `never` but one row | `packages/server/src/assistant/rules/assistant.ts:4-7` |
| S9 | low | 200 a day is 400 across 00:00 UTC; the day is the server's clock | `packages/server/src/ai-limit.ts:14`, `21-31` |
| S10 | note for TAS1 | A counter that cannot be reached throws; a counted save that fails stays counted; nothing marks the audit row | `packages/server/src/auth/rate-limit.ts:92-94`, `assistant/decide.ts:6-7`, `run.ts:189` |

### S1. The stop is read at one line. Medium, latent. Unproven.

- `assistantMode` has one caller, `run.ts:220` inside `runAction`. `runAction` has no caller outside tests
  (`grep runAction packages apps`: `run.ts`, `index.ts:45` only).
- What the tree itself calls the assistant does not read the mode: `ai.ask`, `ai.converse`,
  `ai.actionConfirm` (`packages/server/src/procedures/ai.ts:358`, which saves through
  `packages/server/src/ai/proposals.ts` and `ai/actions.ts`; `rules/ai.ts:5-8` says "It is the assistant
  itself"), `assistantFiles.add/get/remove` (`procedures/assistant-files.ts`), `findActions` (`find.ts:117`),
  `cardOf` (`card.ts:272`, whose names are read with `callAsUser` directly, `names.ts:127`, which passes
  neither `outsideAssistant` nor the mode).
- Against: migration 4601 lines 2-3 ("`read_only`: it changes nothing; `off`: it does nothing"), design line
  561 ("a running turn stops before its next step; voice and files too"), 5.3 wall 8.
- Order of events: staff set `off`; 10 s later a user presses Confirm on an open proposal of `ai.ask`: the
  record is saved; a user adds a file: stored.
- Test: `packages/server/test/procedures/ai-actions*.test.ts`, with
  `update platform.assistant_switch set mode = 'off'` (and `read_only`): `ai.actionConfirm` of an open
  proposal answers a refusal and the record's version is unchanged; `ai.ask` starts no model request;
  `assistantFiles.add` is refused. If these are meant to stay outside the stop until TAS1, one line in
  `docs/DECISIONS.md` and in TAS1's brief ("every entry of the assistant asks `assistantMode`, not only
  `runAction`") closes it.

### S2. A mode that cannot be read is silent. Low-medium. Unproven.

- `mode.ts:68-78`: `catch { return null; }`. No log, no `reportError`, no counter. `platform-api.ts:1402-1411`
  only rethrows.
- Two orders of events:
  1. One client instance cannot reach the platform database, or its four platform connections
     (`platform-api.ts:151-152`, `max: 4`) are waiting. Staff set `off`. That instance answers the mode it
     read last (`on`) until 5 minutes after that read began (`mode.ts:89`), and nothing says so.
     `assistantSwitch.get` and the answer of `set` show the stored row (`assistant-switch.ts:32-39`), read
     with the admin role, not what any client process answers.
  2. Platform migration 4601 is not on a database the code runs against, or the function's grant is lost:
     every read fails (42883 or 42501), every process answers `off` from its first call, for ever, without a
     line anywhere. Safe, but the owner sees an assistant that "does nothing" and no cause.
- Test: `test/assistant/mode.test.ts`: a reader whose `read` rejects 50 times within a minute hands the error
  to a reporter given in `AssistantModeOptions` once (not 50 times), and says whether it answered the last
  value or `off`.

### S3. Two staff at once. Low-medium. Unproven.

- `assistant-switch.ts:47-82`: the row is locked, `previous` is right in both audit rows (the test at
  `packages/server-admin/test/assistant-switch.test.ts:125` proves that). But the input is `{ mode, reason }`
  only (`packages/api-contract-admin/src/contract.ts:1629-1631`): the second writer never states the mode
  they believe they replace, and going back to `on` needs the same one permission (`jobs.manage`) as stopping.
- Order of events: owner A sets `off` at 12:00:00 (incident). Owner B, whose page still shows `ask_always`
  from 11:55, presses `on` at 12:00:05. The stop is undone after 5 s; B's audit row says `previous: 'off'`,
  which B never saw.
- Test: `assistantSwitch.set({ mode: 'on', reason, expected: 'ask_always' })` while the row holds `off` answers
  `CONFLICT` and writes nothing (a new optional member; without it today's behaviour). This is a change of the
  staff contract, so it is a decision, not a repair inside TAS8S11r.
- Checked, no finding: `assistantSwitch.get` and `.set` need `jobs.manage` (owner only: `roles.ts:49-63`,
  migration 1201); the support role is refused (test line 81); a tenant session gets no answer (line 92);
  the reason is cleaned and measured again (`assistant-switch.ts:86-91`); row and audit row commit together
  (lines 92-98, test line 143); a deleted row answers `off` and is written again (line 152).

### S4. "Do not ask" before it counts, and after it should have ended. Low. Unproven.

- `procedures/assistant.ts:45-90`: `settingsSet` asks for nothing but the feature of its contract entry,
  `assistant.core` (`packages/api-contract/src/contract/assistant.ts:7`, `20`). `assistant.autosave` is read
  by `decide` alone (`decide.ts:49`).
- Order of events: a workspace has `assistant.core` without `assistant.autosave`. A user, or whoever sits at
  their open session for a minute, calls `assistant.settingsSet({ askBeforeSaving: false })`: 200, stored,
  and nothing changes that anyone could notice. Months later staff grant `assistant.autosave`: that user's
  first turn saves unasked, without a choice made at a time when it meant something.
- The same row outlives: the member removed and invited again (no clean-up names
  `tenant.assistant_settings`), `assistant.autosave` taken away and given back after an incident, and a
  tenant restore (`packages/db/src/tenant-tables.ts:213`, `keep`; right for a restore, see point 1).
- Test: `test/procedures/assistant.test.ts`: without `assistant.autosave`,
  `settingsSet({ askBeforeSaving: false })` is refused or stores `true`; after the feature is taken away and
  given back, `settingsGet` answers `askBeforeSaving: true`.

### S5. The closed lists are not frozen. Low-medium. Unproven.

- `WRITE_ROWS`, `COVERS_ROWS`, `ASKING_NAMES` are constants of the check (`assistant-actions.mjs:40-54`).
  `packages/server/test/assistant/rules.test.ts:105-112` reads `WRITE_ROWS` out of the check's text and
  compares it with `docs/HOWTO.md`. No file under `packages/*/test/contract/**` or `docs/contracts/**` names
  the rows (`grep covers packages/*/test/contract`: nothing); clause 5.7 of `docs/contracts/permissions.md:98`
  is prose.
- Order of events: one diff gives a row `covers`, adds its path to `COVERS_ROWS` (and to `WRITE_ROWS` and
  the HOWTO sentence): `pnpm verify` passes. "A new one is added there with an independent review"
  (`:142`) is a sentence in an error text.
- Test: a frozen test `packages/server/test/contract/assistant-rows.test.ts`: the rows of class `write` are
  exactly the nine names, the rows with `covers` exactly `records.create` and `records.update`.

### S6. A registering file is never looked at again. Low-medium. Unproven.

- `assistant-actions.mjs:477-485`: a file with one `registerRecordReaction` at module level `continue`s
  past rules 8 and 9 (fixture `reactions/packages/server/src/jobs/good.ts`: "no finding, whatever it reads").
  What it registered is not compared with what it reads.
- Four files register a constant no: `packages/server/src/jobs/record-jobs.ts:48`, `jobs/totals-sync.ts:59`,
  `jobs/totals-check.ts:50`, `jobs/formula-recompute.ts:142` (`async () => false`).
- Order of events: a later step adds `onEvent('record.updated', mailJob)` to `record-jobs.ts`, which already
  holds `onEvent('record.deleted', job)` (`:354`). The check passes, `reactsTo` answers no, the save is
  unasked and the mail goes out. (H5 of the permit reading holds the wrapper case only.)
- Test: fixture `reactions/packages/server/src/jobs/second.ts` with
  `registerRecordReaction('second', async () => false)` and two `onEvent('record.updated', …)` calls for two
  jobs must fail, for example by the rule "one registered name per job that takes record events, named after
  the job" or "a constant `false` needs a comment the check reads".

### S7. A consequence under another topic. Low. Unproven.

- `EVENT_TEXT` (`:191`) and `takesRecords` (`:200-206`) know `record.` only. The save of a record is followed
  by `formula.values.changed` (`packages/records/src/store/computed.ts:659`), written by the recompute job
  for records the save reached through links. Its only reader today is the job itself
  (`jobs/formula-recompute.ts:156`), so nothing is open now.
- Order of events: a later step adds `onEvent('formula.values.changed', notifyJob)` in a new file, or defines
  a webhook event for it (`webhooks/events.ts:66` subscribes whatever topic a definition names; the reaction
  `webhooks/reaction.ts:27-29` asks for `record.<event>` only). No rule fails; a create of an invoice line
  saved unasked changes the invoice's stored total and that goes out.
- Test: fixture `onEvent('formula.values.changed', job)` in a file that does not register must fail (today it
  passes as `quiet.ts` does for `money.*`): the check needs the list of topics a save leads to.

### S8. Only one row keeps the assistant from its own switch. Low. Unproven.

- Attack case 10 holds because `assistant.settingsSet` has class `never` (`rules/assistant.ts:6`) and the
  test names that path (`packages/server/test/isolation/assistant.test.ts:308-322`).
- The check does not know the table. A second procedure that writes `tenant.assistant_settings` (a general
  "my preferences" set, a reset), or the same contract procedure under a second path, has no grant and effect
  `change`, so rules 2 and 3 (`:115-128`) allow it class `always`: one Confirm on a card switches asking off.
- Test: a contract-level test that every row of the groups `assistant` and `assistantFiles` is `never`, and
  a line in the check (or `db-access`) that only `packages/server/src/procedures/assistant.ts` names
  `assistant_settings` in a statement.

### S9. The day. Low. Unproven.

- `ai-limit.ts:14` cuts the day from `at.toISOString()`, `at` being the server's `new Date()` (`:24`); the
  key is `assistant-saves:<tenant>:<user>:<UTC day>` (`decide.ts:34-35`). The window of 86,400 s
  (`rate-limit.ts` through `auth_counter_hit`, migration 0100) never resets a key inside its day, so the
  count is right within a day.
- Consequences: 200 saves at 23:59 UTC and 200 at 00:00 UTC, 400 within minutes (20 turns of 20); for a user
  in Sydney the border is at 10:00 or 11:00 local, in Los Angeles at 16:00 or 17:00; two instances whose
  clocks differ across midnight count into two keys for that long. One user in two workspaces has 200 in
  each (the key holds the tenant), which fits "stays inside the workspace".
- Test: `countDailyKey(savesKey(t, u), 200, new Date('…T23:59:59Z'))` 200 times, then 200 times with
  `…T00:00:01Z` of the next day: all 400 allowed. Either accept it with a line in `docs/DECISIONS.md`, or
  count the last 24 hours.

### S10. Notes for TAS1 on the counts. Unproven (no caller exists).

- Store down: `countRequest` has no catch (`rate-limit.ts:92`), `countDailyKey` none (`ai-limit.ts:26-30`):
  a platform database that does not answer makes it reject. The counter lives in the same database as the
  mode, so both fail together. The caller must turn the throw into `ask` (not into a failed turn after some
  saves, and never into `dayAllowed: true`). An empty answer already counts as over the limit
  (`rate-limit.ts:93`).
- A failed save that counted: by `decide.ts:6-7` the count is taken before the save. A save then refused
  (`ASSISTANT_OFF`, `NOT_APPROVED`, a conflict, a validation error) keeps its count; nothing gives one back,
  and `forgetCount` (`rate-limit.ts:110-119`) would forget the whole day and must not be used for it. This
  errs on the safe side.
- Retries: a continuation after a kill that asks `decide` again counts the same save twice (safe). A
  continuation that keeps the stored "run" to avoid that skips the user's switch and `reactsTo` as they are
  then; only the mode is read again (`run.ts:220`).
- The audit mark of wall 7 ("by this user, assistant, without asking") cannot come from `runAction`:
  `callAsUser` copies the context (`run.ts:189`) and `Actor` is `{ userId, staffId, requestId }`
  (`packages/db/src/contract.ts:1248-1252`), so the audit row of an unasked save is that of the user's own
  request. TAS1 needs a row of its own.

## Per point: what was read, and the verdict

### 1. Tables, function, grants, restore, `readWithin`

- `packages/db/migrations/tenant/4600_assistant_settings.sql`: key `(tenant_id, user_id)`, defaults ask
  `true`, speak `false`, `tenant_fn.protect` (enable and force row level security, one policy on
  `app.tenant_id`, `0001_schemas_and_protect.sql`). Tests of key, policy and the other tenant:
  `packages/db/test/assistant-tables.test.ts:32-125`. **Right.**
- `packages/db/migrations/platform/4601_assistant_switch.sql`: one row (`id = 1` checked), four modes
  checked, `revoke all` from public and `erp_client`, the four verbs to `erp_admin` (lines 22-24). Function
  lines 29-40: `security definer`, `search_path = pg_catalog, platform, pg_temp` (the temporary schema last),
  every name qualified, no argument, `off` without a row; `revoke all … from public`, execute to `erp_client`
  and `erp_admin` (42-43). It tells one of four words and nothing of a tenant, the reason or the staff
  member. **Right.** A plain `select` is not held up by the row lock of a `set`.
- Restore: `packages/db/src/tenant-tables.ts:211-213`, `keep`: a restore to an older state cannot bring back
  "do not ask" that the user has since switched off. **Right** (its other side is S4).
- `packages/db/src/platform-api.ts:205-252` (`readWithin`), callers `pingDb` (`:255-261`) and
  `assistant_mode` (`:1402-1411`). Read against the driver: the timer and the read cannot both win (the
  continuation after `await lease` runs before any timer); a limit that passes while the read waits for a
  connection withdraws the wait (`lease.cancel()`), and a connection granted all the same is released at
  `:218-221`; a limit that passes while the query runs rejects first, then cancels, and releases only when
  both the cancel and the query have settled (`:239-240`), so the next user of that backend cannot be hit by
  a late cancel; a cancel nobody answers ends with the driver destroying the connection, and `release` on a
  closed one does nothing; without a timeout the connection is released in `finally` (`:250`). An empty
  answer makes `assistant_mode` throw inside its `try`, which `mode.ts` reads as a failed read. At most one
  mode read runs per process (`mode.ts:84`), so it holds one of the four connections for at most 4 s plus
  the cancel. **Right; no finding.** Errors are passed on unchanged and then dropped: S2.

### 2. `mode.ts`, `assistant.ts`, `assistant-switch.ts`

- `mode.ts`: one read for all callers (`:84`); the value is dated at the start of its read (`:71`), so it is
  never younger than it claims; 5 s of cache plus at most 4 s of read is 9 s while reads work; a failed first
  read is `off`; a word nobody knows is `off`; a clock that went back makes the cache too old and, with a
  failing read, answers `off` (`:62-66`); a clock that jumped forward reads again; the wait for a failed read
  counts against the 5 minutes (`:88-89`). The inner timer of `readWithin` is set before the outer one of
  `within`, both 4 s, so a read given up is also cancelled and can never write `known` late. Each process
  has its own memory; a frozen instance reads again when it wakes because the clock is the wall clock.
  `runAction` calls it without a time, so no caller can freeze `now`. **Right.** Open: S1 (where it is asked)
  and S2 (silence).
- `run.ts:111-122` (`stopOf`): `off` stops all, `read_only` all but `read`, `ask_always` only `permit`;
  `decide.ts:43-45` agrees. **Right.**
- `procedures/assistant.ts`: every statement names the request's tenant and `t.user.id`; the input is a
  strict object of two booleans; a support session and a preview are refused (`:47`); an API key cannot
  reach it (`tenantContext` throws without a user, and only public procedures are served to a key,
  `api-keys/stage.ts` step 7); a portal visitor has no member context; the audit row and the event hold the
  changed members only; two sets at once keep each other's member (`:59-65`). `previewAsked` (the header
  with `1` or `live`) is narrower than `outsideAssistant` (`run.ts:93`, either header, any value), but a
  request it lets through is no preview: it is the user's own request on live data. **Right.** Open: S4.
- `assistant-switch.ts`: see S3 for what was checked and found right.

### 3. `tools/checks/assistant-actions.mjs` and its fixtures

- Read whole, with `fixtures/assistant-actions/{rows,reactions,no-rules}` and their `expect.txt`. Rules and
  contract are the same objects the server uses (`rules/index.ts`, `contract`; `contractToJson` reads the
  same `~orpc.meta`, `packages/api-contract/src/json.ts:87-99`). A row defined outside the rules folder is
  either seen (imported by `index.ts`) or leaves its procedure "without a row"; a path defined twice throws
  (`rules/registry.ts:11-17`). A new procedure without a row fails; a new `write` fails unless listed; a
  `read` on an effect other than `read` fails; scope and lazy access allow `never` only.
- Not seen: S5 (the lists themselves), S6 (a registering file), S7 (other topics), S8 (the switch's table,
  a second path to one procedure). `effect` is believed as declared and enforced nowhere
  (`middleware/stage.ts:18` is its only reader), so a `read` row is as good as its handler: the two row
  readings hold the cases found. `packages/jobs` and `packages/db` are exempt as a whole (`:63`); they hold
  only the registry and the outbox today. `templates/` holds no code.

### 4. The counts

- `decide.ts:29-35`, `41-58`; `ai-limit.ts`; `auth/rate-limit.ts:61-98`; `platform_api.auth_counter_hit`
  (platform migration 0100). The count is one atomic upsert, shared by every instance, per tenant, user and
  UTC day; 200 are allowed and the 201st is not; a wrong `savesInTurn` (negative, a fraction, a text) asks.
  **Right as far as it exists.** Nothing in `packages/server/src` applies either count yet. Open: S9, S10.
