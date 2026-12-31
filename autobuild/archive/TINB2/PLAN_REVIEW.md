# Plan review of track TINB2

## Round 1 (15 December 2026)

Three read-only critics, each on Opus at high (the completeness and architecture critic would have
run on Fable; it is owed, `autobuild/FABLE_OWED.md`): completeness and architecture, step design,
model/effort/cost. The coordinator merged their findings into 29 items to apply and one to reject;
the planning agent applied them to `autobuild/plan.json` and the briefs, and
`node autobuild/ab.mjs validate` reports 0 errors.

### MUST

| # | Finding | What was done |
| --- | --- | --- |
| 1 | `models` listed `fable` although no step may use it | `models` is `["haiku","sonnet","opus"]`; retries top out at opus |
| 2 | S12 (independent review) had no review of its own repairs | S12 review opus/high on its own commits only (`git log --grep '^TINB2S12'`), report not read first, FABLE_OWED row; S13's loop requires S12's review report with no exemption |
| 3 | "Suspended" was undefined: `platform.tenants.status` is only active/closed | Refused = status not active or billing stage `shut` (`platform_api.billing_stage`), in the new `inbox_route_find` (platform schema only); tested with `billing_set_past_due` beyond the shut days (S15a); S06/S09 inherit through `_find` |
| 4 | The app's F-08 origin guard and 2 MB cap would refuse the widget | S18 owns a narrow exemption in `packages/server/src/app.ts` for exactly the two widget POST paths, keeps `F-08-origin.test.ts` passing and adds a case for every other `/api/*` POST; named in S18's and S12's review lists |
| 5 | A 25 MiB multipart upload duplicated main's signed upload flow (rule 15) | S18 reuses `uploadStart`/`signUpload`/`uploadComplete` checks (extracted once into `files/complete.ts`) for a session; rows `uploaded_by` null tied to `pending_files` (column added in S01); bodies under 2 MB |
| 6 | Widget list could show drafts, queued or failed messages | S09: only `stored` inbound and `sent`/`delivered`/`read` outbound; tested with a draft and a failed row |
| 7 | The contract test compares `docs/ARCHITECTURE.md` "## 10. API contracts" with the contract | S16 adds `verify` to the `inbox.channels` row; S10 adds `inbox.whatsapp.templates` and `inbox.widget` rows; S14 only extends |
| 8 | Catalog keys inconsistent | S02 creates `inbox_widget_refused`, `inbox_widget_limited`, `inbox_template_params`, drops `inbox_widget_origin`; `inbox_window_closed` sits beside the existing `error.window_closed` (procedure refusal vs job failure); later steps own `en.json` for their new keys |
| 9 | Connection and account ids modelled three ways | One model stated in S03/S04 and repeated in S05/S10: connection only in `connection_id`, account ids only in the connection's settings, `externalId` must equal the connection's id (`inbox_connection_invalid`) |

### SHOULD

| # | Finding | What was done |
| --- | --- | --- |
| 10 | Missing dependencies | S09 depends on S02; S13 on S17 |
| 11 | S15 mixed DB and timing work | Split: S15a (must-close 3, 4, 6: migrations, `release_channel`, index, reconcile, remove) and S15b (2, 5: `refusal.ts`, uniform refusals, timing test, poll), each with an independent opus-high review and FABLE_OWED row; S15b adds `refusalHooks.floorMs` so other test files do not sleep the floor |
| 12 | S08 mixed a frozen clause with the media job | Split: S08a (records.md §1.8 and the attachments clause, `claimFiles`, one writer `storeSystemAttachment`, `{ type: 'storage', fileId }`, record line, independent review) and S08b (job, poll references, field; review opus high); S13's loop and frozen check updated |
| 13 | Reviews too weak for S02, S04, S05, S07 | Raised to opus/high; FABLE_OWED rows for S02 (META_APP_SECRET) and S04 (shared send job); S05's reviewer checks the ingest profile call; S07's daily fan-out added to S12's list |
| 14 | S12 lacked the jobs and send path | Ninth point added |
| 15 | S13 review adds nothing | S13 review null; builder stays opus/medium |
| 16 | Redundant checks | `kpi:k1` dropped from S06 and S18; `pnpm check` dropped from S02 and S03 |
| 17 | Verify time not stated per step | Every brief: the step verify limit is 900 s, never raised; reports give each new test file's duration; S11's default leads test covers at most 5 people |
| 18 | FABLE_OWED rows pointed at themselves | Rows end with `` `git log --oneline --grep '^<step>:'`: <hashes> `` |
| 19 | No widget session resume | Optional `token` in the session start: same channel and origin, live row, sliding `expires_at` (S09, S18), tested |
| 20 | WhatsApp account events were dropped | S10 claims a route of kind `whatsapp_account` (the existing kind check allows it, no migration) and teaches the reconcile; S06 applies app removal as `connection_revoked` on that tenant's channels, tested |
| 21 | Revoked token found while sending | S06 routes the send job's `connection_revoked` through the same `signals.ts` handler, tested |
| 22 | Server db tests of the source unassigned | WhatsApp (14) and Messenger/Instagram (13) cases assigned to S06, S07, S10 (OAuth and voice not ported); reports carry a case map |
| 23 | Case floors too high, attack count check | S04 ≥ 17, S05 ≥ 30; S11 counts `it("TINB2 attack` with single or double quotes (Biome writes titles with an apostrophe in double quotes, so `it('TINB2 attack` alone would undercount), at least 15; identical answers exclude `x-request-id` |
| 24 | Verification mail abuse | S16 counts per channel, per address hash across tenants and per tenant, reads the suppression list first, and needs a new proof after an IMAP host or user change |
| 25 | TINB3 seam for human replies | S06 writes outbox event `inbox.thread.human_replied { conversationId, at }` in the same change; DECISIONS line (S06), ARCHITECTURE (S14), tested |
| 26 | New binding keys would stale existing bindings | Chosen: optional keys in `readBinding` (S07 template fields, S08b `attachments`), with a binding test; no rebind lines needed |
| 27 | Widget-only keys and joined leads | S11 attack 17 (widget list never shows another conversation of the lead); DECISIONS line and a chain-session note for TINB3/TINB4 |
| 28 | Each step built its own Meta fixtures | S04 owns `metaChannel(t, kind, { externalId })` in `packages/server/test/inbox/support.ts`; later briefs use it |
| 29 | S14's kind | `docs` (validate warns that the last step is not `accept`; answered here: the acceptance is S13, the documents follow it by the chain's rule) |

### Rejected

- Moving builders down to sonnet (S01, S02, S05, S13): quality first; builders stay opus.

Validate after round 1: valid, 20 steps (opus/high 16, opus/medium 3, sonnet/medium 1), 0 errors,
1 warning (item 29).
