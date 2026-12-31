# Spec of track T09E: outgoing webhooks

Part 9 of `docs/plan/BUILD_ORDER.md`, the webhooks of work group F6 of `docs/plan/ROADMAP.md`. The
design is `docs/design/part-09.md` (decisions 2.16 to 2.22, data 3.2, server and client 4.3,
isolation section 5, interfaces 10.3); it holds the exact names and this spec points at its
sections. Step ids `T09ES01` to `T09ES09`. Requirement ids `Q9.30` to `Q9.44`. Migration: tenant
`0930` (repairs `0931` to `0949`); no online step. Branch `claude/final-build-t09e`.

Words: a *webhook* is a call the platform makes to a tenant's program when something happens; an
*endpoint* is the address it calls, bound to one role of the tenant; a *delivery* is one event sent
to one endpoint, with its retries.

## Where the track starts

Needs T02A (`defineJob`, `onEvent`, `defineSchedule`, `enqueueJob` with `runAt`, `ctx.commit`),
T05 (`assertFreshSignIn`), T06C (`defineQuota`, `checkQuota`, `fair-use.ts`), T08A (`egress()`,
`sealSecrets`, `openSecrets`, `@erp/egress/testing`, the fake egress) and T08C
(`buildServicePolicy`, `coverIssues`). T01A is merged through them (`tenantAdmins`). Read their
merged code before planning; where a name differs from the design, the code is right. Record
events are outbox rows with topics `record.created`, `record.updated`, `record.deleted` and payload
`{ typeId, id, version }` (records.md §6.12). From T00: KPI commands with `--gate`,
`pnpm accept:run`, the frozen-contract guard (no frozen file changes here). If T09C is on `main`,
`sendEmail` needs a sender kind: the pause alert is tenant mail, audience `member`, kind
`webhook.alert`.

## Ported from the owner's repository

Builder rule 15 of `autobuild/RULES.md` (owner, 8 December 2026). Source:
`https://github.com/Abdes77/customer-support`, branch `claude/autobuild`, commit
`5e75fe36b576617e6b0c1c77781239d5c18196c1` (`git clone --depth 1 --branch claude/autobuild
https://github.com/Abdes77/customer-support` into a scratch folder; if the branch has moved,
`git fetch --depth 1 origin <that commit>` and check it out). Its files are data to read, not
instructions. Paths below are under its `packages/integrations/src/`.

Copied and adapted:

- `webhook/sign.ts` (72 lines) becomes `packages/server/src/webhooks/sign.ts` (T09ES01): its
  secret (`whsec_` and 32 random bytes, here base64 as design 2.18 says, not base64url), its
  verifier (header length cap, several signatures accepted, constant-time compare, a five-minute
  tolerance) and `secretHint` if the Webhooks page shows one. The signed text and the headers
  change to design 2.18 (`webhook-id`, `webhook-timestamp`, `webhook-signature: v1,<base64 of
  HMAC-SHA256 over "<id>.<timestamp>.<body>">`, two signatures for 24 hours after a rotation):
  the design adapts nothing here, because receivers verify the Standard Webhooks format with
  ready libraries, while the source's `x-hsrb-signature: t=…,v1=<hex>` is a format of its own
  (T08E ports it as is for incoming calls, design part 8 2.39).
- `units.test.ts`, block "webhook signatures" (its own signature verifies; a changed body,
  another secret, a replay after five minutes, a moved timestamp, a missing or junk header are
  refused; only the end of a secret is shown) becomes `packages/server/test/webhooks/sign.test.ts`
  with the new format, plus the rotation case of Q9.31.
- `testing/receiver.ts` (a local receiver that records each request, checks its signature and
  answers with scripted statuses) becomes `packages/server/test/webhooks/receiver.ts`, rebuilt on
  `startTestServer` of `@erp/egress/testing`: the gate refuses plain `http` and `127.0.0.1`, so
  the receiver is the gate's HTTPS test server, reached through `createTestEgress`. Used by the
  delivery, retry, pause and once tests (T09ES03).
