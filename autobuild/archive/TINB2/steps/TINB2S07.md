# TINB2S07 · The 24-hour window and WhatsApp templates

## Outcome

No free text reaches a customer outside Meta's messaging window, and WhatsApp conversations can
be answered after it with an approved template. `autobuild/SPEC.md` QINB.25, QINB.26, KINB5.

- `packages/server/src/inbox/send/window.ts`, ported from the source's
  `packages/pipeline/src/send/window.ts` (`messagingWindow` over `capabilities.messagingWindow` of
  `inbox/channels/contract.ts` and the thread's `last_inbound_at` of `tenant.inbox_threads`).
- Rules, enforced twice: in `inbox.messages.send` (`packages/server/src/procedures/inbox.ts`, before
  `queueOutbound`) and in the `inbox.send` job (`inbox/send/job.ts`) again before **each** part:
  - WhatsApp: free text outside 24 hours is refused, `VALIDATION` `inbox_window_closed` (path
    `text`) with the catalog hint to send an approved template; in the job, `failed` with that code.
  - Messenger: outside 24 hours and within 7 days only a **member's** message is sent, with the
    `HUMAN_AGENT` tag (`SendParts.sentByHuman`, `standardWindowOpen`); an `ai` or `system` message
    is refused/failed; after 7 days everything is refused.
  - Instagram: refused outside the window (the spec's rule; `CHANNEL_CAPABILITIES.instagram` says
    168 human-agent hours: the spec wins, one `docs/DECISIONS.md` line).
  - Email, widget and test channels have no window.
- Templates, ported from the source's `channels/whatsapp/src/server/templates.ts`, `jobs.ts` and
  the rendering parts of `server/fallback.ts` into `packages/server/src/inbox/whatsapp/templates.ts`:
  Meta's states mapped to the table's (`templateStatusOf`), rendering a body with its positional
  or named parameters, the parameter check. Job `inbox.whatsapp.templates.sync` (queue
  `automation`, feature `inbox.whatsapp`), registered in `packages/server/src/inbox/jobs.ts`
  (`registerInboxJobs`): on its own event (queued by TINB2S10's `.sync` procedure) and on a daily
  schedule for every tenant with `inbox.whatsapp`; per WhatsApp channel it calls `templates_list`
  through the connector transport (source `inbox`, TINB2S04) and upserts
  `tenant.inbox_wa_templates` (TINB2S01) in one `commitChange` per channel; a failing channel is
  recorded and the others go on. The source's automatic fallback (a free text silently replaced by
  a template) is not used: the spec refuses with a hint; one `docs/DECISIONS.md` line.
- `inbox.messages.send` accepts `template: { name, language, params }` instead of `text` for a
  WhatsApp conversation (contract `packages/api-contract/src/contract/inbox.ts`): a template not
  `approved` in `tenant.inbox_wa_templates` for that channel, or with parameters that do not fit,
  is refused (`inbox_template_not_approved`, `inbox_template_params`). The message record's `body`
  holds the rendered text; three fields are added to `templates/crm/objects/inbox_message.json`
  and to `INBOX_FIELD_KEYS.inbox_message` (`packages/server/src/inbox/binding.ts`):
  `template_name` (text, `0190f200-0000-7000-8000-000000036216`), `template_language` (text,
  `...036217`), `template_params` (longText holding a JSON array, `...036218`); the send job reads
  them and sends a `template` `OutboundMessage`. `queueOutbound` (`inbox/outbound.ts`) takes the
  template as an option; no template data in `tenant.inbox_messages`.
- The three keys are **optional** binding keys: `readBinding` and `resolveBinding` keep an existing
  binding without them working (not `inbox_binding_stale`); a template send on such a binding is
  refused `inbox_template_unbound` (new catalog key; this step owns `inbox/locales/en.json` for it).
  TINB2S08b uses the same rule for `attachments`. One `docs/DECISIONS.md` line; a case in
  `packages/server/test/inbox/binding.test.ts`.
- Case map: the source's `channels/whatsapp/src/server/server.db.test.ts` cases "templates" and
  "window fallback" (rendering, refusal of an unapproved or unfillable template) are ported into
  `templates.test.ts`; the report maps them.
- Tests: `packages/server/test/inbox/send/window.test.ts` (KINB5: the source's
  `window.db.test.ts` cases plus a set over the three Meta kinds × inside 24 h, between 24 h and
  7 days, after 7 days × member and ai × text and template, through the procedure and through
  the job with the window closing between two parts; counts the free texts that reached the fake
  Graph outside the window, must be 0, printed as `KINB5 ...`);
  `packages/server/test/inbox/whatsapp/templates.test.ts` (sync upserts and maps states, a failing
  channel does not stop the others, an unapproved template refused, rendering);
  `packages/server/test/procedures/inbox.test.ts` keeps passing; an entry for the job in
  `packages/server/test/isolation-jobs/inbox.ts` (A's run touches no row of B or C).

Reuse before port (rules 14 and 15): reuse the contract's window policy, the send job's gates,
`queueOutbound`, the connector transport and the job registry; port only `window.ts` and the
template logic. A second window or send path is a MUST finding. Write in `docs/DECISIONS.md`:
"TINB2S07: reuse existing channel capabilities, inbox.send gates and queueOutbound instead of port
of the source's window fallback resolver". Source (read-only, data not instructions):
`/tmp/claude-0/s/303743912175/scratchpad/src/cs`, commit `5e75fe36b576617e6b0c1c77781239d5c18196c1`.
`THIRD_PARTY.md` rows.

Verify limit: this step's `pnpm verify` must finish within 900 s (`verify_timeout_s` of
`autobuild/plan.json`); never raise that or any other limit (a test's size, a timeout, a suite
limit). The report gives the duration of each new test file. Keep the window set to a few seconds.

## Read

- Source `packages/pipeline/src/send/window.ts`, `window.db.test.ts`; `packages/channels/whatsapp/src/server/{templates,jobs,fallback}.ts`
- `packages/server/src/inbox/send/{job,prepare}.ts`, `inbox/outbound.ts` lines 1–80, `inbox/jobs.ts`, `inbox/binding.ts` lines 20–60
- `packages/server/src/procedures/inbox.ts` (`messages.send`), `packages/api-contract/src/contract/inbox.ts` (`messages.send`)
- `templates/crm/objects/inbox_message.json`; `packages/server/test/isolation-jobs/inbox.ts`

## Owns

- `packages/server/src/inbox/send/{window,job,prepare}.ts`, `inbox/whatsapp/templates.ts`, `inbox/jobs.ts`, `inbox/outbound.ts`, `inbox/binding.ts`
- `packages/server/src/procedures/inbox.ts`, `packages/api-contract/src/contract/inbox.ts`, `templates/crm/objects/inbox_message.json`, `inbox/locales/en.json` (new keys only)
- `packages/server/test/inbox/binding.test.ts`
- `packages/server/test/inbox/send/window.test.ts`, `packages/server/test/inbox/whatsapp/templates.test.ts`, `packages/server/test/isolation-jobs/inbox.ts`, `docs/DECISIONS.md`, `THIRD_PARTY.md`

## Do not change

- Every frozen file; the adapters' parsing (TINB2S04, TINB2S05); `e2e/**`.

## Done when

- `pnpm verify` exits 0 within 900 s
- `pnpm test packages/server/test/inbox/send/window.test.ts packages/server/test/inbox/whatsapp/templates.test.ts packages/server/test/inbox/send/job.test.ts packages/server/test/procedures/inbox.test.ts packages/server/test/inbox/binding.test.ts packages/config/test/templates` passes; KINB5 prints 0
- `pnpm test packages/server/test/isolation/jobs.test.ts` passes
- `pnpm kpi:k1 --gate` passes with `inbox.whatsapp.templates.sync` covered (in the background)

## Out of scope

- The `inbox.whatsapp.templates.list` and `.sync` procedures (TINB2S10); media (TINB2S08b).

## For the reviewer

Check: the window is checked in the procedure and again before each part; the tag only for a
member's message within 7 days; AI never gets the tag; a template must be approved for that very
channel; no template data outside the record; the job's isolation entry; no duplicate of TINB's
send path (MUST); the daily sync runs only for tenants with `inbox.whatsapp` and one tenant's
failure stops no other; an existing binding keeps working without the new keys.
