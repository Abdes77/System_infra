STATUS: DONE

# TINB3S08 · Procedures: AI settings, channel `aiMode`, takeOver, release, approveDraft, discardDraft

## Done when

- `pnpm verify` exits 0
  - Ran `pnpm verify` (in the background): `verify: pnpm test ok in 635.8 s`, `Test Files 903 passed | 17 skipped (920)`, `verify: ok in 635.9 s`, exit 0. (A first run failed on lint only: export order in `packages/records/src/index.ts`, fixed with `biome check --write`.)
- `pnpm test packages/server/test/procedures/inbox-ai.test.ts` passes, under the CRM roles
  - `Test Files 1 passed (1)`, `Tests 19 passed (19)`. Cases: settings round trip (version moves by 1, get equals set, defaults filled, audit `{ sections: ['conversation','persona'], version }` with no value); stale version `409`, nothing stored; 16,385 bytes refused (`settings` / `too_large`); out of bounds named by path (`settings.conversation.replyWaitSeconds` / `too_big`); grant `customize` needed (sales, viewer `403`); `aiMode` set and answered in the channel summary, `feature_off` (path `aiMode`) without `inbox.ai.reply` and nothing changed; takeOver for 24 h held on both threads of the lead (reason `member`, `by` the caller), `'released'` gives `infinity` lead-wide and `pausedUntil: null`; takeOver/release `NOT_FOUND` for `limited`, the email desk on a test conversation, another tenant's conversation and an unknown id, `FORBIDDEN` for viewer and for sales on a conversation it does not own, nothing held; release by the desk (reads only email conversations) clears only the email thread, `aiState: 'paused'`, no reply turn; release by sales owning one conversation clears only that one; release by admin clears the lead, `aiState: 'on'`, a turn queued only for the thread with an unanswered customer message; approve unedited (author `ai`, `author_user` the caller, `queued`, `payload` null, `queued_at`, one `job.inbox.send`, `handled_through_seq = message_seq`, not paused, sent through `MemoryTestTransport` with the draft text); approve edited (body and preview replaced, author `member`, `author_user` the caller, audit `edited: true`, the edited text sent); draft mode: reply job drafts, approve, next customer message, reply job drafts again (`['queued','draft']`); discard (row `skipped`, payload null, record removed, nothing queued); `inbox_not_draft` for an inbound message and an already approved draft; draft `NOT_FOUND` (limited, desk, another tenant's draft, unknown id) and `FORBIDDEN` (viewer, sales not owner), the draft unchanged; sales approves the draft of a conversation it owns.
- `pnpm test packages/server/test/procedures/inbox.test.ts packages/server/test/procedures/inbox-admin.test.ts packages/api-contract/test/contract.test.ts` passes
  - Ran together with `packages/server/test/inbox/ai`, `inbox/outbound.test.ts`, `inbox/send`: `Test Files 19 passed (19)`, `Tests 393 passed (393)`.
- `pnpm test packages/server/test/isolation/procedures.test.ts packages/server/test/billing-stage/matrix.test.ts` passes
  - Ran with `packages/server/test/inbox/channels` and `packages/records/test`; after the fix of the valid status (422, see Deviations) `procedures.test.ts`: `Tests 525 passed (525)`; the rest `65 passed` in the same run; the full `pnpm verify` run includes both.
- `pnpm kpi:k1 --gate` passes with every tenant procedure covered (run in the background)
  - `K1: 0 leaks (1524 cases, 0 failed; tenant tables covered 66 of 66; tenant procedures covered 137 of 137; tenant jobs covered 33 of 33)`, exit 0.
- the report holds the two `UI_DEFERRED:` lines
  - UI_DEFERRED: TINB3 | TINB3S08 | AI settings: on or off, persona, hours, prices, topics to avoid, handoff rules; mode per channel | `inbox.ai.settings.get`, `inbox.ai.settings.set`, `inbox.channels.update` (`aiMode`)
  - UI_DEFERRED: TINB3 | TINB3S08 | In the conversation view: AI state, "Take over", "Give back", drafts with approve, edit and discard | `inbox.conversations.takeOver`, `inbox.conversations.release`, `inbox.messages.approveDraft`, `inbox.messages.discardDraft`

