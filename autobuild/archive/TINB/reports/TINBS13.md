STATUS: DONE

# TINBS13 · Hardening: 13 attack cases, permission matrix part-36, KINB1, seams

## Done when

- `pnpm verify` exits 0 (run in the background, after the last edit):
  `verify: pnpm typecheck / pnpm lint / pnpm check / pnpm test` → `Test Files 687 passed | 15 skipped (702)`, `Tests 25874 passed | 24 skipped (25898)`, `verify: ok`, exit 0.
- `pnpm test packages/server/test/isolation/inbox.test.ts packages/permissions/test/matrix/part-36.test.ts` passes:
  - `pnpm test:contract packages/server/test/isolation/inbox.test.ts` → `Tests 13 passed (13)` (the isolation folder runs under `test:contract`, as K1 runs it).
  - `pnpm vitest run packages/permissions/test/matrix/part-36.test.ts` → `Tests 127 passed (127)`.
- `INBOX_KPI=1 pnpm test packages/server/test/inbox/kpi.test.ts` (KINB1) → passed, reading:
  `KINB1 600 messages (1000 posts): lost 0, duplicates 0, wrong tenant 0; webhook answer p95 15.2 ms; to stored record p95 2282.0 ms` (targets 150 ms and 5 s). The short form (30 messages, counts checked, no timing target) passes in `pnpm test`.
- `inbox.test.ts` holds `TINB attack 1:` to `TINB attack 13:` (`grep -o "TINB attack [0-9]*:"` lists 1 … 13).
- `pnpm kpi:k1 --gate` (background, re-run after the last edit) →
  `K1: 0 leaks (1245 cases, 0 failed; tenant tables covered 47 of 47; tenant procedures covered 106 of 106; tenant jobs covered 20 of 20)`, exit 0 (the eight inbox tables, the eighteen `inbox.*` procedures and the five inbox jobs are among them).
- `pnpm kpi:k2 --gate` (background) →
  `K2: 100% (8344 of 8344 matrix cases pass, 0 fail (frozen matrix 737, preview matrix 5890, workflow principal matrix 988, matrix folder 729))`, exit 0; the matrix folder count includes the 127 cases of `part-36.test.ts`.
- `node tools/checks/findings.mjs --schema` → `findings ok: docs/security/findings.json, docs/security/findings.lock.json and docs/THREAT_MODEL.md agree`;
  `node tools/checks/findings.mjs --closed TINBS14` → `findings ok: every finding of TINBS14 is closed by its test` (the id is now accepted);
  `pnpm vitest run tools/checks/test/findings-step-id.test.ts` → `Tests 4 passed (4)`;
  `pnpm check:selftest` → `selftest ok: 144 fixtures of 26 checks`.

## What was built

- `packages/server/test/isolation/inbox.test.ts` (new): its own isolation world plus a tenant C on
  the CRM template with a lead of its own. A's member holds `x_inbox_partial` (published in A by
  the file: reads leads last reached on the test channel, `open` conversations and inbound
  messages, writes nothing); A's spare user holds the CRM `viewer`. Cases 1–8 of design 6 and
  9–13 of 13 L7 / QINB.95, each with a control that shows the refused thing exists and works for
  the right caller. Case 4 runs the five inbox jobs for A with real work (a staged message whose
  sender gives B's customer address and C's customer phone, a queued reply) and events naming
  B's and C's ids; B and C fingerprints unchanged, A's sender gets a new lead of A. Case 6 counts
  connections on a local TCP server through the mail socket's test seam (production check code):
  `inbox.channels.create` refuses IP literals and platform hosts (`host`), and rows sealed as the
  store seals with an IP literal, the app host, B's host, and names resolving to 10/8,
  192.168/16 beside loopback, or 169.254.169.254 answer `inbox.channels.test` with `ip_literal`,
  `self_host` or `address_not_public`, the email poll runs, and 0 connections are made; the
  control name reaches the server. Case 7 searches answers, audit rows, outbox rows and console
  output for every form (`needles.ts`) of planted test and mail secrets.
- Mutation spot-check: skipping the webhook signature check fails case 2; dropping the
  conversation read check of `inbox.messages.list` fails cases 5 and 9 (both mutations reverted).
- `packages/permissions/test/matrix/part-36.test.ts` and `part-36-oracle.ts`: conversation,
  message and lead types and the admin, sales and viewer roles read from `templates/crm/objects`,
  seven operations (get, list, create, update own, update another's, delete own, delete another's)
  on both storage settings: 126 cases plus a count case. The oracle is written from the design
  (sales: own records only; viewer: read only). A mutation that runs every role as admin fails 42
  cases.
- `packages/server/test/inbox/kpi.test.ts` (KINB1), in the pattern of the notifications KPI.
- `tools/checks/findings.mjs`: `STEP_ID` widened to
  `/^(P\d{2}|T[A-Z]{0,3}\d{1,2}[A-Z]?|T[A-Z]{1,4})S\d{2,3}[a-z]*$/`; `tools/checks/test/findings-step-id.test.ts`
  proves `TINBS14`, `TOBS02` accepted, every earlier form still accepted (`S089`, `S090` through
  `isStepId`), and `T03`, `TINB`, `TINBX14` (and others) refused, plus `--closed TINB` refused.
- `docs/DECISIONS.md`: the one line the brief names.

## Seams

I read the track's combined diff against `origin/main` for the three kinds of seam the brief
names. For ids first, the ingest writes `lead_command_id` and `conversation_command_id` before
it creates the record, and the outbound row carries `message_id` and `command_id` before
`store.create`. For writers that skip the binding: `@erp/records/system` is imported only in
`inbox/records.ts`, and the ingest, send job and sweep take their store from `inboxRecords`.
For jobs without an isolation entry: the five inbox jobs have entries in `isolation-jobs/inbox.ts`
and K1 covers 20 of 20 jobs.

I also checked these paths:
- the webhook's route lookup and the order "verify, then write";
- `applyStatuses`, which is limited to the channel's own tenant db;
- the member procedures, which return operational state only for ids the store returned;
- the retry rule, which needs a message the caller can read, as design 5 says.

I found no seam that needed a repair. No finding is left open, so `docs/security/findings.json`,
`docs/HUMAN_TODO.md` and `docs/BUILD_REPORT.md` are unchanged.

Rule 14: no generic code was written (tests and a regex), so no search was made. Rule 16: no
screen; no `autobuild/UI_DEFERRED.md` line.

## Deviations

- KINB1 "one replayed twice": every body of the third tenant is delivered three times (the
  original and two replays), 1000 posts for 600 messages. The jobs run through the job harness
  after each batch of 15 messages per tenant. "Webhook to stored record" is measured from the
  first post to the message record's `created_at`.
- The matrix's `table` storage setting puts the template's types (all `json` in the template) on
  `tenant.rt_sample`: labels, references and times go in columns, the rest in `extra`. The role
  ids and field ids stay the template's.
- The attack file publishes a role in A. That publish also publishes the world's open draft
  type, but only in this file's own world.
- A refusal of the store's validation is HTTP 422 (`VALIDATION`). The cases assert 422.
- Case 6 takes the platform's own domains from `APP_DOMAIN` and from the tenant host's domain, not
  from the environment, so the `env-example` check holds.

## Skipped

- None. No live account was needed.
