# TINBS13 · Hardening: attack cases, permission matrix, ingest KPI

## Outcome

The track's isolation and permission claims are proven by tests written apart from the code, and
read as one diff. `autobuild/SPEC.md` QINB.17, QINB.95, KPI KINB1.

- `packages/server/test/isolation/inbox.test.ts` (new): tenant A's member against tenant B's
  data, each case titled `TINB attack <n>: …`, the eight cases of design 6:
  1 a webhook naming A's account lands only in A, whatever host it is sent to; 2 a webhook signed
  with B's test-channel secret for A's account → `401`, nothing staged; 3 B cannot claim nor
  release A's route (`ROUTE_TAKEN`); 4 `inbox.ingest`, `inbox.send`, `inbox.email.poll`,
  `inbox.sweep`, `inbox.routes.reconcile` run for A touch no row and no record of B or C;
  5 `inbox.messages.list` with B's conversation id → `NOT_FOUND`, with a conversation of A the
  member may not read → `NOT_FOUND`, delivery state never returned for an id the store did not
  return; 6 a mail host resolving to a private address, a platform host or an IP literal is
  refused before any connection; 7 no procedure answer and no audit row of a channel change holds
  a secret; 8 a member without update on conversations cannot set status or assignee;
  and the lead cases of design 13 L7 / QINB.95, numbered 9 to 13: `inbox.leads.timeline` with B's
  lead → `NOT_FOUND`; a lead of A the member cannot read → `NOT_FOUND`; a timeline never holds a
  message of a conversation the member cannot read nor of another lead; `resolveLead` never
  finds a lead of another tenant whatever the keys; `unreadCount` returned only for listed ids.
- `packages/permissions/test/matrix/part-36.test.ts`: conversation, message and lead types
  under the three CRM roles (admin, sales, viewer), both storage settings, read / create / update
  / delete through the record store, at least 40 cases, in the shape of
  `packages/permissions/test/matrix/part-03.test.ts`, so K2 counts it.
- `packages/server/test/inbox/kpi.test.ts` (KINB1): 600 test-channel messages over 3 tenants (one
  replayed twice): 0 lost, 0 duplicates, 0 in a wrong tenant; webhook answer p95 at most 150 ms;
  webhook to stored record p95 at most 5 s with the job harness.
- Read the track's combined diff (`git diff origin/main -- packages templates tools`) for seams
  between the steps (an ids-first order broken, a writer that skips the binding, a job without
  its isolation entry) and repair each with a test. A finding you do not repair goes to
  `docs/security/findings.json` with `"step": "open"` and a reason (`docs/HOWTO.md` "Close a
  security finding" for the format).

## Read

- `docs/design/part-36.md` 6, 13 L7; `autobuild/SPEC.md` QINB.17, QINB.95, KINB1
- `packages/server/test/isolation/world.ts`, `procedures.test.ts` (first 80 lines), `connectors.test.ts` (first 120 lines, the pattern of an attack file)
- `packages/permissions/test/matrix/part-03.test.ts`, `part-03-oracle.ts`; `tools/kpi/k2.mjs` (lines 1–30)
- The inbox code: `packages/server/src/inbox/**`, `packages/server/src/routes/inbox-hooks.ts`, `packages/server/src/procedures/inbox.ts`

## Owns

- `packages/server/test/isolation/inbox.test.ts`, `packages/permissions/test/matrix/part-36.test.ts` (and an oracle file beside it if needed), `packages/server/test/inbox/kpi.test.ts`
- Repairs in `packages/server/src/inbox/**`, `packages/server/src/routes/inbox-hooks.ts`, `packages/server/src/procedures/inbox.ts`, `packages/egress/src/socket.ts`, with a test each
- `docs/security/findings.json`, `docs/security/findings.lock.json` (open findings only)

## Do not change

- Every frozen file; `tools/kpi/**`; `packages/server/test/isolation/faults.ts`; the tests of
  earlier steps (add cases beside them, never loosen them); `e2e/**`.

## Done when

- `pnpm verify` exits 0
- `pnpm test packages/server/test/isolation/inbox.test.ts packages/permissions/test/matrix/part-36.test.ts packages/server/test/inbox/kpi.test.ts` passes
- `inbox.test.ts` holds the cases `TINB attack 1:` to `TINB attack 13:`
- `pnpm kpi:k1 --gate` passes: 0 leaks, the eight inbox tables, the eighteen `inbox.*`
  procedures and the five inbox jobs covered (run it in the background)
- `pnpm kpi:k2 --gate` passes at 100 % with `part-36.test.ts` counted (run it in the background)
- `node tools/checks/findings.mjs --schema` passes

## Out of scope

- The independent review of the whole track (TINBS14); acceptance (TINBS15).
