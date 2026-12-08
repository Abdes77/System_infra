# Spec of track T09E: outgoing webhooks

Part 9 of `docs/plan/BUILD_ORDER.md`, the webhooks of work group F6 of `docs/plan/ROADMAP.md`. The
design is `docs/design/part-09.md` (decisions 2.16 to 2.22, data 3.2, server and client 4.3,
isolation section 5, interfaces 10.3); it holds the exact names and this spec points at its
sections. Step ids `T09ES01` to `T09ES11`. Requirement ids `Q9.30` to `Q9.44`. Migration: tenant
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
- **Q9.40 The Webhooks page.** `/settings/webhooks` (design 4.3): endpoints, create with the fresh
  sign-in prompt, the secret shown once with the verification recipe, test, rotate, disable and
  resume, deliveries with redeliver. Catalog namespace `webhooks`; `start`/`end`; lazy; accessible;
  a settings menu item.
- **Q9.41 Staff usage.** The staff tenant usage view shows `webhook_deliveries`.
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

## Step outline

Tier and effort are suggestions. "Review" is the step's independent review by an agent that did
not see the work. No step builds on Fable. Each step leaves `pnpm verify` green.

| Step | Title | Kind | Produces | Build | Review | Covers |
| --- | --- | --- | --- | --- | --- | --- |
| T09ES01 | Tables | build | `0930_webhooks.sql`; Drizzle, factories, extras; `packages/db/test/webhooks-tables.test.ts`. Proven by `pnpm db:migrate` twice, `pnpm check:migrations`, `pnpm test packages/db/test`, `pnpm kpi:k1 --gate`, `pnpm kpi:k4 --gate` | sonnet, high | opus, medium | Q9.30 |
| T09ES02 | Signing and the event registry | build | `packages/server/src/webhooks/sign.ts`, `events.ts` with the four events and their payload functions; `test/webhooks/{sign,events}.test.ts`; the specification checked if reachable. Proven by those tests | opus, high | opus, high | Q9.31, Q9.32 |
| T09ES03 | Fan-out | build | `packages/server/src/jobs/webhooks-fanout.ts`, registration, feature key `webhooks.core`; `test/webhooks/fanout.test.ts` with `runJobsUntilIdle()` (matching, held, uniqueness, no statement in the save). Proven by that test | opus, high | opus, high | Q9.33 |
| T09ES04 | Delivery, retries and pause | build | `packages/server/src/webhooks/deliver.ts`, `jobs/webhooks-deliver.ts`; quota and metric; `test/webhooks/{deliver,retry,pause,once}.test.ts` against `startTestServer`. Proven by those tests (KC4) | opus, high | fable, high (permissions: payload as a role; isolation) | Q9.34, Q9.35, Q9.36 |
| T09ES05 | Procedures | build | Contract `webhooks.ts`, handlers, isolation inputs; fresh sign-in and cover check; `test/procedures/webhooks.test.ts`. Proven by that test | opus, high | fable, high (permissions: delegation) | Q9.37 |
| T09ES06 | Cleanup, isolation, leak and matrix | test | `jobs/webhooks-cleanup.ts`; `test/webhooks/{cleanup,isolation,leak,payload-matrix}.test.ts`; the matrix line in `tools/kpi/k2.mjs`; K1 registry entries and job cases. Proven by `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate`, KC2, KC3 | opus, high | opus, high | Q9.38, Q9.39 |
| T09ES07 | The Webhooks page and staff usage | build | `apps/client/src/views/settings/webhooks.tsx`, route, menu item, namespace `webhooks`; staff usage line. Proven by `pnpm test apps/client`, `pnpm kpi:k6` | sonnet, high | opus, medium | Q9.40, Q9.41 |
| T09ES08 | Browser suites and the live check | test | `e2e/webhooks.spec.ts`, `e2e/a11y/webhooks.spec.ts`; `test:live webhook`. Proven by `pnpm test:e2e`, `pnpm test:a11y`, `pnpm test:live webhook` printing its skip line | sonnet, high | opus, medium | Q9.40, Q9.42 |
| T09ES09 | Harden | harden | Every case of design section 5 for this track present and passing; `effect` set; repairs left by reviews. The review reads fan-out, delivery, signing and the procedures end to end. Proven by `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate`, KC2, KC3, KC4 | opus, high | fable, high | Q9.30 to Q9.39 |
| T09ES10 | Acceptance: run and record | accept | `pnpm accept:run --only verify,test:e2e,test:a11y,frozen:reviewed,e2e-gate:reviewed,kpi:k1,kpi:k2,kpi:k3,kpi:k4,kpi:k6 --strict` with KC2, KC3, KC4 added to `tools/accept/suites.json`; K5, K7 read once | sonnet, medium | none | all |
| T09ES11 | Documents | docs | The added lines of Q9.43 | sonnet, medium | sonnet, medium | Q9.43 |

Order: S01, S02 (either order); S03 after S01 and S02; S04 after S03; S05 after S01 and S02; S06
after S04 and S05; S07 after S05; S08 after S07 and S04; S09 after S06 and S08; then S10, S11.
