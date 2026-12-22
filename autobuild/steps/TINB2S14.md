# TINB2S14 · Documents: architecture, how-to, runbook, human to-do, build report, UI_DEFERRED, THIRD_PARTY

## Outcome

The documents describe what this track built, so the next builder and the owner find it without
reading the code. Added sections and lines only (`autobuild/CHAIN.md` rule 4): what other tracks
wrote is never rewritten. `autobuild/SPEC.md` QINB.34. Read the step reports
`autobuild/reports/TINB2S*.md` and the code they name; write nothing the code does not do.

- `docs/ARCHITECTURE.md`: a new section `## Meta, WhatsApp and website chat channels (track TINB2)`
  after `## Unified inbox (track TINB)`: the Meta route (`GET`/`POST /api/inbox/hooks/meta`,
  signature first, per-entry mapping), the connectors `whatsapp_cloud` and `meta_messaging` and the
  connector transport of the send job, the window rules and templates, `inbox.media.fetch` and
  system-written files, the widget (token, sessions, origins, the three routes, limits), the
  ownership proofs (mailbox verification, Meta account check), the refusal floor, the new
  procedures (`inbox.channels.verify`, `inbox.whatsapp.templates.list`, `.sync`,
  `inbox.widget.rotateKey`), tables tenant `3610`–`3617` and platform `3610`
  (`inbox_route_find` only for active tenants whose billing stage is not `shut`,
  `inbox_route_release_channel`, the `whatsapp_account` route kind), the F-08 exemption of the two
  widget POST paths, the optional binding keys (template fields, `attachments`), and the outbox
  event `inbox.thread.human_replied { conversationId, at }` as the contract TINB3 subscribes to.
  The "## 10. API contracts" table already got its rows from TINB2S16 and TINB2S10: only extend
  their text if needed (`packages/api-contract/test/contract.test.ts` must keep passing).
- `docs/HOWTO.md`: a new section `## Connect a Meta channel` (the platform's Meta app and its three
  `META_*` variables, the webhook URL `/api/inbox/hooks/meta` and verify token to enter at Meta,
  subscribing the business account or page to the app, `connections.create` with the token, then
  `inbox.channels.create` with the kind and the account, which proves the account first), and in
  `## Add an inbox channel` one added line: a channel's account must be proven before its route is
  claimed (mailbox verification, provider account check).
- `docs/RUNBOOK.md`: added sections for a revoked Meta token (found by a webhook or by a send) (`connection_revoked`, what the
  administrator does), Meta's retries and the `503` answer, rotating a widget key, an email channel
  stuck `unverified`, and the personal data of `tenant.inbox_widget_sessions` for erasure
  (pattern of `## Inbox: personal data and deleting a tenant`).
- `docs/HUMAN_TODO.md`: check that TINB2S02's (Graph version) and TINB2S03's (Meta app, App
  Review, `META_*` and `META_LIVE_*` variables, `pnpm test:live inbox-meta`) entries exist and are
  complete; add only what is missing.
- `docs/BUILD_REPORT.md`: a section `## Final build, track TINB2` (pattern of
  `## Final build, track TINB`): steps, KPI readings from `autobuild/reports/TINB2S13b.md`, the eight
  must-close points and their tests, the reuse decisions (`grep -n 'TINB2S.*reuse existing'
  docs/DECISIONS.md`), what is not verified (the live Meta check), the frozen change of
  `docs/contracts/records.md`. Then `node tools/checks/findings.mjs --report --write` if the
  findings changed.
- `autobuild/UI_DEFERRED.md`: a part `### Track TINB2 (Meta, WhatsApp and website chat), added by
  TINB2S14` with the rows of "Screens for later" of `autobuild/SPEC.md` (with the step ids that
  built their procedures: TINB2S10 for the channel screens and `inbox.whatsapp.templates.list`,
  TINB2S18 for the widget, TINB2S08b for attachments) plus the mailbox verification screen
  (`inbox.channels.verify`, TINB2S16) and the lines the step reports give for rule 16.
- `THIRD_PARTY.md`: every file ported in this track has its row (compare with the source paths
  named in `autobuild/designs/tinb.md`, "TINB2"); add missing rows only.

Reuse before port (rules 14 and 15, `autobuild/RULES.md`): the documents name the existing code each
piece reuses, as the `reuse existing` lines of `docs/DECISIONS.md` say; a document that describes a
second implementation of something `main` has is a MUST finding for the reviewer.

Also describe what the merge with TINB3 added (`autobuild/reports/TINB2.merge.md`,
`TINB2.merge.review.md`): how far the AI's context of a lead reaches (`inbox/lead-scope.ts`: a key
a website visitor typed proves nothing), a person's reply on Meta holding the lead, and the
standby guard; and the review repairs (`autobuild/reports/TINB2.review-repairs.md`): when a chat joins
a lead and when two leads stay two until TINB4's suggestions, a reply by lead alone, the website
chats' half share of the daily AI requests. `docs/RUNBOOK.md` also says: remove the old channel when
its Meta account went to another workspace (finding F-TINB2-4). HUMAN_TODO 2.11 (uploads from tenants' own sites) is already amended.

Checks: `node tools/verify.mjs --only typecheck`, `lint` and `check` instead of a full
`pnpm verify` (`autobuild/COORDINATION.md` section 7): this step changes documents only.

## Read

- `autobuild/reports/TINB2S*.md` (not the review reports unless a report points to one)
- `docs/ARCHITECTURE.md` section "Unified inbox (track TINB)"; `docs/BUILD_REPORT.md` section "Final build, track TINB"; `docs/RUNBOOK.md` section "Inbox: personal data and deleting a tenant"; `autobuild/UI_DEFERRED.md` lines 225–260
- `autobuild/SPEC.md` "Screens for later"; `autobuild/designs/tinb.md` "TINB2"

## Owns

- `docs/ARCHITECTURE.md`, `docs/HOWTO.md`, `docs/RUNBOOK.md`, `docs/HUMAN_TODO.md`, `docs/BUILD_REPORT.md` (added sections and lines only), `autobuild/UI_DEFERRED.md` (added rows), `THIRD_PARTY.md` (added rows)

## Do not change

- Any code, test or tool (`packages/**`, `apps/**`, `tools/**`, `templates/**`); every frozen file; lines other tracks wrote.

## Done when

- `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check` exit 0
- `grep -q '^## Connect a Meta channel' docs/HOWTO.md` and `grep -q '^## Final build, track TINB2' docs/BUILD_REPORT.md` succeed
- `pnpm test packages/api-contract/test/contract.test.ts` passes
- `docs/ARCHITECTURE.md` names `inbox.widget.rotateKey` and `inbox.thread.human_replied`; `autobuild/UI_DEFERRED.md` names `inbox.whatsapp.templates.list`; `docs/HUMAN_TODO.md` names `inbox-meta`
- `node tools/checks/report.mjs --extras`, `node tools/checks/owner-docs.mjs`, `node tools/checks/findings.mjs --report` and `pnpm check:licences` exit 0
- `git diff --numstat HEAD -- docs/ARCHITECTURE.md docs/HOWTO.md docs/RUNBOOK.md docs/HUMAN_TODO.md docs/BUILD_REPORT.md` shows no removed line

## Out of scope

- Any repair of code (a mismatch goes into the report for the chain session); `docs/DECISIONS.md` (the steps wrote their lines).

## For the reviewer

Check each statement against the code it describes (routes, procedure names, migration numbers,
variable names, commands), that no other track's text was changed, and that every ported file has
its `THIRD_PARTY.md` row.
