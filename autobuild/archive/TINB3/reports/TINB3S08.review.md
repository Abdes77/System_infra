# TINB3S08 review (independent, permissions)

I formed my findings before reading the builder's report.

## Problems found

1. **Missing test for a new permission function (moderate, fixed).** The step added `mayWrite` to
   `@erp/records` (`packages/records/src/store/rights.ts`). It sits outside "Owns", and the
   decisions on takeOver, release, approveDraft and discardDraft all depend on it, but the
   records package had no test of its own for it. The inbox tests only cover it through three CRM
   roles. I added `packages/records/test/may-write.test.ts` (json and table storage). It checks
   that `mayWrite` gives the same answer as the store's own `update` for these rules: everything
   allowed, no read, read only own, no update, update only own, an update condition on a hidden
   field, no rule for the type, and `policy.all`. It also checks that `mayWrite` writes nothing,
   that `delete` follows the delete rule and not the update rule, that it answers false for a
   removed record, an unknown id, an id that is not a uuid and an unknown type, and that it does
   not see another tenant's record. All 8 cases pass. The code itself needed no change: it
   applies the same `readAccessOrNull`, `writeAccessOrNull` and compiled rule that
   `store.update`'s `authorize` uses, on the stored row.

## Checked, no change needed

- **Rights before writes:** every member procedure runs `readableConversation(ctx.store)`
  (`NOT_FOUND`), then `mayWrite(update)` with the caller's own schema and policy (`FORBIDDEN`),
  before anything is written. `ctx.policy` and `ctx.schema` are the ones `ctx.store` was built
  with (`packages/server/src/context.ts`). The draft procedures also read the message through
  `ctx.store` and need an outbound `draft` row whose `conversation_id` matches the conversation
  named in the record. A member therefore cannot point a message record at a conversation they
  may update. The system store (`inboxRecords`) writes only after these checks. The edited-text
  update targets the same message id only, so it cannot change any other record.
- **What callers see:** the answers hold only ids, `aiState` (lead-wide, as the brief asks) and
  the named conversation's own `pausedUntil`. A system-store conflict is mapped to
  `CONFLICT { reason }` without the row. Another tenant's ids reach nothing: the store, the `db`
  and the SQL are all scoped to the caller's tenant, and the tests cover B's conversation and
  B's draft.
- **Feature keys and `effect`:** `inbox.ai.reply` on all six new procedures; `settings.get` is
  read, the others are change. `channels.update` with `aiMode` returns `feature_off` when the
  tenant lacks the feature. The existing procedures only gained an optional input and an output
  field.
- **Settings:** the version check runs under `for update`, so a stale version gives `CONFLICT`.
  The size bound matches the `jsonb` text check of migration 3620 (`jsonbTextBytes`). The audit
  row and the event hold only the changed section names and the version.
- **Release:** clears only the threads the caller can read and update, plus the named one. Turns
  are queued only when the lead is no longer paused.
- **Approve:** moves the row from `draft` to `queued`, sets `payload` to null and `queued_at`,
  adds the `inbox.send` event, and sets `handled_through_seq` to `message_seq`. It does not
  pause the AI.
- **Discard:** sets the row to `skipped` and removes the record.
- **Isolation, docs and reuse:** the isolation entries, the matrix read-list entry and the three
  `docs/ARCHITECTURE.md` rows are present. Existing helpers are reused (`pauseLead`,
  `releaseLead`, `leadPaused`, `mirrorHold`, `queueOutbound`'s draft rows, `updateChannel`),
  with no second copy. No frozen contract file changed, nothing was copied from elsewhere, and
  no `THIRD_PARTY.md` row is needed.
- **Minor, left as is:**
  - After a release, the bound `ai_state` is mirrored as `on` even when the channel's `aiMode`
    is `off`. It is display only, and existing code behaves the same way.
  - A discarded draft (`skipped`) counts toward the channel's daily send limit. This matches
    how the existing `queueOutbound` counts.
  - When a release leaves the lead paused, its reply events are dropped. A thread released this
    way gets no turn when the remaining hold later ends; its unanswered message waits for the
    next customer message. This follows the brief's wording.

## Commands run

- `pnpm test packages/records/test/may-write.test.ts`: 8 passed.
- `pnpm test` on `inbox-ai.test.ts`, `inbox.test.ts`, `inbox-admin.test.ts`,
  `contract.test.ts`, `isolation/procedures.test.ts` and `billing-stage/matrix.test.ts`: 6
  files, 611 tests passed.
- `pnpm verify`: exit 0 (32,815 passed).
- `pnpm kpi:k1 --gate`: exit 0. 0 leaks; 137 of 137 tenant procedures covered.

## Other change

- Appended the TINB3S08 row to `autobuild/FABLE_OWED.md`, as the brief asks.
