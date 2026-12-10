# TINBS14 · Independent isolation review of the whole track

## Outcome

An agent that saw none of the work reads the track's diff against `main` with the list of design
section 6 and 13 L7 and repairs what it finds, so the track's changes to tenant isolation, sign-in
and permissions have their independent review (`docs/REQUIREMENTS.md` section 12) before the
merge. You are that agent: you start fresh, with this brief only. This review would have run on
Fable; under the owner's rule of 9 December 2026 (`autobuild/CHAIN.md`, "Fable reviews wait for
the owner") it runs on Opus at high and a Fable pass is owed.

Examine, in this order, each with the code path named:

1. The route lookup and the claim functions (`packages/db/migrations/platform/3600_inbox_routes.sql`,
   `packages/db/src/platform-api.ts`, `packages/server/src/inbox/channels/store.ts`,
   `packages/server/src/inbox/routes.ts`): one tenant per account id, no release or take-over by
   another tenant, claim before write, release on failure.
2. "Verify, then write" in `packages/server/src/routes/inbox-hooks.ts`: nothing read beyond the
   route and secret and nothing written before the signature is proven; unknown account and bad
   signature indistinguishable.
3. The HMAC (`packages/server/src/inbox/channels/test/webhook.ts`): exact bytes, constant time,
   timestamp window on both sides.
4. The system store: only `packages/server/src/inbox/records.ts` imports `@erp/records/system`,
   and it serves only the three bound type ids; every writer keeps ids first with `commandId`.
5. The socket check (`packages/egress/src/socket.ts`, `packages/server/src/adapters/mail-socket.ts`):
   no second lookup, TLS name checked, the test seam unreachable outside `APP_ENV=test`.
6. Ids re-checked before operational state is returned (`packages/server/src/procedures/inbox.ts`,
   `packages/server/src/inbox/leads.ts`): delivery state, channel kind, `unreadCount` only for ids
   `ctx.store` returned in that call; the timeline never shows another lead's or an unreadable
   conversation.
7. Lead resolution (`packages/server/src/inbox/leads-resolve.ts`): keys only from what a channel
   proves, never another tenant's lead.
8. Secrets: no secret in an answer, an audit row, an error text, a job failure or a log line.

Each defect: repair it with a test that fails without the repair. A defect you rate medium or
higher that you cannot repair in this step goes to `docs/security/findings.json` (format of
`docs/HOWTO.md` "Close a security finding"; `"step": "open"` with a reason). Each finding you
repair is recorded with `"step": "TINBS14"` and `closedBy` naming the test file that contains its
id, and `docs/security/findings.lock.json` gets the same step. Problems outside this track go into
your report under `For the chain session:` (not repaired here, `autobuild/CHAIN.md` rule 7).
The closing check needs one tooling repair first: `STEP_ID` in `tools/checks/findings.mjs`
(`/^(P\d{2}|T[A-Z]{0,3}\d{1,2}[A-Z]?)S\d{2,3}[a-z]*$/`) does not accept a track id made of letters
only, so `node tools/checks/findings.mjs --closed TINBS14` refuses the id itself. Widen the
pattern so that `TINBS14` (and `TOBS02`) are step ids while every id accepted today stays accepted
and `S089`, a bare `T03`, `TINB` and `TINBX14` stay refused; prove it with
`tools/checks/test/findings-step-id.test.ts`; add one line at the end of `docs/DECISIONS.md`
("TINBS14: STEP_ID of findings.mjs accepts letter-only track ids such as TINB; no check
loosened, an id that names no step of the chain is still refused").
Finally add one line at the end of `autobuild/FABLE_OWED.md`: `- [ ] TINBS14: independent
whole-track isolation review (design 6 and 13 L7) done on Opus at high; Fable second look owed`.

## Read

- `docs/design/part-36.md` sections 6, 13 L7, D3–D6, D8; `autobuild/SPEC.md` QINB.17, QINB.95
- `git diff origin/main --stat`, then the files named above
- `docs/HOWTO.md` "Close a security finding"
- Do not read `autobuild/reports/**` before you have formed your own findings.

## Owns

- Repairs in `packages/server/src/inbox/**`, `packages/server/src/routes/inbox-hooks.ts`,
  `packages/server/src/procedures/inbox.ts`, `packages/egress/src/socket.ts`,
  `packages/server/src/adapters/mail-socket.ts`, `packages/db/migrations/**/36*` (only as a new
  additive migration `3607_…` or platform `3601_…`, never an edit of an applied file), with tests
  under `packages/server/test/**`, `packages/egress/test/**`, `packages/db/test/**`
- `docs/security/findings.json`, `docs/security/findings.lock.json`, `docs/BUILD_REPORT.md` (only through `node tools/checks/findings.mjs --report --write`)
- `tools/checks/findings.mjs` (the `STEP_ID` pattern only), `tools/checks/test/findings-step-id.test.ts`, `docs/DECISIONS.md` (one line at the end)

## Do not change

- Every frozen file; `tools/kpi/**`, `tools/checks/**` but the `STEP_ID` line; the attack cases of TINBS13 (add cases,
  never loosen one); `e2e/**`.

## Done when

- `pnpm verify` exits 0
- `node tools/checks/findings.mjs --closed TINBS14` and `--schema` and `--report` exit 0
- `pnpm test tools/checks/test/findings-step-id.test.ts` passes; `pnpm check:selftest` passes
- `pnpm test packages/server/test/isolation/inbox.test.ts packages/server/test/inbox` passes
- `pnpm kpi:k1 --gate` passes (run it in the background)
- your report lists each of the eight points with what you checked and found, and `For the chain session:`

## Out of scope

- New features; style changes; the acceptance run (TINBS15).
