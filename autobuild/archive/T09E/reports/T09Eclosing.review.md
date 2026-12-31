APPROVED

Independent review of track T09E (outgoing webhooks) before its merge into main: the review of
`docs/REQUIREMENTS.md` section 12 for a change to tenant isolation and permissions, the review of the
closing merge `107ae10dd`, and the reviews owed for T09ES03 (delivery), T09ES04 (procedures) and T09ES07
(the whole path). Done by an agent that did not see the work, from the code and both parents of the merge.
The earlier reviews were not used; one (`T09ES07.review.md`) was opened only after my own findings stood,
to see whether it had left anything unrepaired (nothing that matters here).

No fault was found in the product code, so no product file was changed. What changed in the working tree
(not committed):

- `packages/server/test/procedures/webhooks-closing.test.ts`, new, 13 cases: the tests this review was asked
  for or needed to answer its questions (see findings 1 to 4).
- `packages/db/test/queue.test.ts`: the per-tenant share of a fetch is now asked of the queue `webhooks` too.
- `docs/DECISIONS.md`: one line at the end ("T09E closing review").

No frozen contract file (`packages/*/test/contract/**`, `docs/contracts/**`) differs from main on this
branch, and none was changed by this review.

Not run, as told: the full `pnpm verify`, the browser and accessibility suites, the KPIs.

## Findings

Severity: HIGH and MEDIUM none. Every item below is LOW or a note.

1. **LOW, test gap, closed.** No test covered an endpoint whose role has tag rules (the merge report says
   so). Written: with `tagRules` on the role and with `tags` on a type rule, the call holds neither the
   tagged field nor the field computed from it, in no byte of the body; a role that only locks the tag
   (`readonly`) or has no rule shows both; a field given the tag later is gone from the next call with the
   endpoint untouched, and back when the tag is taken off. Delegation: a caller from whom the tag hides the
   fields may make and move an endpoint of a role that hides them too (either kind of rule), and is refused
   `run_as_exceeds` (kind `hidden`, naming the tagged and the computed field, not an untagged one) for a
   role that shows or only locks them, at `create`, `update` of `url`, `events`, `typeIds`,
   `status: 'active'`, and `resume`; nothing is written. All passed at the first run: `rolesOf` (procedures)
   and `principalOf` (delivery) expand the same role with the same published schema.
2. **LOW, test gap, closed.** What main's `TenantMovingError` does to a delivery in flight was read, not
   tested. Written, with the error raised at the commit as the database layer raises it: at the claim the
   run fails, no call is made, no attempt is used, and the run after it delivers; when the answer is saved
   the call was made, the answer is lost, the row stays `queued` with attempt 1 and its claim's time, the
   next run waits for that time and calls once more with the same `webhook-id` (at least once, one extra
   call, as a crash); refused until the job has used up its queue attempts, no call is made, the row stays
   `queued`, the cleanup ends it `stuck` a day later and `redeliver` sends it. **Left, not tested:** in a real
   move `failEvent` is a write too and is refused with the job, so the job's event stays open; the cleanup
   leaves such a row alone and `redeliver` refuses a `queued` row. It is taken up again by
   `rebuildPointers` (`tools/jobs/rebuild.ts`), which points at every open event. No move tool on main calls
   it; whoever builds the move (the runbook says none exists before TS6D) must run it for the moved
   tenant. This holds for every job of the platform, not only this one.
3. **Note, pinned by a test.** An endpoint is its role's, not its maker's (design 2.21). The maker who loses
   `manageMembers` gets `FORBIDDEN` from all ten procedures and no secret; the endpoint goes on sending what
   its role sees until an administrator disables it. My first version of this test answered 200: the
   request path keeps a user's roles for 30 seconds per process (`docs/contracts/permissions.md` 7.5, frozen,
   main's). So for up to 30 seconds after the grant is taken, the procedures without a delegation check
   (`list`, `deliveries`, `test`, `redeliver`, `remove`, `rotateSecret`, `update` of the name or to
   `disabled`) still answer in a process that had the roles cached. The delegation check itself reads the
   roles fresh (`callerHolder`). Not a fault of this track.
