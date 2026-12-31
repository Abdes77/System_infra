# Security reading of the merge c3279f492 ("Merge main (b069e2035) into track TAS8")

Read-only. Nothing was run, built or changed. First parent 239918403 (track), second parent
b069e2035 (main). The worktree `scratchpad/tree` stands at 45452db58, one commit after the merge;
that commit changes only `autobuild/plan.json`, two briefs, three reading reports and one line of
`docs/DECISIONS.md`, so every source file read is the merge's own (checked with
`git diff --stat c3279f492 HEAD`). The reports under `autobuild/reports` were opened only after the
findings below stood (one grep of `TAS8-merge-main.md`, to see what it claims of the webhooks).

Every finding is **unproven**: no test was run. Each names the test that would prove it.

## Point 1. The request path: main's `rpc.ts` against the merged `rpc.ts` and `gate.ts`

Compared: `git show b069e2035:packages/server/src/middleware/rpc.ts` (373 lines) line by line with
the merged `middleware/rpc.ts` (346) and `middleware/gate.ts` (97); `git diff b069e2035 c3279f492`
over `middleware/`, `routes/`, `api-keys/`, `portal/`, `auth/`, `limits/`, `sso/`, `scim/`,
`device/`, `offline/`, `app.ts`, `context.ts`, `network-policy.ts`, `packages/permissions`,
`packages/records/src`, `packages/jobs/src`.

What differs from main in all of that: `rpc.ts`, the new `gate.ts`, `context.ts` (`holdsGrant` split
into the plain `grantHeld` and the waiting `holdsGrant`), `procedure-errors.ts` (`reportable`
exported). `errors.ts`, `session.ts`, `hosting.ts`, `stage.ts`, `tenant-state.ts`,
`routes/audit-export.ts`, `api-keys/stage.ts`, `portal/rpc.ts` and `app.ts` are main's, byte for byte.

Order on main, and the same place in the merge:

| Check (main `rpc.ts`) | Merged |
| --- | --- |
| tenant state read (l.183) | `rpc.ts` 169 |
| `setTenantWorkLimit` (209) | 195 |
| `authenticate` once, with the features for the network list; switched-off sign-in, also for `NETWORK_NOT_ALLOWED` (219-226) | 205-212, same text |
| front door busy / over (231-237) | 217-223 |
| tenant bucket (239-245) | 225-231 |
| unknown path, wrong kind of host (248-249) | 234-235 |
| `baseContext`, `apiKey: null` (253-266) | 239-252 |
| session outcome reused, refusal with data, user bucket (268-283) | 254-269 |
| tenant not active: `NOT_FOUND` (287) | 273 |
| stage (289-290) | `gate.ts` 57-58 |
| feature (291) | `gate.ts` 59 |
| runtime, features, limits, db put on the context (292-298) | `rpc.ts` 274-280, now before stage and feature |
| access, or `buildAccess` for a lazy procedure (304-312) | the callback `rpc.ts` 292-300, called at `gate.ts` 72 |
| grant (314-319) | `gate.ts` 74-79 |
| quota (323-329) | `gate.ts` 83-89 |
| `TenantBusyError` and hosting refusal of a check (187-196) | 171-182 |
| handler, `retryAfterOf`, `withRetryAfter`, `endOfTenantRequest`, `noStore` (343-373) | 316-346, same text |

Verdict: **the same checks, the same order, the same answers.** Three things move without effect:
the context gets `runtime`/`db` before stage and feature instead of after (a refused call returns
before anything reads them); the quota reads `ctx.runtime.limits` and `ctx.usage` of the context
before the access instead of `ctx.limits` after it (`withAccess` adds only access parts, the same
objects); the quota's condition is `ctx.tenant && ctx.runtime` instead of `host.tenant` (on a tenant
host both are set once line 273 passed). Nothing runs twice: one `authenticate`, one charge per
bucket, one call of the access callback, one gate. No half-built context reaches a handler: on a
refusal the context assigned inside the callback is dropped.