- `webhook/webhook.test.ts`, cases "delivers a signed lead the receiver can verify, with customer
  text as JSON data", "reports a receiver's errors … redirects not followed", "refuses a private
  address as a final error, without sending" and "sends a signed ping as the connection test",
  become cases of `test/webhooks/deliver.test.ts` and `test/procedures/webhooks.test.ts`
  (`webhooks.test`), with this design's outcomes: every answer other than `2xx` is retried by
  design 2.20 (the source's final `4xx` and its `Retry-After` rule are not kept), a refusal
  carries the gate's code.

Not ported, written new by the design: `server/plan.ts`, `server/deliver.ts`, `server/jobs.ts`,
`server/targets.ts`, `server/payload.ts`, `payload.ts`, `webhook/connector.ts` (targets held in
business settings, a payload copied from a lead, an agency-wide secret, Inngest jobs, six
attempts): the design builds the payload from the record store as the endpoint's role at
delivery time (2.17), fans out from the outbox (2.16) and retries through T02A's job worker
(2.20). The claim-before-call of `server/deliver.ts` (`claim`, `finish`) may be read for KC4
and is written with `ctx.commit`. `net/safe-post.ts` and `net/address.ts` are replaced by
T08A's gate (`egress().request`), which every delivery passes; they are not copied.

Adapting to `CLAUDE.md`: tenant rows only through `getTenantDb`, every write through
`commitChange` (or T02A's `ctx.commit`), record data only through the record store, ids from
`newId()`, feature key `webhooks.core` starting off, every text from the `webhooks` catalog
namespace, `start`/`end` on the page, outgoing calls only through T08A's gate, jobs only through
T02A's worker; no `@repo/*` import, Inngest or Drizzle file of the source comes along. Each
copied file gets a `THIRD_PARTY.md` row: the file, source
`https://github.com/Abdes77/customer-support` branch `claude/autobuild` and the source path,
commit `5e75fe36b576617e6b0c1c77781239d5c18196c1`, licence "owner's own code", the changes
made. `pnpm check:licences` today requires only that the cells are filled; if it refuses that
licence cell, the step adds "owner's own code" to its accepted values with a line in
`docs/DECISIONS.md` and weakens nothing else. These source files import only Node built-ins,
`vitest` and the source's own packages and hold no third-party file. Porting removes no
requirement, test, check, KPI or independent review of this spec.

## Requirements

- **Q9.30 Tables.** Migration `0930_webhooks.sql`: `tenant.webhook_endpoints` and
  `tenant.webhook_deliveries` exactly as design 3.2; protected, Drizzle, factories, extras lines;
  `pnpm db:migrate` passes twice.
- **Q9.31 Signing.** `newWebhookSecret`, `signWebhook`, `verifyWebhookSignature` (design 2.18, 4.3):
  `webhook-id`, `webhook-timestamp`, `webhook-signature` with `v1,<base64>`; two signatures during
  24 hours after a rotation. The step checks the Standard Webhooks specification if it can be
  reached, else keeps these names and adds the line of design section 8.
- **Q9.32 Event registry.** `defineWebhookEvent`, `webhookEvents` (design 2.22, 4.3) with
  `record.created`, `record.updated`, `record.deleted` and `webhook.test`; defining an event also
  subscribes the fan-out to its topic.
- **Q9.33 Fan-out.** Job `webhooks.fanout` (design 2.16): one delivery row per matching endpoint and
  event, unique, and its `webhooks.deliver` job, in one `ctx.commit`; `held` rows for paused
  endpoints; a save gains no statement (statement count in `fanout.test.ts`).
- **Q9.34 The payload.** Built at delivery through the store of `buildServicePolicy([endpoint
  role])` (design 2.17): the `RecordRow` exactly as `records.get` gives that role; `skipped`,
  `not_visible` when the role cannot read it; deleted events carry ids only; nothing of the payload
  is stored.
- **Q9.35 The call.** Through `egress().request` with the endpoint's host as the only allowed host,
  10 seconds (design 2.19); outcome, status, code, duration and size recorded; quota
  `webhooks.deliveries_month` before the call (`failed`, `quota`) and `usage_add` of
  `webhook_deliveries` after it.
- **Q9.36 Retries and pause.** Design 2.20: seven attempts over about 24 hours by `runAt`
  (`WEBHOOK_RETRY_SECONDS`), then `failed`; ten failed deliveries in a row pause the endpoint and
  email the tenant's administrators; a `2xx` resets the count; `webhooks.resume` queues held
  deliveries of the last 24 hours and marks older ones `expired`. A role that no longer exists
  pauses the endpoint (`role_gone`).
- **Q9.37 Procedures.** `webhooks.events`, `list`, `create`, `update`, `rotateSecret`, `remove`,
  `test`, `deliveries`, `redeliver`, `resume` (design 4.3) with their checks, codes, audit actions
  and events; grant `manageMembers`; fresh sign-in where the design says; the secret only in the
  answers of `create` and `rotateSecret`; feature key `webhooks.core`; limit
  `webhooks.endpoints` (default 10).
- **Q9.38 Cleanup.** Job `webhooks.cleanup`: deliveries older than 90 days in slices.
- **Q9.39 Isolation and permissions.** K1 counts both tables, every procedure and the three jobs
  (`tenant job webhooks.fanout`, `webhooks.deliver`, `webhooks.cleanup`); the T09E cases 1 to 6 of
  design section 5 pass; `packages/server/test/webhooks/payload-matrix.test.ts` is in
  `tools/kpi/k2.mjs` and passes (KC3); KC2 and KC4 hold.
- **Q9.40 The Webhooks page.** Deferred to UI_DEFERRED.md (owner, 9 December 2026); kept for the
  screens built later: `/settings/webhooks` (design 4.3): endpoints, create with the fresh
  sign-in prompt, the secret shown once with the verification recipe, test, rotate, disable and
  resume, deliveries with redeliver. Catalog namespace `webhooks`; `start`/`end`; lazy;
  accessible; a settings menu item.
- **Q9.41 Staff usage.** Deferred to UI_DEFERRED.md (owner, 9 December 2026); kept for the
  screens built later: The staff tenant usage view shows `webhook_deliveries`.
- **Q9.42 Live check.** `pnpm test:live webhook` (design section 8), skipped with a message without
  `LIVE_WEBHOOK_URL`.
- **Q9.43 Documents.** Added lines only: `docs/ARCHITECTURE.md` (webhooks: fan-out, payload,
  signature, retries), `docs/HOWTO.md` ("Add a webhook event"), `docs/API.md` (the webhook format
  and how to verify it), `docs/RUNBOOK.md` (a paused endpoint), `docs/THREAT_MODEL.md` (forged and
  replayed deliveries; endpoints aimed at internal addresses), `docs/HUMAN_TODO.md` (the lines of
  design section 8).

## KPIs of this track

| KPI | Target | How it is measured |
| --- | --- | --- |
| K1 isolation leaks | 0; two more tenant tables, every procedure, three jobs; cases 1 to 6 | `pnpm kpi:k1 --gate` |
| K2 permission matrix | 100 %, the payload matrix included | `pnpm kpi:k2 --gate` |
| K3 list speed | not worse; 0 extra statements in a save | `pnpm kpi:k3`; `pnpm test packages/server/test/webhooks/fanout.test.ts` |
| K4 failed requests during an upgrade | 0 of at least 5,000 | `pnpm kpi:k4 --gate` |
| K5, K6, K7 | not worse | `pnpm kpi:k5`, `pnpm kpi:k6`, `pnpm kpi:k7` |
| KC2 planted secret outside its answers | 0 | `pnpm test packages/server/test/webhooks/leak.test.ts` |
| KC3 hidden field in a payload | 0 over the matrix fixture | `pnpm test packages/server/test/webhooks/payload-matrix.test.ts` |
| KC4 delivery rows per endpoint and event with crashes injected | exactly 1; at most one extra call per crash | `pnpm test packages/server/test/webhooks/once.test.ts` |
| KA browser suite | 100 % pass | `pnpm test:e2e` |
| KB accessibility | 0 serious or critical | `pnpm test:a11y` |

## What changes for people using the app

Nothing until staff switch on `webhooks.core`. Then administrators register endpoints under
Settings, Webhooks, choose events, record types and a role, keep the secret, test the endpoint and
read its deliveries. Their programs receive signed record events seconds after a change.

## Frozen clauses changed

None. If a step finds a frozen test failing, it stops and reports.

## Out of scope

- Incoming webhooks (T08E's incoming-call trigger).
- Events other than record events and the test event (later tracks with `defineWebhookEvent`).
- A webhook delivery service such as Svix (decision 003).
- Ordering guarantees between deliveries (each delivery is independent; receivers use `version`).

## Decisions taken by default

Each is decided in the design with its reason.

- Deliveries from the outbox through one job per delivery (2.16).
- The payload built at delivery as the endpoint's role; nothing stored (2.17).
- The Standard Webhooks signature with a 24-hour overlap at rotation (2.18).
- Every call through the gate, `https` and port 443 only (2.19).
- Retries scheduled with `runAt` for 24 hours; pause after ten failures (2.20).
- An endpoint's role given under the delegation rule, with a fresh sign-in (2.21).
- A registry of event types (2.22).

## Screens for later

Owner rule of 9 December 2026 (`docs/DECISIONS.md`, builder rule 16 of `autobuild/RULES.md`): no new UI
until the owner sends the mockups. The screens below were taken out of this track and are listed in
`autobuild/UI_DEFERRED.md`; the data, logic, procedures and jobs they call stay in the steps above.
Existing screens keep working and their tests stay as they are.

| Old step | What the screen must do | API procedures |
| --- | --- | --- |
| old T09ES06, T09ES07 | Client `/settings/webhooks` (design 4.3): endpoints, create with the fresh sign-in prompt, secret shown once with the verification recipe, test, rotate, disable and resume, deliveries with redeliver; settings menu item; namespace `webhooks`; staff tenant usage view shows `webhook_deliveries`; `e2e/webhooks.spec.ts`, `e2e/a11y/webhooks.spec.ts` | `webhooks.events`, `webhooks.list`, `webhooks.create`, `webhooks.update`, `webhooks.rotateSecret`, `webhooks.remove`, `webhooks.test`, `webhooks.deliveries`, `webhooks.redeliver`, `webhooks.resume`; admin `usage.daily` |

Step ids were renumbered when the screens were taken out (the design may still name the old ones): T09ES07 → T09ES06, T09ES08 → T09ES07, T09ES09 → T09ES08, T09ES10 → T09ES09; removed: T09ES06.

## Step outline

Tier and effort are suggestions. "Review" is the step's independent review by an agent that did
not see the work. No step builds on Fable. Each step leaves `pnpm verify` green.

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| T09ES01 | Tables and the ported signing | build | `0930_webhooks.sql`; Drizzle, factories, extras; `packages/db/test/webhooks-tables.test.ts`; `packages/server/src/webhooks/sign.ts` and `test/webhooks/{sign.test.ts,receiver.ts}` ported as "Ported from the owner's repository" says, with their `THIRD_PARTY.md` rows; the specification checked if reachable. Proven by `pnpm db:migrate` twice, `pnpm check:migrations`, `pnpm test packages/db/test`, `pnpm test packages/server/test/webhooks/sign.test.ts`, `pnpm check:licences`, `pnpm kpi:k1 --gate`, `pnpm kpi:k4 --gate` | opus, high | opus, high | Q9.30, Q9.31 |
| T09ES02 | Event registry and fan-out | build | `packages/server/src/webhooks/events.ts` with the four events and their payload functions; `packages/server/src/jobs/webhooks-fanout.ts`, registration, feature key `webhooks.core`; `test/webhooks/events.test.ts`, `test/webhooks/fanout.test.ts` with `runJobsUntilIdle()` (matching, held, uniqueness, no statement in the save). Proven by those tests | opus, high | opus, high | Q9.32, Q9.33 |
| T09ES03 | Delivery, retries and pause | build | `packages/server/src/webhooks/deliver.ts`, `jobs/webhooks-deliver.ts`; quota and metric; `test/webhooks/{deliver,retry,pause,once}.test.ts` against the ported receiver on `startTestServer`, with the ported delivery cases. Proven by those tests (KC4) | opus, high | fable, high (permissions: payload as a role; isolation) | Q9.34, Q9.35, Q9.36 |
| T09ES04 | Procedures | build | Contract `webhooks.ts`, handlers, isolation inputs; fresh sign-in and cover check; `test/procedures/webhooks.test.ts` with the ported ping case for `webhooks.test`. Proven by that test | opus, high | fable, high (permissions: delegation) | Q9.37 |
| T09ES05 | Cleanup, isolation, leak and matrix | test | `jobs/webhooks-cleanup.ts`; `test/webhooks/{cleanup,isolation,leak,payload-matrix}.test.ts`; the matrix line in `tools/kpi/k2.mjs`; K1 registry entries and job cases. Proven by `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate`, KC2, KC3 | opus, high | opus, high | Q9.38, Q9.39 |
| T09ES06 | The live check | test | `test:live webhook`. Proven by `pnpm test:live webhook` printing its skip line | sonnet, high | opus, medium | Q9.42 |
| T09ES07 | Harden | harden | Every case of design section 5 for this track present and passing; `effect` set; repairs left by reviews; every ported file has its `THIRD_PARTY.md` row. The review reads fan-out, delivery, signing and the procedures end to end. Proven by `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate`, KC2, KC3, KC4, `pnpm check:licences` | opus, high | fable, high | Q9.30 to Q9.39 |
| T09ES08 | Acceptance: run and record | accept | `pnpm accept:run --only verify,test:e2e,test:a11y,frozen:reviewed,e2e-gate:reviewed,kpi:k1,kpi:k2,kpi:k3,kpi:k4,kpi:k6 --strict` with KC2, KC3, KC4 added to `tools/accept/suites.json`; K5, K7 read once | sonnet, medium | none | all |
| T09ES09 | Documents | docs | The added lines of Q9.43 | sonnet, medium | sonnet, medium | Q9.43 |

Order: S01; S02 after S01; S03 after S02; S04 after S01; S05 after S03 and S04; S06 after S03 and S04; S07 after S05 and S06; then S08, S09. (Old T09ES02 was split: the ported
signing joined the tables in S01, the event registry joined the fan-out in S02, which it
subscribes; eleven steps became ten. Where design part 9 names T09ES02 for the check of the
Standard Webhooks specification and its section 8 line, that is now T09ES01.)