4. **Note, tests added.** A delivery row naming a topic nobody defined (`personal.changed`,
   `personal.swept`, `record.archived`), with its event in the outbox and a record its role reads, ends
   `expired`, `event_gone`, without a call (the last place such a topic could leave from; the fan-out and
   the procedures were covered). The workspace's own host in upper case or with a dot at its end is refused
   `self_host` at `create` and `update`.
5. **LOW, recorded, not changed: `webhooks.rotateSecret` has no delegation check.**
   `packages/server/src/procedures/webhooks.ts` (`rotateSecret`). An administrator who holds
   `manageMembers` but not all of the endpoint's role can rotate its secret and is answered the new one;
   `list` shows them the address. No data of the workspace reaches them, but they can sign calls of their
   own to the receiver, and after 24 hours the receiver's old secret no longer verifies. Design 4.3 and the
   track's contract (section 8) ask a fresh sign-in and no support session for it, and the delegation only
   where data could be sent elsewhere, so the code is as designed. An owner question: should `rotateSecret`
   need all of the role, as `resume` does?
6. **LOW, recorded, not changed: `webhooks.list` shows the whole address.** A token some receivers keep in
   the path or query is kept out of audit rows, events, mail and logs, but `list` shows it to every holder
   of `manageMembers`, a support session included (which may not create, change, rotate or resume). As
   design 4.3 has it. A receiver that trusts the address alone can be called by anyone who reads it.
7. **Note, recorded: the named action `export` is not asked.** A role whose `export` is narrower than its
   `read` (design part 12, 2.14: CSV and PDF) still has every record it reads sent by a webhook, as design
   part 9, 2.17 says ("exactly as `records.get` returns it to that role") and as the public API answers a
   key. If the owner counts a webhook as an export, the payload must ask `store.allows(typeId, 'export',
   id)` too. Not changed: the design is explicit.
8. **Note: a role widened later.** The delegation is checked when an endpoint is made, moved, widened or
   started, not when its role is published wider. The publisher is held by main's own rule (T12D,
   `exceeds_own_rights`), so somebody who holds the wider role agreed to it, but nothing tells them an
   endpoint uses the role, and the address was chosen by somebody who held less. Workflows are checked again
   at publish (`workflowPublishIssues`); endpoints are not. By design 2.21; `webhooks.list` names the role.
9. **Note, for part 47.** `docs/REQUIREMENTS.md` section 21 says a personal field is seen through no webhook.
   Nothing of part 47 is on this branch. What holds today: the topics are an allow-list, and the payload
   comes only from `store.get` of a store without a user (`buildServicePolicy`, every condition on the user
   or a role variable allows nothing). The review of part 47 must show that the record store gives a store
   without a user no personal field.
10. **LOW, documents.** `docs/DECISIONS.md` holds two lines that begin "T09E closing: the suite `webhooks`":
    the earlier says the suite is not registered and no limit changed, the later that it is and four were
    lowered. Lines are only added there, so the line of this review says the later one is in force.
    `T09Eclosing.md` gives the measurements of the lowered suites by reference to that line only; the rule of
    `autobuild/CHAIN.md` wants them in the report as well. Not changed: a reviewer writes only this file
    under `autobuild/`.