## What was built

- Contract `packages/api-contract/src/contract/inbox.ts`: `inbox.ai.settings.get` (read) and `.set` (change), feature `inbox.ai.reply`, grant `customize`; `inbox.conversations.takeOver`, `.release`, `inbox.messages.approveDraft`, `.discardDraft` (change), feature `inbox.ai.reply`, no grant; `inbox.channels.update` gains optional `aiMode`, the channel summary gains `aiMode`.
- Handlers `packages/server/src/procedures/inbox.ts`; logic of the member procedures in `packages/server/src/inbox/ai/drafts.ts` (new). Rights: `readableConversation` with `ctx.store` (`NOT_FOUND`), then `mayWrite(..., 'update')` with the caller's schema and policy (`FORBIDDEN`); the draft procedures also read the message record through `ctx.store` and need an outbound `draft` row of that conversation (`inbox_not_draft`, new catalog key in `packages/server/src/inbox/locales/en.json`). System-store writes (`inboxRecords`) happen only after those checks; a conflict on the system store answers `CONFLICT { reason: 'draft' }`, never the system row.
- Channel store: `ai_mode` read, answered and written by `updateChannel` (audit `changed` names `aiMode`).
- Isolation inputs for the six new procedures; `inbox.ai.settings.get` in the matrix read list; three rows in `docs/ARCHITECTURE.md` section 10.

## Deviations

- `packages/records/src/store/rights.ts` (new) and one export line in `packages/records/src/index.ts`, outside "Owns": `mayWrite(deps, typeId, id, 'update' | 'delete')` answers whether the store would let its caller write a stored record, using the store's own `readAccessOrNull`, `writeAccessOrNull` and compiled rule on the stored row. The brief asks for the update right "decided as `inbox.conversations.setStatus` decides it" without writing the conversation; nothing in main decided it without a write (an empty `store.update` bumps the version and writes history), and evaluating the policy a second way in the server would be a duplicate. The `RecordStore` interface and the frozen contracts are unchanged. This is a permissions change: the independent review should cover it.
- Small exports in files of earlier steps, to reuse rather than copy: `LEAD_THREADS_SQL` of `handoff/locks.ts`, `mirrorHold` and a new `outboundPreview` (the preview rule `messageValues` already used) of `outbound.ts`.
- Takeover and release live in `inbox/ai/drafts.ts` as well (the one new server file the brief owns).
- The AI settings' `version` is the shared `tenant.inbox_settings.version` (no migration in this step); `inbox.settings.bind` moves it too. Issue paths of `set` are under `settings`.
- `approveDraft` also keeps the channel's daily send limit (`inbox_send_limit`), as a member's send does.
- Isolation: the world has no AI draft and `world.ts` is not this step's, so the valid call of `approveDraft` and `discardDraft` answers 422 `inbox_not_draft` (`valid: [422]`) after the rights on A's conversation passed; the swap to B's message id answers `NOT_FOUND`. `inbox.ai.settings.set` reads A's version in `prepare` so its valid call stores.
- Each choice has its line in `docs/DECISIONS.md`.

## Reuse (rules 14 and 15)

- Rule 14 does not apply (platform code); no search made. Rule 15: nothing ported; reused `pauseLead`, `releaseLead`, `leadPaused`, `mirrorAiStates`, `mirrorHold`, `queueOutbound`'s draft rows, `readable`/`readableConversation`, `updateChannel`, `readAiSettings`/`parseAiSettings`, TINB's `mapped`/`guarded`/`asMember`, the send job's event. No `THIRD_PARTY.md` row (nothing copied).

## Skipped

- None. No live check needs an account; no `docs/HUMAN_TODO.md` entry.
