STATUS: DONE (merge 4d32f5af1 and its repairs, 22 December 2026; not reviewed yet, not pushed)

# TINB2: merge of origin/main 6befe96f into claude/final-build-tinb2

State: the merge is committed (4d32f5af1); never merge main 6befe96f again. The nine commits "TINB2
merge repair: ..." after it settle (b), (d) 4 to 6 and what (e) had not run. An independent review
of the merge and of the repairs is still owed ("Still open", 1).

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

## (b) The three tests that failed after the merge: settled, by cause

No limit, count or timeout changed, nothing skipped (commit c8b1b00f8).
1. `send/window.test.ts`, "through the job: a member and the AI ...": TINB3 holds the lead after the member's message, so the AI's was withheld (`skipped`, `takeover`). The test gives the lead back before the AI's turn; the expectations are unchanged.
2. `meta/kpi.test.ts`, "every recorded source fixture ...": no job loops. `main` subscribes one more job to each stored message; 43 messages at once need more than the harness's 200 passes. The bodies are posted in parts of 20, the jobs run after each; every message is still checked staged and stored. The tenant gets `inbox.ai.reply`, or the runner reports `inbox.reply skipped`.
3. `request-path/route-limiter.test.ts`, "600 POST ...": 600 refusals of 60 ms. `refusalHooks.floorMs = 0` there, as in the other inbox tests; the floor keeps its own test (`hooks-timing.test.ts`).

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
4. Settled (b94a8a60b). TINB3 did not subscribe to `inbox.thread.human_replied`; it applied `human_agent_replied` on the test hook only, and the merged `applySignals` runs from the Meta route too. Tests through `POST /api/inbox/hooks/meta`, `meta/hooks.test.ts`, "a person's reply from Meta's own inbox holds the lead": the hold and no AI turn; the same body again, also after a release and a send in between, has no second effect (new nullable column `inbox_threads.last_human_reply_at`, migration 3615; `last_outbound_at` could not tell it); a late delivery holds the lead but leaves a newer customer message unanswered; an Instagram echo of our own part still in sending holds nothing, a person's does. All three fail on the old `signals.ts`.
5. Settled (9e7e55b72, c8b1b00f8, 050999f97).
   - **The leak was real**: reproduced first, `ai/lead-scope.test.ts`. A visitor who typed V's email (or V's phone) had V's messages, name and channels in the AI's prompt; V's prompt held the visitor's text; A's email with B's phone joined both.
   - Fix as planned, in `inbox/lead-scope.ts` (not under `ai/reply`: the holds and the ingest use it too): a conversation's scope is its identity and those joined to it by equal keys that a channel proves on both sides. History, name, channels and guard keys come from it. Two proven channels of one person still see each other (tested, and QINB.53's own test is unchanged).
   - Two more places where a visitor reached V with no member in between, both fixed there: (i) the AI's handover in the visitor's chat ("get me a person") stopped the AI for V until a member released it; the AI's own hold now counts inside the scope only, a person's hold still covers the whole lead for its time; (ii) the typed email or phone filled the empty contact field of V's lead record, where a workflow or template could write to it; now only while the visitor is alone on the lead.
   - Checked and right already: opt-out by word (the sender's identity only; in the test), after-hours answer, bot-reply count, tools and turn actions (the conversation only), send recipient, presence, media, the widget's own list (its session's conversation), unread (a member's send only), notifications (members only, ids only).
   - Window: an AI message and an approved, unedited AI draft are refused after 24 hours on all three Meta kinds and never carry HUMAN_AGENT (`window.test.ts`). A draft a member edited is the member's message, by TINB3's design.
   - A draft from a real run of the reply job never reaches the widget visitor (`widget/service.test.ts`).
6. Settled (8b50e8416). An `unverified` channel holds its messages like a `paused` one and fails them after 24 hours with `channel_unverified` (`send/job.test.ts`). The reconcile releases its route after 15 minutes, reads the status before and after, and the proof claims once more after it activates, so a channel that just became active keeps its route in either order (`reconcile.test.ts`, `email/ownership.test.ts`).
7. Settled: HUMAN_TODO 2.11 allows `PUT` from any origin, with the reason. Our items already carry the track id.

`metaChannelGuard`: the TINB2S05 brief means it for TINB3's reply turn, so it is connected (b23787842), in the ingest's last step because the `standby` mark is not kept after it: a message another app controls starts no AI turn, the customer's next one to us does (`meta/hooks.test.ts`). Its story-reply rule stays off: no such setting exists.

Noted for the chain session, not changed: a widget visitor never sees `system` messages, so neither the AI's handover notice nor the opt-out confirmation; `/api/inbox/hooks/*` is limited to 600 calls a minute per address, which Meta's senders may reach.

## (e) Commands and results

After the merge, before the repairs: `pnpm install`, `pnpm contract:record`, `pnpm api:openapi`, `findings.mjs --report --write`: ok. The local databases were dropped and rebuilt (3612 had changed), so local data in `erp_dev` is gone.

After the repairs (4 cores, nothing else running):
- `verify.mjs --only typecheck` ok (53 s), `--only lint` ok, `--only check` ok (94 s; it had failed once at `no-crm-code`, a variable name, e21ffaf2e). Test files are not type-checked by any of them.
- `frozen.mjs --reviewed`: ok, 53 files, nothing missing. `e2e-gate.mjs --reviewed`: ok, 0 exceptions. No frozen contract file was touched by the repairs.
- `pnpm verify` on 617c66833: **exit 0, 1,652 s** (tests 1,650 s), 58,077 passed, 50 skipped, 0 failed; 1,524 files. Over 1,000 s with every test passing: a note. The merge nearly doubled the tests (32,907 before it).
- K2: 13,105 of 13,105.
- K1: 2,566 cases, 98 tables, 229 procedures, 51 jobs. Two cases failed after the merge and are repaired by cause (e27bf0cb2); neither was a leak:
  - every run: "tenant procedure inbox.channels.create: the valid call as A answers 200", `422 inbox_account_unproven`. Main's Calendly fake removed the suite's fake Graph API when it closed.
  - now and then (**the name the owner asked for**): "TINB2 attack 12: GET /api/inbox/widget/messages never returns a message of another conversation or tenant", `Test timed out in 5000ms` (5,007 ms; 4.0 to 4.5 s when it passes). It ran the jobs of nine messages earlier attacks had left queued; now 1.4 s.
  - After that repair, 12 runs of the suite: 11 with 0 leaks, the first with 1 failed case whose name was not kept (the tool deletes its report). `pnpm kpi:k1` now prints it (`K1 failed case: ...`, 617c66833). The last seven gate runs and the `pnpm verify` were clean.
- Not run: any browser suite (`git diff --stat origin/main -- e2e` is empty), K3 to K7, the full forms (`INBOX_KPI=1`), the live Meta check.

## Repair commits

| Commit | What | Proven by (each fails without it) |
| --- | --- | --- |
| 9e7e55b72 | the AI's scope on a joined lead | `ai/lead-scope.test.ts` |
| c8b1b00f8 | the three tests of (b); approved draft and window | `window.test.ts` (mutation: approved draft treated as a member's) |
| 8b50e8416 | `unverified` sends nothing, keeps no route | `send/job.test.ts`, `reconcile.test.ts`, `ownership.test.ts` |
| b94a8a60b | a Meta reply holds the lead, once; migration 3615 | `meta/hooks.test.ts` |
| b23787842 | Meta's standby messages | `meta/hooks.test.ts` |
| 050999f97 | draft never reaches a visitor (test only) | `widget/service.test.ts` (mutation: drafts listed) |
| e21ffaf2e | a variable name | `no-crm-code` |
| e27bf0cb2 | the two K1 cases (tests only) | the isolation suite |
| 617c66833 | K1 names its failed case | `tools/kpi/test/k1.test.ts` |

## Still open

1. The independent Opus-high review of the merge and of the repairs. It should look at: `inbox/lead-scope.ts` and `leadPaused`; the widened id format in `tools/checks/findings.mjs`; the two adapted cases of `ai/takeover.test.ts`; migration 3615; `tools/kpi/k1.mjs`.
2. The unnamed K1 failure (1 of 12 runs).
3. Accepted, recorded in `docs/DECISIONS.md`: after a takeover "until released", a chat the lead opens later through a typed key only is not held; a member's answer in a visitor's chat still holds the whole lead for the member's time (QINB.53), so V too. A member who answers a lead without choosing a conversation writes to the one with the latest message, which may be the visitor's (design 13 L4).
4. TINB4: a merge a member confirms must widen the scope, or the AI keeps both sides apart.

## Carried over from `autobuild/PAUSED.md` (deleted with this report)

- Next: the review; then the edits of `plan.json` and the briefs of TINB2S13 and TINB2S14, committed before the gate (gates as `autobuild/CHAIN_C.md` difference 8; a verify over 1,000 s with every test passing is a note, OWNER line of 18 December 2026; `verify_timeout_s` is 1,000 and this verify took 1,652 s); `node autobuild/ab.mjs resume`, `next`; then the closing of `autobuild/CHAIN.md`. The check-in `trig_01Tc4C16toQr6oN8T4FjDCLB` is disabled and `ab.mjs` is paused.
- `Deploy:` tenant migrations 3610 to **3615** and platform 3610; `META_APP_ID`, `META_APP_SECRET`, `META_WEBHOOK_VERIFY_TOKEN` (without them Meta's webhooks are refused; the app starts), `TRUSTED_PROXY_HOPS`; the storage bucket's CORS rule (`docs/HUMAN_TODO.md` 2.11).
- For the closing message: record-store statements name no `tenant_id`, so each is planned over all 32 partitions of `records_v2`; a member's image to a widget is refused by the adapter although the channel declares images; the widget's list repeats its first 100 messages while an older one is stuck in sending; `packages/db/test/snapshot.test.ts` failed once on 18 December 2026.
- Overlap: TINT (held) must keep the full source list of 3612 in its 3752; TWEM and part 40's TIMPVH wait for this track.
