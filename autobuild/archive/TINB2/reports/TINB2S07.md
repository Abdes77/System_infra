STATUS: DONE

# TINB2S07 · The 24-hour window and WhatsApp templates

## Done when

| Item | Command | Result |
| --- | --- | --- |
| `pnpm verify` exits 0 within the limit | `pnpm verify` | `verify: ok in 941.2 s` (exit 0; 905 files passed, 18 skipped; 32,663 tests passed) |
| The step's tests pass; KINB5 prints 0 | `pnpm test packages/server/test/inbox/send/window.test.ts packages/server/test/inbox/whatsapp/templates.test.ts packages/server/test/inbox/send/job.test.ts packages/server/test/procedures/inbox.test.ts packages/server/test/inbox/binding.test.ts packages/config/test/templates` | `Test Files 7 passed (7)`, `Tests 96 passed (96)`; printed `KINB5 free texts outside the messaging window: 0 (inside: 16)` |
| The job isolation suite passes | `pnpm test packages/server/test/isolation/jobs.test.ts` | `Tests 36 passed (36)`, including `tenant job inbox.whatsapp.templates.sync: runs for A while B and C hold marked rows; nothing of B or C is read into what it produces or changed` |
| K1 gate, with the new job covered (run in the background) | `pnpm kpi:k1 --gate` | `K1: 0 leaks (1522 cases, 0 failed; tenant tables covered 67 of 67; tenant procedures covered 132 of 132; tenant jobs covered 33 of 33)`, exit 0 |

**About the time limit.** The brief gives 900 s as `verify_timeout_s`. `autobuild/plan.json` now sets that to 1,000 s (the owner raised it for TINB2 on 17 December; DECISIONS "TINB2: verify_timeout_s 900 -> 1,000"). This run took 941 s: under the 1,000 s gate but over the brief's 900 s. The run before it took 1,022 s, with a 3-second wait in the window test. I cut that wait to 2 s and ran verify again. The new tests are a small part of that time: in this verify run `window.test.ts` took 9.7 s and `whatsapp/templates.test.ts` 0.3 s, each in its own lane. Run alone, they took about 15 s and 5 s including setup. Earlier steps on this machine measured between 682 s and 989 s.

## What was built

- **Window logic** (`packages/server/src/inbox/send/window.ts`):
  - `messagingWindow` is ported from the source.
  - `windowVerdict` holds the spec's rules:
    - WhatsApp: only an approved template after 24 hours.
    - Messenger: a member's text is sent with the `HUMAN_AGENT` tag up to 7 days. The AI and the system never get the tag.
    - Instagram: nothing is sent after 24 hours.
    - Email, widget and test channels have no window.
  - `assertReplyWindow` runs in `inbox.messages.send` before `queueOutbound`. It answers `VALIDATION` `inbox_window_closed` with the catalog's hint.
  - `partWindow` runs in the `inbox.send` job before each part. It reads the thread's `last_inbound_at` again and fails the message with `inbox_window_closed`; parts already sent are kept. It also passes `window`, `standardWindowOpen` and `sentByHuman` to the adapter.
- **Templates** (`packages/server/src/inbox/whatsapp/templates.ts`):
  - Ported: `templateStatusOf`, `templateVariables`, `renderTemplateBody` and `bodyOf`.
  - New: `checkTemplateParams` (positional `{{1}}` or named parameters; values are cleaned and must not be empty), `templateMessage`, encoding and decoding of the stored parameters, `storedTemplateMessage` and `resolveTemplateSend`. A template is accepted only if it is `approved` for that channel, otherwise the answer is `inbox_template_not_approved`. Parameters that do not fit give `inbox_template_params`.
  - The sync job `syncWhatsAppTemplates`, registered in `registerInboxJobs` as `inbox.whatsapp.templates.sync` (queue `automation`, feature `inbox.whatsapp`, daily schedule plus its own event `{ channelId }`):
    - Per WhatsApp channel it reads `templates_list` pages through `connectorTransport`, with source `inbox`.
    - It upserts `tenant.inbox_wa_templates` in one `commitChange` per channel. A template Meta no longer lists becomes `disabled`; drafts are left alone.
    - A failing channel is recorded as an audit row and an `inbox.whatsapp.templates.sync_failed` event, and the other channels go on.
- **Sending a template:**
  - `inbox.messages.send` takes `template: { name, language, params }` instead of `text` (contract schema `inboxTemplateSendSchema`).
  - `queueOutbound` takes `template` as an option. The record's `body` holds the rendered text, and `template_name`, `template_language` and `template_params` are filled. Nothing about the template is stored in `tenant.inbox_messages`.
  - `prepareSend` reads those fields and plans one `template` part.
