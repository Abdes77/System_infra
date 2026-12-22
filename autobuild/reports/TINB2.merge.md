STATUS: PAUSED (stopped on the coordinator's order, 22 December 2026; merge in progress, nothing committed)

# TINB2: merge of origin/main 6befe96f into claude/final-build-tinb2

State: `MERGE_HEAD` exists, no conflict marker is left, no file is unmerged. I ran `git add -A`
before the first test run, so the whole result is in the index (this report is not). No commit, no
push. The work of points 4, 5 and 6 beyond the conflict itself is NOT written yet.

## (a) Conflicted files, all 45 settled (reviewed by nobody yet)

Code:
- `packages/server/src/inbox/binding.ts`: main's delegation to `binding/by-keys.ts`; field keys of both sides; our own copy of the optional-key rule dropped (by-keys does the same).
- `packages/server/src/inbox/signals.ts`: both sides had written `applySignals`. Now ours (channel object, all signal types) plus main's takeover: `recordHumanReply` finds the thread with main's query, calls `pauseLead` first (its lock order), then sets `last_outbound_at` and writes `inbox.thread.human_replied`, and `inbox.provider.takeover` when `handoff.providerInboxTakeover` is on. Counts: `applied, ignored, counted, paused`. The same reply time again rolls everything back, the hold included.
- `packages/server/src/inbox/send/job.ts`: main's withhold and exported `channelContextOf`/`adapterOf`, our connector transport, window check per part and revoked-token handling. `channelContextOf` is now async and takes `(db, actor, channel)`.
- `packages/server/src/inbox/send/prepare.ts`: both (template, then `authorUser`).
- `packages/server/src/inbox/outbound.ts`: both; the create-right check of main runs before our template lookup.
- `packages/server/src/inbox/ingest.ts`: both; `finish` takes the opt-out word, then the media event.
- `packages/server/src/inbox/jobs.ts`: both sides' jobs.
- `packages/server/src/inbox/channels/store.ts`: both; `ai_mode` is parameter `$16` of our update, and a re-proof still sets `unverified`.
- `packages/server/src/procedures/inbox.ts`: both; `aiMode` needs `inbox.ai.reply`; `send` checks the window, then queues with `{ policy }`.
- `packages/server/src/routes/inbox-hooks.ts`: our uniform refusals and Meta route, main's signals on the test hook (now with the channel object) and its 400 for a signal of another account.
- `packages/server/src/app.ts`: main's stages; our two exempt widget calls are passed to `originStage(ORIGIN_CHECKED_ROUTES)`.
- `packages/server/src/connectors/call.ts`, `connectors/types/index.ts`: both; sources `test, workflow, schedule, inbox`; order http, slack, calendly, whatsapp_cloud, meta_messaging.
- `packages/api-contract/src/contract/inbox.ts`: both.
- `packages/db/src/schema/tenant.ts`, `packages/db/src/tenant-tables.ts`: both; the source check is the full union.
- `packages/server/src/inbox/locales/en.json`, `packages/i18n/locales/en.json`: both; `ar-XB.json` regenerated with `pnpm i18n:test-language`.

Tests (union, no case dropped):
- `client-role.extras.json`, `tenant-rows.ts`, `isolation-inputs/inbox.ts`, `isolation-jobs/inbox.ts`, `isolation/inbox.test.ts`, `isolation/world.ts`, `inbox/binding.test.ts`, `email/union.test.ts`, `part-36.test.ts`, `billing-stage/matrix.test.ts`: both sides.
- `packages/db/test/tenant-tables.test.ts`: 53 restore, 40 keep (38 besides the change feed's two).
- `packages/api-contract/test/contract.test.ts`: main's title with our three inbox keys.
- `packages/config/test/format/field-options.test.ts`: main's case with our `NEWER_TYPES` check in place of the plain ban.
- `packages/server/test/connectors/registry.test.ts`: five connectors; main's two probe keys renamed `probe6`, `probe7`.

Documents and generated files:
- `docs/DECISIONS.md`, `THIRD_PARTY.md`, `FABLE_OWED.md`, `HUMAN_TODO.md`, `KPI_LOG.md`: both sides. The `widget/limits.ts` row of `THIRD_PARTY.md` is removed (the ported code is gone).
- `autobuild/kpi.json`: main's readings. `docs/BUILD_REPORT.md`: main's, then regenerated.
- `docs/THREAT_MODEL.md`: main's rows, with our edits put into CF-8.
- `docs/contracts/records.md`: our §1.8 and attachment clause, main's §1.9 and the rest. `tools/contract-frozen.json` re-recorded; the merge record line is in `docs/DECISIONS.md`.
- `docs/security/findings.json` and lock: main's F-29 to F-37, then ours renamed.

## (b) Not settled

No conflicted file is open. Three tests fail after the merge:
1. `packages/server/test/inbox/send/window.test.ts`, "through the job: a member and the AI ...": the AI text is `skipped`, not `sent`. Probable cause (error code not read): the member's message sent first in the same conversation now holds the lead (TINB3), so the AI is withheld. Settle in the test: release the hold (`releaseLead`) before each AI send, or use a conversation of its own. Expectations stay as they are.
2. `packages/server/test/inbox/meta/kpi.test.ts`, "every recorded source fixture ...": `runJobsUntilIdle: still busy after 200 passes`. Cause not known. Find which job keeps answering `again`.
3. `packages/server/test/request-path/route-limiter.test.ts` (main's), "600 POST /api/inbox/hooks/test ...": times out at 30 s. Probable cause: each of the 600 sequential refusals waits for our refusal floor. Settle with the seam `refusalHooks` in the test or by sending in parallel. Do not raise the timeout or lower the 600.

## (c) Edits outside the conflicted files

- `packages/server/src/inbox/ai/reply/job.ts`, `presence.ts`: `showPresence` takes the run's `ctx` (the connector call needs the actor).
- `packages/server/src/middleware/common.ts`: `originStage(exempt)`, empty by default.
- `packages/server/src/inbox/widget/limits.ts`, `widget/service.ts` (comment), `routes/inbox-widget.ts`: main's `clientIp`.
- `packages/db/migrations/tenant/3612_connector_calls_source_inbox.sql`: full union.
- `tools/checks/findings.mjs`: also accepts ids such as `F-TINB2-1` (the format was `F-<digits>` only). A widened check: have it reviewed.
- `packages/server/test/inbox/ai/takeover.test.ts`: main's two signal cases use the new signature and counts. With the takeover setting off the reply now counts `applied: 1, paused: 0` (was `ignored: 1`), because the thread's time is still recorded. Have it reviewed.
- `packages/server/test/inbox/support.ts` (`addChannel` also answers `externalId`), `widget/units.test.ts` (address cases on main's `clientIp`), `channels-release.test.ts` (finding ids).
- `docs/DECISIONS.md`: seven lines "TINB2 merge of main", the record line among them.

## (d) Points 1 to 7

1. Settled. 3612 holds the union, `not valid` then `validate`. Main's migrations followed by our six (the hosted order) and all files on a fresh database give the same `pg_dump -s`, except the place of the column `ai_mode`.
2. Settled for `clientIp`. Consequence: `TRUSTED_PROXY_HOPS` is 1 to 5 for the widget (was 1 to 10) and `CLIENT_IP_HEADER` counts. The binding helper was the other duplicate. No systematic search for more duplicates was made.
3. Settled: F-34, F-35, F-36 are now `F-TINB2-1`, `-2`, `-3`.
4. Partly. TINB3 did not subscribe to `inbox.thread.human_replied`; it applied the signal `human_agent_replied` itself, on the test hook only. The merged `applySignals` also runs from the Meta route, so a Meta reply should now hold the lead. There is NO test of that on Meta yet. Still to write, as "TINB2 merge repair":
   - a test through `POST /api/inbox/hooks/meta`: hold, no AI turn, sent twice;
   - move `handled_through_seq` only when the reply is not older than `last_inbound_at`, else a late redelivery marks a newer customer message as answered;
   - an `unverified` echo (Instagram, no app id) that arrives before our own part's id is stored would silence the AI: compare its text with the thread's messages in `sending` before holding. Main's comment left this match to TINB2.
   A redelivery with an outbound message in between is applied again and could hold a released lead again; no id of a reply is stored.
5. Open.
   - Window: by reading, the job refuses an `ai` or `system` message outside it, and the HUMAN_AGENT tag needs author `member`, so an approved draft (author `ai`) is refused too. The test that covers the AI is failure 1 above; the approved draft has no test.
   - Draft to a visitor: by reading, `listMessages` returns only `sent`, `delivered` and `read`. An existing case covers a draft row; none runs the reply job.
   - **Leak, by reading the code, not reproduced:** `readContext` (`ai/reply/generate.ts`) reads every conversation of the lead. A visitor who types someone's email or phone joins that lead, so the AI's prompt in the visitor's chat holds that person's messages, name and channels. A widget identity giving A's email and B's phone also joins A and B. Do not switch the AI on for widget channels before this is closed.
   - Planned fix: a new `ai/reply/lead-scope.ts` that starts at the conversation's identity and follows equal rows of `tenant.inbox_identity_keys` between identities of the lead whose channel is not `widget`. `leadTimeline` gets an optional set of conversation ids. When the scope is not the whole lead, name, channels and guard keys come from the scope's identities, not the lead record. Tests: victim by email with a visitor typing the address, both directions; the A and B bridge; two proven channels still see each other.
6. Both still open in the code.
   - `checkGates` (`send/job.ts`) lets an `unverified` channel send. Plan: hold as for `paused`, fail after 24 h with `channel_unverified`.
   - `reconcileRoutes` (`inbox/routes.ts`) keeps a route whose channel is `unverified`. Plan: count it as an orphan past `ORPHAN_AFTER_SECONDS`, read the status again after the release, and claim again if it became receiving.
7. Settled: HUMAN_TODO 2.11 allows `PUT` from any origin, with the reason. Our items already carry the track id.

Noted for the chain session, not changed: `metaChannelGuard` (standby messages, story replies) is called by nothing, so the AI does not respect it; a widget visitor never sees `system` messages, so neither the AI's handover notice nor the opt-out confirmation; `/api/inbox/hooks/*` is limited to 600 calls a minute per address, which Meta's senders may reach.

## (e) Commands and results

- `pnpm install`: ok. `pnpm contract:record`, `pnpm api:openapi`, `findings.mjs --report --write`: ok.
- Databases: I dropped and rebuilt the local `erp_dev`, `erp_test`, `erp_test_platform`, `erp_test_tenant`, `erp_test_tenant_b` (stale: 3612 had changed); any local data in `erp_dev` is gone. `pnpm db:setup` and `pnpm db:migrate` (dev, test, split): ok.
- `verify.mjs --only typecheck`: ok, 27.6 s; later edits touched test files only. It does not type-check test files.
- `verify.mjs --only lint`: ok, 4.4 s, before the last test edits.
- `verify.mjs --only check`: failed after 86.9 s at `frozen` only. After the record line, `frozen.mjs` alone: ok, 53 files. The whole check was not run again.
- `vitest run` of server inbox, connectors, procedures, isolation/inbox, isolation-jobs, billing-stage, email/union, security, files, request-path and `tools/checks/test`: exit 1, 2,546 passed, 3 failed (above), 316 s.
- Not run: the rest of `isolation`, `packages/db`, `api-contract`, `permissions` part-36, `records/test/attachments`, `config`, `i18n`; `frozen.mjs --reviewed`; `e2e-gate.mjs --reviewed`; K1; K2; full `pnpm verify`; any browser suite.
- `git diff --stat origin/main -- e2e` and the deleted-files check against main: both empty.

## To resume

Do not run `git merge` again. Fix the three failures, run the rest of the list, commit the merge with both parents, then points 4, 5 and 6 as separate "TINB2 merge repair:" commits, and complete this report.