11. **Outside this track, recorded.** `docs/acceptance/suites.json` (main's) records the suite `verify` as
    failed by its time limit (1,001.1 s of 1,000 s, 21 December). The one new test file of this review uses
    one workspace for all its cases for that reason. With no worker host the queue `webhooks` is served by
    the every-minute call only: one hanging receiver lets one delivery of the whole platform through a
    minute until its endpoint pauses, and a minute whose first pass and sweep take more than 8 seconds sends
    none. Written in the contract (section 10) and the runbook; the feature is off for everybody.

## The eight questions

**1. Tenant isolation.** Read every statement of `webhooks/store.ts`, `deliver.ts`, `payload.ts`,
`pause-alert.ts` and the three jobs: each names `tenant_id = $1` with the transaction's own tenant, joins
stay inside it (`listEndpoints`, `queuedDelivery`), and the event row is read with `outboxRow` of the same
transaction. Both tables start their key with `tenant_id` and are protected with `tenant_fn.protect`
(`0930`; `packages/db/test/webhooks-tables.test.ts`, 2 tenants, run). Ids of a job (`deliveryId`, `resume`,
the event's `typeId` and `id`) and of inputs (`id`, `deliveryId`, `endpointId`, `roleId`, `typeIds`, the
cursor) are looked up under the tenant or in its published configuration. Caches: the tenant-state reader
(30 s, by tenant id), the hourly slots (`<tenant>:<endpoint>`), the effective configuration (by loaded
object); the role's store shares no totals. The pause mail goes to `tenantAdmins` of the event's tenant
with name, host and reason. Run: `isolation/webhooks.test.ts` (10) and `isolation/jobs.test.ts` (61, with
the entries of `isolation-jobs/webhooks.ts`; that folder has no test file of its own). Nothing found.

**2. Permissions.** The payload is `store.get` of a store built from the published role with
`buildServicePolicy`, tag rules expanded, so hidden fields, conditions, link rules and computed fields are
the record store's own; a deletion is told by ids only, to a role without `when` and `via` or to an address
that received the record since its `url_since`. Run: the payload matrix (154 cases, hidden 0, also against
`records.get` of a member), finding 1 for tag rules. Features change pages, views and data sources of a
member's configuration, not the schema or the policy, so a role's store sees no more than a member.
Create or change with a wider role: refused by `serviceRoleIssues` on the published configuration with
the caller's roles read fresh; a draft, a preview and a preview as another role give no more (existing
test, read). The role narrowed: the next call shows less; removed: held and paused once, `resume` refused
until it is back; a draft: nothing (existing tests, run). The caller loses `manageMembers`: finding 3.
Read-only or shut: no call, no new delivery, every changing procedure 402 (existing test, run); note that
an administrator of a read-only workspace cannot disable or remove an endpoint either, which costs nothing
because nothing is sent. Open points: findings 5, 7, 8, 9.

**3. Secrets.** A secret is made in `createEndpoint` and `rotateEndpointSecret` and returned by those two
only; `readEndpoint` carries the sealed box to the caller's code but no answer holds it; it is sealed with
the tenant and endpoint id (`sealSecrets`; a box of B does not open in A's row, existing test). Audit rows,
events and queue data hold ids, the host, topics and codes; refusals hold codes. Run: `leak.test.ts` (KC2
found=0 over answers, receiver, console, reports, mail and every table since before the first secret).
The scrubber: main's shared pattern for URL credentials, the track's for `whsec_` (the whole base64 value),
`sk_`/`rk_` as on main; `scrub.test.ts` run, with the linear-time case for `whsec_/+`. See finding 6 for the
address.

**4. The outgoing call.** Every call goes through `egress()` with `hosts: [the stored host]`, port 443, no
redirects, 10 s for the whole call, body up to 262,144 bytes; the gate looks the name up once, refuses
unless every answer is public and connects to that answer (read in `packages/egress`). Refused when saved
and again when called: other schemes, credentials in the URL, IP literals, other ports, private names, the
platform's hosts and any workspace's host or custom domain (`isOwnHost`, also one that became so later),
`{{secret:` placeholders. Existing tests run: mixed public and private answers, the metadata address, a
row whose host is not its address's, redirects, a slow and an oversized answer, zero connections. Added:
finding 4. Of the answer the workspace gets the status, a code and the milliseconds (`deliveries`,
`test`), as design 4.3 says; body and headers are not kept. Limits: 10 test events an hour per endpoint
(per process, and by the recorded rows across processes), 10 endpoints, 50,000 calls a month.

**5. Rows, crash, pause, resume, redeliver, cleanup, locks.** Read against contract section 7: the endpoint
is locked first and with one kind of lock per transaction, a job changes only its own `queued` row, the
claim is a commit of its own before the call, the job's own outbox row is locked before the endpoint in
every `ctx.commit` and no other transaction takes them in the other order, cleanup locks deliveries only
(`skip locked`). I found no cycle and no path that calls twice inside the retry time. Run: `once`, `busy`,
`tables`, `pause`, `retry`, `cleanup`, `fanout` (KC4 rows=1, extraCalls=20 of 20 crashes). A flood: the
queue `webhooks` gives a workspace one place of eight (asserted now in `packages/db/test/queue.test.ts`),
the fan-out runs on `automation` with one place per workspace, and a 1,000-row import adds no statement to
a save (`flood.test.ts`, 458 = 458). Without a worker: finding 11. A database move: finding 2.

**6. Topics.** `webhooks.events` offers, `create` and `update` accept, the fan-out takes and the delivery
sends only what `defineWebhookEvent` lists and marks subscribable; `personal.changed` and `personal.swept`
are in none of them, also for an endpoint row or a delivery row that names them (`events.test.ts`, run;
finding 4 for the delivery row).

**7. The merge.** `git show --remerge-diff 107ae10dd -- packages` read against both parents, all 19 files.
`publish-check.ts`: main's `roleDefOf(role, schema)` and `roleDiffers`, the track's `serviceRoleIssues`,
whose body is exactly what main's line did (`coverIssues` on the holder, `conditionIssues` on
`effectivePolicy(holder.policy, schema)`). `scrub.ts`: above. `queue.ts`: main's scoped `supervise`,
`claimDue` and `fetch` with seven queues. `inbox.ts`: main's local slot code and the shared
`takeHourlySlot` are the same lines with the limit as an argument. The tests keep the assertions of both
sides (feature list, 14 fair-use keys, 45 `keep` and 55 `restore` tables, the billing-stage reads, the
limits status, the `pause`/`resume` list with the feature of `webhooks.resume`). Every place that starts a
worker names `webhooks` (`apps/worker`, the KPI and rehearsal workers). `triggers.test.ts` lost 45 lines
that moved unchanged to `test/support/statements.ts`. Run: the publish-check, publish-delegation,
cron-drain, email, limits and drain tests (214 passed). Nothing dropped.

