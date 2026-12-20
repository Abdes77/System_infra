STATUS: DONE

# TINBS15 - Acceptance run of the track

## Done when

- **`pnpm verify` exits 0.** It ran as the `verify` suite of the strict acceptance run below: `pass 825.6 s verify` (the run at 14:12 UTC). Before that, the session's first run had also passed it (926.9 s).
- **`pnpm accept:run --only verify,test:e2e,check:selftest,frozen:reviewed,e2e-gate:reviewed,egress:attacks,kpi:k1,kpi:k2,kpi:k4 --strict` exits 0.** I ran it in the background, and it ended with `EXIT=0`:
  ```
  pass        825.6 s  verify
  pass       2009.8 s  test:e2e
  pass         12.9 s  check:selftest
  pass         73.5 s  kpi:k1
  pass           25 s  kpi:k2
  pass          180 s  kpi:k4
  pass          0.2 s  frozen:reviewed
  pass            0 s  e2e-gate:reviewed
  pass          2.6 s  egress:attacks
  ```
  - `test:e2e` counts: `{"passed":184,"failed":0,"flaky":0,"skipped":0,"didNotRun":0}`, `184 passed`.
- **The four KINB tests pass with `INBOX_KPI=1`.** I ran each one alone with `INBOX_KPI=1 pnpm test <file> --silent=false`; each exited 0, and the readings are below. These are the runs after the repair to the tests.
- **`git diff --stat origin/main -- e2e` prints nothing.** Confirmed (empty output).
- **`node tools/checks/frozen.mjs --reviewed` exits 0.** Output: `frozen ok: 52 frozen files match the manifest and are reviewed`.
  - `node tools/checks/findings.mjs --schema` also exits 0: `findings ok: docs/security/findings.json, docs/security/findings.lock.json and docs/THREAT_MODEL.md agree`.
  - `node tools/checks/e2e-gate.mjs --reviewed` exits 0: `e2e-gate ok: 0 recorded exceptions are reviewed`.
- **Every review report of item 7 exists.** `autobuild/reports/TINBS{01,02,04,07,09,10,11,12,14,17,18}.review.md` all exist and are not empty (between 3,664 and 6,374 bytes). `grep -c TINBS<id> autobuild/FABLE_OWED.md` gives 1 for each of the eleven, TINBS14 included.
- **The report has the readings.** See below.

## Readings (target, verdict)

All of these are also rows of `docs/KPI_LOG.md`, which only has lines added.

- **K1** (target: 0 leaks, every table, procedure and job covered): `K1: 0 leaks (1246 cases, 0 failed; tenant tables covered 47 of 47; tenant procedures covered 106 of 106; tenant jobs covered 20 of 20)`. **Met.**
  - The 47 tables include the eight inbox tables in `erp_test`: `inbox_channels`, `inbox_identities`, `inbox_identity_keys`, `inbox_lead_state`, `inbox_message_parts`, `inbox_messages`, `inbox_settings` and `inbox_threads`.
  - The 106 procedures include all eighteen `inbox.*` procedures listed in `packages/server/test/isolation-inputs/inbox.ts`.
  - The 20 jobs include `inbox.ingest`, `inbox.send`, `inbox.email.poll`, `inbox.sweep` and `inbox.routes.reconcile` (from `isolation-jobs/inbox.ts`).
  - `k1.mjs` counts no routes. The route `POST /api/inbox/hooks/test` is proven by two cases in `packages/server/test/isolation/inbox.test.ts`:
    - "TINB attack 1: a webhook naming A's account lands only in A, whatever host it is sent to"
    - "TINB attack 2: a webhook for A's account signed with B's test-channel secret answers 401 and stages nothing in A or B"
