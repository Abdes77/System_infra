# TINB2S11 · Hardening: attack cases, permission matrix, leads across channels (KINB13)

## Outcome

Every way this track could leak across tenants or let a stranger in is written down as a test
that fails if the guard goes, written apart from the code it attacks, and the cross-channel lead
promise is measured. `autobuild/SPEC.md` QINB.33, QINB.35 and KINB13; design 6 ("TINB2 adds").

- `packages/server/test/isolation/inbox.test.ts`: new cases titled `TINB2 attack <n>: …` (the file's
  header comment lists them, as it lists TINB's), at least 17:
  1. a Meta POST without a signature, 2. with a wrong one (valid for other bytes): `401`, nothing
  staged in any tenant; 3. the handshake with a wrong verify token: `403`; 4. one body naming A's
  page and B's number stages each entry only in its own tenant; 5. an entry for a suspended
  tenant's account is dropped and its tenant's rows unchanged; 6. tenant B cannot create a channel
  on A's connection; 7. B cannot take A's WhatsApp number with B's own valid token (unproven, or
  `inbox_route_taken`); 8. a widget token of tenant A used with B's key or against B's channel;
  9. a token from another origin; 10. an expired and 11. a revoked (rotated) session; 12.
  `GET /api/inbox/widget/messages` never returns a message of another conversation or tenant;
  13. an unverified mailbox claims no route and stages nothing; 14. refusals of the test hook and
  the widget for known and unknown accounts are identical (status, headers apart from
  `x-request-id`, body) and both wait for the real refusal floor (`refusalHooks.floorMs` set to
  null in this case only, TINB2S15b); 15. `inbox.media.fetch` of A never attaches a file in B nor reads B's
  connection; 16. no procedure answer, audit row, outbox event or log line of the new channel
  kinds holds a token, page token or widget signing secret; 17. when a widget visitor's lead is
  joined with conversations of other channels (the same proven key), `GET
  /api/inbox/widget/messages` still returns only the session's own conversation, never another
  conversation of that lead.
- Widget keys are proven by nobody but the visitor (they become lead keys after the first message,
  QINB.35): one `docs/DECISIONS.md` line says so, and the report's `For the chain session:` notes
  that TINB3 and TINB4 should keep widget-only keys out of AI context or treat them as suggestions.
- `packages/server/test/isolation-jobs/inbox.ts`: `inbox.media.fetch` and
  `inbox.whatsapp.templates.sync` present (TINB2S07, TINB2S08b added them; check they do real work
  for A with events naming B's and C's ids).
- `packages/permissions/test/matrix/part-36.test.ts` and `part-36-oracle.ts`: the message type's
  new fields (`attachments`, `template_name`, `template_language`, `template_params`) under the
  three roles, both storage settings.
- `packages/server/test/inbox/leads-channels.test.ts` (KINB13): one person writes by email (a
  verified email channel, the fake IMAP), then in the widget giving that email and a phone, then on
  WhatsApp from that phone: one lead whose `channels` holds `email`, `widget`, `whatsapp` and whose
  timeline (`inbox.leads.timeline`) holds the three conversations; a set of people over the same
  three channels with proven shared keys (at most 5 people by default; 30, and 300 for the timing, only with `INBOX_KPI=1`) each ends with one
  lead, and two people who share no proven key never share one; printed as `KINB13 ...`.
- Repairs: a case that finds a defect is repaired in the code with that case as its test (say which
  line each case guards). A defect you rate medium or higher that you cannot repair here goes to
  `docs/security/findings.json` (format of `docs/HOWTO.md` "Close a security finding", `"step":
  "open"` with a reason), an item in `docs/HUMAN_TODO.md`, and `node tools/checks/findings.mjs
  --report --write`.
- Also review, as the seam check of this milestone, the combined diff of TINB2S02 to TINB2S18
  against `origin/main` for: a duplicate of something `main` had (rule 15: MUST, repair it), a
  `THIRD_PARTY.md` row missing for a copied file, a catalog key used but missing.

Reuse before port (rules 14 and 15, `autobuild/RULES.md`): the attack cases use the existing world
(`packages/server/test/isolation/world.ts`) and helpers; no second fixture system. Verify time:
`pnpm verify` runs near its 1,000 s gate; the default forms stay a few seconds each.

Verify limit: this step's `pnpm verify` must finish within 900 s (`verify_timeout_s` of
`autobuild/plan.json`); never raise that or any other limit (a test's size, a timeout, a suite
limit). The report gives the duration of each new test file.

## Read

- `docs/design/part-36.md` 6; `autobuild/SPEC.md` QINB.33, QINB.35
- `packages/server/test/isolation/inbox.test.ts` lines 1–120 and one TINB case (line ~485); `packages/server/test/isolation-jobs/inbox.ts`
- `packages/permissions/test/matrix/part-36.test.ts`, `part-36-oracle.ts`; `docs/HOWTO.md` "Close a security finding"
- `git diff origin/main --stat`, then the routes, procedures and services of this track

## Owns

- `packages/server/test/isolation/inbox.test.ts`, `packages/server/test/isolation-jobs/inbox.ts`, `packages/permissions/test/matrix/part-36*.ts`, `packages/server/test/inbox/leads-channels.test.ts`
- Repairs under `packages/server/src/inbox/**`, `routes/inbox-hooks.ts`, `routes/inbox-widget.ts`, `procedures/inbox.ts`, `connectors/types/**`, each with its test
- `docs/security/findings.json`, `docs/security/findings.lock.json`, `docs/HUMAN_TODO.md` (open findings only), `docs/DECISIONS.md` (lines), `docs/BUILD_REPORT.md` (only through `findings.mjs --report --write`)

## Do not change

- Every frozen file; `tools/kpi/**`, `tools/checks/**`; the `TINB attack` cases (add, never loosen); `e2e/**`.

## Done when

- `pnpm verify` exits 0 within 900 s
- `pnpm test packages/server/test/isolation/inbox.test.ts packages/permissions/test/matrix/part-36.test.ts packages/server/test/inbox/leads-channels.test.ts` passes, with at least 15 cases counted by `grep -cE "it\(['\"]TINB2 attack"` (17 written)
- `INBOX_KPI=1 pnpm test packages/server/test/inbox/leads-channels.test.ts` passes and prints KINB13
- `pnpm kpi:k1 --gate` and `pnpm kpi:k2 --gate` pass (in the background); `node tools/checks/findings.mjs --schema` exits 0
- the report names the guarded line of each case and lists the seam findings

## Out of scope

- The independent whole-track review (TINB2S12); acceptance (TINB2S13).

## For the reviewer

Check that each attack asserts what its title says and fails when its guard is reverted (spot-check
at least four), that KINB13 counts honestly, and that no earlier case was loosened.