- **Optional binding keys** (`binding.ts`):
  - `INBOX_FIELD_KEYS` rules can be `optional`. The three template keys are optional.
  - A binding without them keeps working; a template send on it is refused with `inbox_template_unbound`.
  - A bound optional field that no longer fits is left out of the binding. It never makes the binding stale.
- **CRM template:** three fields added to `templates/crm/objects/inbox_message.json` with ids `…036216`, `…036217` and `…036218`.
- **Catalog:** new keys only in `inbox/locales/en.json`: `inbox_template_unbound`, `inbox_template_channel`, `inbox_window_closed_chat` and `template_invalid`.
- **Isolation:** an entry for `inbox.whatsapp.templates.sync` in `packages/server/test/isolation-jobs/inbox.ts`.
- **Records:** `docs/DECISIONS.md` has 6 new lines, including the required "reuse existing channel capabilities, inbox.send gates and queueOutbound instead of port of the source's window fallback resolver" line, the Instagram line, the no-automatic-fallback line and the optional-keys line. `THIRD_PARTY.md` has 4 new rows.

### How the source's tests map to the new ones

- `window.db.test.ts` → `packages/server/test/inbox/send/window.test.ts`:
  - "sends free-form text inside the 24 hours" → same case.
  - "never sends free-form text after 24 hours…" → same case: the message fails with `inbox_window_closed` and nothing is delivered.
  - "checks the window again when sending: without a template nothing free-form goes out" → a window that closes within 2 seconds, between the procedure and the job.
  - The five fallback cases are not ported, because the fallback is not used (see DECISIONS).
- The new KINB5 set covers: 3 Meta kinds × 3 ages (1 hour, 30 hours, 8 days) × member and AI × text and template, through the procedure and through the job. It also covers the window closing between two parts on WhatsApp, Messenger (AI, and member past 7 days) and Instagram, and checks that only the member's Messenger messages carried the tag.
- `server.db.test.ts` "templates" → the sync, state-mapping and "disabled at the next sync" cases in `templates.test.ts`. Creating and removing templates at Meta is not ported (out of scope).
- `server.db.test.ts` "window fallback": "fills the follow-up template" → rendering cases. "refuses a template that is not approved, missing, or has parameters it cannot fill" → refusal cases, plus a case that a template approved only on another channel is refused. The settings-driven cases "nothing to offer…" and "staff template…" are not ported.

### Search and reuse (rules 14 and 15)

- No registry search: this logic is ported from the owner's repository under rule 15.
- Reused from main: the contract's `CHANNEL_CAPABILITIES` window policy, the `inbox.send` job and its failure path, `queueOutbound`, `connectorTransport` with the `whatsapp_cloud` `templates_list` operation, `normalizeLanguage` from `whatsapp/events.ts`, the WhatsApp and Messenger adapters' template body and `messagingTypeFor` tag logic, and the job registry.
- There is no second window and no second send path.

## Deviations

- **Files changed outside Owns:**
  - `packages/server/src/inbox/send/failures.ts`: two codes added to `SEND_ERROR_CODES`, `inbox_window_closed` and `template_invalid` (wiring).
  - The send tests `whatsapp/send.test.ts`, `messenger/send.test.ts` and the code-190 case of `meta/hooks.test.ts`: their customer message was timestamped 12 November 2026 (the fixture's fixed time), which the new rule correctly treats as outside the window. They now pass a timestamp of the current time through the fixtures' own `timestamp` option, so they keep testing a send inside the window. The assertions are unchanged.
  - `packages/config/test/templates/crm-inbox-upgrade.test.ts`: the expected field list of `inbox_message` now includes the three new fields. This test lists the template's fields exactly.
- **New refusal codes not in the brief:** `inbox_template_channel` (a template on a conversation that is not WhatsApp) and `inbox_text_with_template` (both `text` and `template` given).
- **Message kind:** the record's `kind` stays `text` for a template message. The field has no `template` option, and adding one would need a new revision of the field.
- **Optional field of the wrong type:** it is left unbound rather than reported as an issue, so it can never break an existing binding.
- **Sync failures:** a failing channel is recorded as an audit row and an `inbox.whatsapp.templates.sync_failed` event, carrying only the code. The job run still ends `done`.
- **Time limit:** see the note above (941 s against the 1,000 s `verify_timeout_s`; the brief says 900 s).

## Skipped

- None. No live check belongs to this step; the Graph API is the fake behind the real outgoing-call gate.

## UI_DEFERRED

- TINB2 · TINB2S07: in a WhatsApp conversation's reply box, a template picker shown when the 24-hour window is closed (or on request). It shows the catalog's `inbox_window_closed` hint, lists the channel's approved templates with one input per parameter (positional or named), previews the rendered body, and sends through `inbox.messages.send` with `template: { name, language, params }`. The list comes from `inbox.whatsapp.templates.list` and is refreshed by `.sync` (both TINB2S10). Messenger and Instagram show `inbox_window_closed_chat` when a reply is refused.