- **K2** (target: 100 %): `K2: 100% (8344 of 8344 matrix cases pass, 0 fail (frozen matrix 737, preview matrix 5890, workflow principal matrix 988, matrix folder 729))`. `part-36.test.ts` is in the command K2 ran. **Met.**
- **K4** (target: 0 failed of at least 5,000): `0 failed of 5110 requests (60/s over 85 s; latency p50 18 ms, p95 279 ms); old browser session kept working; jobs: 1534 events counted, 0 lost, 0 run twice`. The rehearsal database is built from the tree's migrations, so it includes tenant 3600 to 3606 and platform 3600. **Met.**
- **K3** (target: not worse than `main`; absolute targets 300 ms for the list and 1,000 ms for the grouped total):
  - `pnpm accept:run --only kpi:k3`: list p95 38.6 ms, grouped total 1174.5 ms. The record index was ready, so this is a real reading. The suite marks it `missed` on the absolute 1,000 ms.
  - `node tools/kpi/k3-compare.mjs --base 42506fca --rounds 7`: `branch median total 1330.7 ms, base 1340.8 ms (ratio 0.992); not worse; absolute 1000 ms not met`.
  - **Verdict: not worse than the base, which is what the track requires.** The absolute miss shows equally on the base, so it comes from this machine's speed today, not from the track.
  - I compared against `42506fca` rather than `main`; see Deviations.
- **K5**: signup 5.4 s, provisioning 1.07 s. **Met** (pass, not worse than main).
- **K6**: navigation p95 50.6 ms, shell 294.93 kB gzip. **Met.**
- **K7**: 68 of 68 fixture cases open, 0 fail. **Met.**
- **KINB1** (target: 0 lost, 0 duplicates, 0 in a wrong tenant; webhook answer p95 at most 150 ms; to stored record p95 at most 5 s): `KINB1 600 messages (1000 posts): lost 0, duplicates 0, wrong tenant 0; webhook answer p95 16.5 ms; to stored record p95 2305.0 ms`. **Met.**
- **KINB2** (target: 0 lost, 0 duplicates, all 30 automatic messages skipped): the case "KINB2: 200 messages with a forced restart mid-way and a UIDVALIDITY change: 0 lost, 0 duplicates, the 30 automatic ones skipped; a run stops at 50 and returns again" passed, with 11 of 11 tests passing. **Met.**
- **KINB3** (target: 0 parts sent twice, 0 lost): `KINB3 {"replies":100,"parts":300,"runs":700,"attempts":600,"sentTwice":0,"lost":0}`, with 24 of 24 tests passing. **Met.**
- **KINB12** (target: one lead per person; both p95 at most 300 ms): the case "every person writing on two channels with one address or number has exactly one lead" passed. `KINB12 leads.list p95 44.7 ms over 10100 leads; timeline p95 51.1 ms over 2002 messages (60 calls each)`. **Met.**
- **Browser suite** (target: no new tests, 2,100 s cap untouched): 184 of 184 passed in 2009.8 s, and the e2e diff against `origin/main` is empty. **Met.**
- **GitHub `e2e` run**: `gh api "repos/Abdes77/System_infra/actions/runs?branch=main&per_page=5"` shows the latest `main` run is 48797216556 (`ci`, head 70afa92e, 13:57 UTC): completed, success. Its jobs:
  - `verify` success (13:57:30 to 14:11:41)
  - `e2e` success (13:57:30 to 14:32:12, about 34.7 min)
  - `migrate` success
  - `deploy` success
  
  The four runs before it all succeeded.
- **Security findings**: no finding of the track is open at high. F-19 (medium) and F-20 (low) were both closed by TINBS14. The only findings without `closedBy` are F-06 and F-13 (low, accepted) and F-18 (low, open), none of them from this track. I added no new finding.

## Requirements

- **QINB.1 Tables**
  - `packages/db/migrations/tenant/3600_inbox_settings.sql` to `3605_inbox_message_parts.sql`, and `packages/db/migrations/platform/3600_inbox_routes.sql`.
  - Proven by `packages/db/test/inbox-tables.test.ts` and `packages/db/test/client-role.extras.json`.
  - K4 migrates them under load.