**8. The lowered limits.** Within the rule. From `tools/accept/suites.json` against main: `kpi:fleet` 130
to 100 s (slower run 64.6 s, times 1.5 = 96.9), `kpi:ai` 120 to 60 (23.5, 35.3), `connectors:leak` 80 to 60
(26.8, 40.2), `S095:test-packages/server/test/csv` 120 to 60 (27.5, 41.3); new `webhooks` 120 (77.3,
116.0; 67.6 s here with one file more). Totals: core 12,585 to 12,595 of 12,600 s, all 16,195 to 16,145 of
16,200 s. No suite dropped, no `minPassed` and no command changed. The measurements are the track
session's; I did not repeat them (the KPIs are not mine to run), and `kpi:fleet` keeps 3 s of room over
the rule. The new tests of this review are outside the suite's folder so that its time stays as measured.

## Commands and results

| Command | Result |
| --- | --- |
| `pnpm exec vitest run packages/server/test/webhooks packages/server/test/procedures/webhooks.test.ts packages/server/test/procedures/webhooks-deliveries.test.ts` (before any change) | 17 files, 327 passed, 67.6 s; KC2 found=0; KC3 cases=154 hidden=0; KC4 rows=1 extraCalls=20 crashes=20; extraStatements=0; import statements 458 = 458 |
| `... packages/server/test/isolation/webhooks.test.ts packages/server/test/isolation-jobs` | 10 passed (the folder holds no test file) |
| `... packages/server/test/isolation/jobs.test.ts` | 61 passed, 70.5 s |
| `... packages/server/test/procedures/webhooks-closing.test.ts` | 13 passed, 17.0 s |
| `... packages/db/test/queue.test.ts` (with `webhooks` in the share test) | 22 passed |
| All of the above with `packages/db/test/webhooks-tables.test.ts` and `packages/server/test/adapters/scrub.test.ts`, one run, after the last change | 23 files, 487 passed, 89.6 s |
| `... packages/server/test/workflows/publish-check.test.ts publish-check-computed.test.ts publish-attributes.test.ts packages/server/test/procedures/publish-delegation.test.ts packages/server/test/background/cron-drain.test.ts cron-drain-default.test.ts packages/server/test/procedures/email.test.ts packages/server/test/limits packages/jobs/test/drain.test.ts` | 20 files, 214 passed |
| `pnpm typecheck` | exit 0 |
| `pnpm lint` | exit 0 (93 warnings, 44 infos, as before) |
| `pnpm check` | exit 0, all 38 checks |
| `node tools/checks/frozen.mjs --reviewed` | 53 frozen files match the manifest and are reviewed |

A first `pnpm lint` failed on a formatting error of my own test file, which I was editing while it ran; it
was formatted and the three checks were run again after the last change. Some single-file runs ended with
vitest's "close timed out after 10000ms" after a pass and exit 0, on existing files as well; it did not
come back on a second run.