API keys and members: `/api/rpc` still sets `apiKey: null`; `/api/v1` (`api-keys/stage.ts`, main's)
keeps its own copy of stage, feature, month's calls, access of the key's role and quota, serves only
procedures with `publicApi: true`, and builds its context with `user: null`, `session: null`, no
grants (`api-keys/access.ts` 27-44). `publicApi.self` and `.schema` are `never` for the assistant.
The portal (`portal/rpc.ts`) has a context type of its own without `user`. `routes/audit-export.ts`
calls `authorizeProcedure` once with the meta of `audit.list` and so passes the gate once.

Not a finding of the merge, only noted: `gate.ts` says "one place", yet `api-keys/stage.ts` 239-270
and `portal/rpc.ts` 78-81 keep their own copies of stage, feature and quota, as on main. A later
change of the gate reaches the two doors of D3 and not these.

## Point 2. `assistant/run.ts` and `find.ts` against a request on main

Compared: `run.ts` (278 lines), `find.ts`, `gate.ts`, `procedure-errors.ts`, `hosting.ts`,
`middleware/context.ts` (main's new members), `session.ts`, `api-keys/access.ts`, `portal/rpc.ts`,
`app.ts` 230-330 (the stages before `rpcStage`), `auth/after-answer.ts` users.
`runAction` has no caller outside tests yet (TAS1 brings the first), so this is what the next caller
does not get from `runAction` itself.

What a request has on main and `runAction` gets too: stage, feature, grant, quota (the gate, with
the access already on the context); the handler through `call` with the same context object's copy;
`TENANT_MOVING` for a hosting refusal, not reported (`run.ts` 162-163, as `procedureErrors` 33-34);
the log line of a database mismatch; `TENANT_BUSY`; `SERVICE_UNAVAILABLE` with one report for a lost
connection (169-172); `ctx.usage` and `ctx.rateStore`, so a handler's own counts and limits act; the
step-up of a handler (`webhooks.resume`: `assertFresh` reads `ctx.session`); a support session,
both preview headers and a context without user or store are outside (`outsideAssistant`); a lazy
procedure and every scope but `tenant` are not offered.

What it does not get, each left to the caller by the head comment of `run.ts`:

- The two request buckets and the front door: charged once per HTTP request, so N actions of one
  turn cost one request. The cap on database work is set once per request.
- `authenticate` per action: a session ended, switched off, outside the network list or removed
  from the workspace between two actions of a turn is not seen (attack case 3 is TAS1's).
- `runtime.status`: neither the gate nor `runAction` looks at it; a context kept longer than its
  request would still act for a closed tenant. Stage and features are those of the snapshot.
- Main's new member `apiKey` is not read anywhere in `assistant/` (finding F4).
- A contract error of status 500 or more thrown by a handler (`AI_UNAVAILABLE`, a handler's own
  `SERVICE_UNAVAILABLE`) answers `INTERNAL` here and its own code over HTTP (`run.ts` 167-173). Not
  security; the two doors differ there.
- No after-answer work is needed: `afterAnswer` is used by the sign-in routes only, `Retry-After`
  travels as `issues.retryAfterSeconds`.

Verdict: **nothing of main's request path is lost in `runAction` beyond what its head comment
hands to the caller**; F4 is the one place where it leans on an invariant of main instead of a check.

## Point 3. The rows the merge added in `assistant/rules/` (70 rows, 16 groups)

Compared: `git diff 239918403 c3279f492 -- packages/server/src/assistant/rules/`, the contract meta
of each procedure, and for the twelve `read` rows the handler to its end. No `write` row was added
(`WRITE_ROWS` of the check is unchanged). 55 contract groups, 55 rule groups, the same names.

| `read` row | Followed to | Saves, sends, calls out, spends | Verdict |
| --- | --- | --- | --- |
| `access.explain` | `procedures/access.ts`, `access-explain.ts` | none (`findMember` reads) | right; grant `manageMembers` |
| `audit.list` | `procedures/audit.ts` 226-338 | none | reads only, but see F2 |
| `importSchedules.list` | `import-schedules/store.ts` 90-125 | none; never an import's `errors` | right |
| `inbox.whatsapp.templates.list` | `procedures/inbox.ts` 518-525 | none, stored templates | right, `none` |
| `knowledge.playbook.get` | `procedures/knowledge.ts` 240-264 | none | right, `none` |
| `money.numbering.list` | `money/numbering.ts` 352-383 | none | right, `overflow` |
| `money.packs.list`, `.defaults`, `.status` | `procedures/money.ts` 245-263, `packs/index.ts` 127-155 | none; code and one entity row | right, `none` |
| `screens.check` | `assistant/screens.ts` 854-900 (`trimScreen`) | none; store reads of named ids | right, `overflow` |
| `webhooks.events` | `procedures/webhooks.ts` 173-182 | none | right, `none` |
| `webhooks.deliveries` | `webhooks/store.ts` 567-618 | none; no address, no body, record id only when readable | right, `overflow` |

The procedures of effect `read` that do call out or spend are not `read`: `dataSources.rows` and
`schedule.calendars.list` are `always`, `importSchedules.preview` is `never`.

`always` rows (16 added or changed): each deletes, sends, calls outside, changes access, money or
what everybody uses, as D4 says. Outputs checked for secrets: `inbox.widget.rotateKey` answers
`channelSummary` without the secret; `webhooks.resume` and `.test` answer counts and a status,
never the address; `inbox.channels.verify` a state word. The step-up, the role check and the
refusal of a support session of `webhooks.resume` are in the handler and hold for both doors.

`never` rows (42): the reasons fit D4 (the assistant itself, a secret shown once, sign-in and its
rules, a link or address that works by itself, mass data, a writer no card can show). None has a
`page` except `schedule.calendars.connect`; the client has no route for keys, webhooks or
company sign-on yet, so there is none to name. One reason does not hold as written, F2.

## Point 4. Readers of record events that main brought

Compared: every `onEvent(` of `packages/server/src` and `server-admin/src`, the job files new
against the first parent (13), the folders of `packages/server/src` new against the first parent
(24) searched for the record store, `assistant/reactions.ts`, `assistant/index.ts`,
`tools/checks/assistant-actions.mjs`, `docs/HOWTO.md` 1805-1835, `reactions.test.ts`.

| Reader (main) | Registered | Answer | Verdict |
| --- | --- | --- | --- |
| `jobs/webhooks-fanout.ts` (`record.created/updated/deleted` by `def.topic`) | `webhooks` | endpoint active or paused wants that topic and type | right for the event itself; F1 |
| `webhooks/events.ts`, `webhooks/payload.ts` (the delivery reads the record again) | `webhooks`, same function | same | F1 |
| `schedule/calendars/sync.ts` (polls confirmed bookings, writes an outside calendar) | `schedule.calendars` | feature on and type is of the stored binding | right; `schedule` (no feature test) says yes to the same types anyway |
| `jobs/totals-sync.ts` | `totals.sync` | always no | right |
| `jobs/totals-check.ts` | `totals.check` | always no | right |

The two that answer no: both write only `tenant.totals_rollups`, `_rows` and `_members` (sums that
answer `totals` inside the workspace), no record value, no `record.*` event; their events
`totals.synced` and `totals.checked` have no `onEvent` and are no webhook event (only three
`record.*` topics and the unsubscribable `webhook.test` are defined). "No" is right.

All registering files are imported by `assistant/index.ts`. Not readers of saves: `import-schedules`
(writes records from outside), `intake`, `datasources`, `experiments`, `advertising/transport`,
`scim`, `sso`, `api-keys-audit`, `webhooks-cleanup`, `assistant-files-sweep`, `totals-plan`
(`config.published`).

One thing nothing registers, to be decided rather than fixed (F5): a program with an API key reads
saved records from outside on its next call.

## Point 5. Other hand-resolved files (`git diff-tree --cc c3279f492`, 89 files)

Compared: the combined diff of each code and test file for a line of either parent that the result
lacks; the migrations of both parents against the result.

- `packages/config/src/features.ts`, `packages/db/src/contract.ts`, `platform-api.ts`,
  `schema/platform.ts`, `schema/tenant.ts`, `tenant-tables.ts`, `test/tenant-rows.ts`,
  `test/isolation-inputs/platform-api.ts`, `isolation/client-functions.test.ts`,
  `server-admin/src/audit.ts` and `procedures/index.ts`, `api-contract*/`: additions of both sides
  only, no line of either parent dropped. `assistantSwitch.set` is not among the read-only staff
  procedures, so it keeps its audit row.
- `packages/db/test/client-role.extras.json`: both lists whole; the track adds
  `tenant.assistant_settings` and `EXECUTE on platform_api.assistant_mode`.
- `packages/db/src/platform-api.ts`: `pingDb` became `readWithin` plus a one-line `pingDb`; read
  against main's `pingDb`, the same steps and the same message.
- `packages/db/test/tenant-tables.test.ts`: 64 keep of main plus `assistant_settings` is 65, 62
  becomes 63; restore, transient and guard are main's numbers.
- Migrations: the 240 files are exactly the union of both parents; 4600 and 4601 are the track's.
- `packages/server/src/testing.ts`, `test/billing/support.ts`: `!key.startsWith('assistant.')`
  stands for main's `assistant.files` and `assistant.screens` and the track's two keys.
- `server-admin/test/overrides/no-record-data.test.ts`: the old export lines of the track's side
  give way to main's newer export flow, which asserts more (answer and link without the sentinel).
- `packages/server/test/assistant/gate.test.ts` 342-349, 387-388 (track to merge): "no quota is set" and "nothing
  asked the usage" became "every limit is above the usage" and "only this tenant's usage was asked,
  and only when a quota has a limit". Main gave some quotas a default limit, so the old assertion
  could not hold. It still pins which tenant is asked; not a weakening.
- `tools/checks/index.json`: union. `tools/contract-frozen.json`: `permissions.md` has a new hash for
  the text of both sides (main's 5.5, 5.6 and the stored-totals exception, the track's clause now
  5.7; `assistant/access.ts` cites 5.7).
- `docs/security/findings.json`: the track's F-38 is F-46 now (main had an F-38); the test title in
  `packages/db/test/ping.test.ts` follows.
- `package.json`: every hunk is one parent's whole (the combined diff shows none joined by hand).

Verdict: **nothing of either side lost; no test weakened.**

## Findings

### F1 (medium, unproven). An unasked update still leaves the workspace through a pending "created" delivery

`packages/server/src/webhooks/reaction.ts:27-29`. `webhooksReact` asks only whether an endpoint
wants the topic of this very event. A delivery reads its record when the call is made, not when the
event happened (`webhooks/events.ts:95-112`, `savedRecord`: "the record as the role reads it now";
`jobs/webhooks-deliver.ts` step 3), and it can wait: six retries over about 23 hours
(`webhooks/deliver.ts:37`), or 24 hours held for a paused endpoint (`webhooks/store.ts:48`). An
endpoint that asks for `record.created` only, a common setting ("tell me about new leads"), answers
no for `updated`. So: a record is created (by a person, or by the assistant after a question), its
delivery waits or is retried, the user's next message updates it with the switch off, `reactsTo(…,
'updated')` is false, the save runs unasked, and the waiting delivery sends the new values to the
outside address. `payload.ts:12` registers the function for exactly this second read, but the
function does not cover it. `reactions.test.ts:261-262` pins the present answer for the mirror case (an endpoint of `record.updated` only).
Repair: for `updated`, yes when an active or paused endpoint wants `record.created` or
`record.updated` of the type.
Test: endpoint with `events: ['record.created']`, `type_ids: [DEAL]`;
`reactsTo(ctx, DEAL, 'updated')` must be true. End to end: create a deal, hold its delivery (paused
endpoint), update the deal through `decide` with a covering permit, resume: the body must not hold
a value that was saved unasked.

### F2 (medium to low, unproven). `audit.list` runs as `read` and hands a model what three `never` reasons keep from it

`packages/server/src/assistant/rules/audit.ts:6-12`. The row is `read`, so it runs without a
question in every mode but `off`, and its output goes to the model. The log holds, unmasked for a
reader with `manageMembers` (`procedures/audit.ts:243-251` cuts only counters, file names, money and
module settings):
- `api_key.usage` rows with the callers' `addresses` (`jobs/api-keys-audit.ts:95-100`) and key rows
  with `last4` (`api-keys/store.ts:127-132`), the very things the merge report gives as the reason
  why `apiKeys.list` and `.usage` are `never`;
- the network allow-list, old and new (`procedures/signin-network.ts:144`), which `signin.networkGet`
  (`never`: "how people sign in … or the rules for them") shows;
- SCIM token names, sign-on domains and connections (`scim/tokens.ts:153`, `sso/domains.ts`,
  `sso/connections.ts`).
Nothing is saved or sent, and the reader holds the grant, so no right is crossed; but the class
judgement of those rows is void while this one is `read`. Either `audit.list` is `never` or
`always`, or the kinds of sign-in and keys are cut from what a model is given, or the `never`
reasons are reduced to "it changes" and a DECISIONS line says so.
Test: `runAction(admin, 'audit.list', { objectKind: 'api_key' }, 'none')` after a key was made and
used: the output holds `last4` and `addresses`, while `runAction(admin, 'apiKeys.usage', …)` is
`NOT_FOUND`.

### F3 (low, unproven). The card of `webhooks.redeliver` fails instead of hiding for a text that is no id

`packages/server/src/webhooks/store.ts:624-647` (`readDelivery`, new in the merge) casts `$2::uuid`
without a guard; `packages/server/src/assistant/names.ts:444-455` (`delivery`) passes it whatever
text the stored input holds (`names.ts:479` lowers only what is an id; `cardOf` does not refuse an
input the schema would). PostgreSQL answers 22P02, which is no refusal for `isRefusal`
(`names.ts:43-50`), so `cardOf` throws and the error is reported, where every other kind hides the
card (`readChannel` tests the id first). A model chooses that text.
Test: `cardOf(admin, 'webhooks.redeliver', { deliveryId: 'x' })` must equal `{ kind: 'hidden' }`
and report nothing.

### F4 (low, unproven). The assistant never reads main's `apiKey`

`packages/server/src/assistant/run.ts:90-94`. `outsideAssistant` keeps a key out only because a
key's context has `user: null` (`api-keys/access.ts:29`) and because `middleware/context.ts:66-70`
promises "a `user` or an `apiKey`, never both". `runAction`, `cardOf` and `findActions` would run
for a context that broke that promise, with the grants and the store it carries. One line
(`if (ctx.apiKey) return true`) makes it a check.
Test: a member's context with `apiKey` set to a principal: `runAction`, `cardOf` and `findActions`
answer `FORBIDDEN`, hidden and `[]`.

### F5 (to decide, not a defect of the merge). An API key reads saved records from outside and nothing registers

`packages/server/src/api-keys/stage.ts`, `packages/api-contract/src/contract/records.ts:40-55`.
`reaction.ts` states the rule as "a saved record that goes to an address outside the workspace is
never saved unasked". A live key whose role reads the type takes the record at its next
`records.list`; that is pull, not push, and D6 point 5 speaks of what reacts. If the owner's rule
is the wider one, a reaction `api.keys` (a live key whose role may read the type) closes it.
Test, once decided: a live key with a role that reads DEAL: `reactsTo(ctx, DEAL, 'updated')`.

### F6 (low, unproven). The reaction of webhooks reads the features of the request, the fan-out those of its own moment

`webhooks/reaction.ts:28` against `jobs/webhooks-fanout.ts:62-71`. With `webhooks.core` off the
answer is no, though endpoints and waiting deliveries stay; the fan-out and the delivery read the
tenant's state again when they run. A feature given back inside that gap sends a save that was
judged "nothing reacts". Seconds wide and staff-driven; closed by answering for the endpoints
alone, as `schedule` does for its binding.
Test: endpoint present, context without `webhooks.core`: `reactsTo` true
(`reactions.test.ts:273-274` pins the opposite today).