- **QINB.2 Record types**: `templates/crm/objects/inbox_conversation.json` and `inbox_message.json`. Proven by `packages/config/test/templates/templates.test.ts`, `packages/config/test/integration/crm-roles.test.ts` and `packages/config/test/templates/crm-inbox-upgrade.test.ts`.
- **QINB.3 Binding**: `packages/server/test/inbox/binding.test.ts`.
- **QINB.4 System store**: `packages/server/test/inbox/records.test.ts`. The record line and review are checked by `frozen.mjs --reviewed`.
- **QINB.5 Feature keys and catalog**: `packages/server/test/inbox/contract.test.ts` (`inboxText` and the catalog). `check:literal-text` runs inside `pnpm verify`.
- **QINB.6 Channel contract**: `packages/server/test/inbox/contract.test.ts`.
- **QINB.7 Mail socket**
  - `packages/egress/test/socket.test.ts` and `packages/server/test/adapters/mail-socket.test.ts`.
  - The `egress-only` fixture `tools/checks/fixtures/egress-only/imapflow-import`, run by `check:selftest`.
  - `egress:attacks` in the strict run.
- **QINB.8 Email core**: `packages/server/test/inbox/email/core.test.ts` and `packages/server/test/inbox/email/transport.test.ts`.
- **QINB.9 Email poll**: `packages/server/test/inbox/email/poll.test.ts` (KINB2).
- **QINB.10 Staging and ingest**: `packages/server/test/inbox/ingest.test.ts` and `packages/server/test/inbox/kpi.test.ts` (KINB1).
- **QINB.11 Sending**: `packages/server/test/inbox/send/job.test.ts` (KINB3), `packages/server/test/inbox/send/split.test.ts` and `packages/server/test/inbox/outbound.test.ts`.
- **QINB.12 Test channel**: `packages/server/test/inbox/channels/test-channel.test.ts`, `packages/server/test/inbox/hooks-test.test.ts` and `packages/server/test/inbox/channels/secrets.test.ts`.
- **QINB.13 Routes claimed and released**: `packages/server/test/inbox/reconcile.test.ts`, `packages/server/test/procedures/inbox-admin.test.ts`, and TINB attack 3 in `isolation/inbox.test.ts`.
- **QINB.14 Sweeper**: `packages/server/test/inbox/sweep.test.ts`.
- **QINB.15 Procedures**: `packages/server/test/procedures/inbox.test.ts` and `packages/server/test/procedures/inbox-admin.test.ts`. Isolation inputs are in `packages/server/test/isolation-inputs/inbox.ts` (K1 covers 106 of 106 procedures).
- **QINB.16 Notifications**: `packages/server/test/inbox/notify.test.ts`.
- **QINB.17 Isolation and permissions**
  - `packages/server/test/isolation/inbox.test.ts`: TINB attack 1 to 14.
  - `packages/server/test/isolation-jobs/inbox.ts`: 5 jobs.
  - `packages/permissions/test/matrix/part-36.test.ts`: in K2.
- **QINB.18 No screen, no browser test**: `git diff --stat origin/main -- e2e` is empty and e2e is 184 of 184. The "Screens for later" rows in `autobuild/UI_DEFERRED.md` are TINBS16's (the documents step).
- **QINB.19 Ported, recorded**: `THIRD_PARTY.md` has 38 inbox rows. The packages are pinned in `pnpm-workspace.yaml`: `postal-mime` 4.2.1, `htmlparser2` 12.0.0, `imapflow` 2.12.2, `nodemailer` 10.6.1 and `libphonenumber-js` 1.13.17. `check:licences` runs in `pnpm verify`.
- **QINB.90 Lead record type**: `templates/crm/objects/lead.json`. Proven by `packages/config/test/templates/templates.test.ts` and `crm-inbox-upgrade.test.ts`.
- **QINB.91 Lead tables**: `packages/db/migrations/tenant/3606_inbox_leads.sql`. Proven by `packages/db/test/inbox-tables.test.ts`.
- **QINB.92 Resolution**: `packages/server/test/inbox/leads-resolve.test.ts`, and TINB attack 12.
- **QINB.93 Lead state**: `packages/server/test/inbox/leads-unread.test.ts`, plus `send/job.test.ts` ("moves the conversation and the lead to the latest message").
- **QINB.94 Lead procedures**: `packages/server/test/procedures/inbox.test.ts` and `packages/server/test/inbox/leads-kpi.test.ts` (KINB12).
- **QINB.95 Lead isolation**: TINB attack 9 to 14 in `isolation/inbox.test.ts`, and `part-36.test.ts`.
- **QINB.96 Lead screens deferred**: no screen was built. The rows go to `autobuild/UI_DEFERRED.md` in TINBS16.

## Repairs made (with tests)

1. **The seed failed on the lead type** (this track's `lead` reference). `pnpm test:e2e` and `kpi:k4` failed in their seed step with `ValidationError ... { path: '0190f200-...-000000036111', code: 'required' }`.
   - Cause: `inbox_conversation` requires a `lead`, but the seed filled record types in id order, and the lead type has the higher id.
   - Fix: `seedOrder` in `tools/seed/index.mjs`. It keeps the id order but puts a type after the targets of its required references; a cycle keeps the id order for what is left.
   - Test: `tools/seed/order.test.ts` (4 cases).
   - After the fix, e2e passed 184 of 184 and K4 passed.
2. **The full KPI forms left rows behind.** The full forms of KINB1, KINB3 and KINB12 left about 1,600 records in the shared `erp_test`. That turned the plans `packages/records/test/index-plan-statements.test.ts` checks: it failed alone, and passed again once those rows were removed.
   - Fix: `removeKpiRows` in `packages/server/test/inbox/support.ts`. The `afterAll` of `kpi.test.ts`, `send/job.test.ts` and `leads-kpi.test.ts` now calls it in full form only, and asserts that 0 records are left.
   - The short forms run by `pnpm verify` are unchanged.

Both repairs have a line in `docs/DECISIONS.md`.

## Deviations

- **K3 base.** I compared K3 with the track's start `42506fca` (merge base) instead of `main` `fdcfdbea`. The base tree's `k3-run.ts` on `main` reads `tenant.storage_state`, which this branch's perf database does not have until `main` is merged; that attempt left a "no reading" row in `KPI_LOG.md`. This is recorded in `docs/DECISIONS.md`.
- **Machine environment, not code.** The local `erp_test` database is long-lived, and its `record_index_v_num_idx` had grown to 375 pages for 16 rows. With that, `index-plan-statements.test.ts` failed again inside full verify runs. This is the same issue TINBS10 and TINBS12 reported.
  - Like those steps, I dropped `erp_test` and recreated it with `pnpm db:setup` and `pnpm db:migrate --target test`. The strict run above then passed.
  - That test will fail again on a machine whose test database keeps growing. The test belongs to the records track; I did not change it.
- **Overlapping and flaky runs.** By mistake, two of my acceptance runs overlapped (accept7 and accept8). They produced load failures: a lock probe in `connectors/call.test.ts`, a timeout in `security/F-14-logo-only.test.ts`, and one e2e failure. I stopped all of them.
  - The final run was alone on the machine and passed every suite.
  - No server I started is still running.
- **K3, K5, K6, K7 run.** `pnpm accept:run --only kpi:k3,kpi:k5,kpi:k6,kpi:k7` exits 0, with K3 marked `missed` on the absolute target and reported as above.

Search (rule 14): not applicable. This step is measurement plus two small test and seed repairs; nothing generic was implemented.

Skipped: none. Every check ran locally. The GitHub run was read through `gh api`.
