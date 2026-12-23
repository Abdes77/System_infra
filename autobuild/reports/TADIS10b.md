STATUS: DONE

# TADIS10b: Receipts and the cursor

Verify: exit 0 (joined run of 05a, 06a, 07a, 10a, 05b, 10b, 11a, 12a)

## Done when

- `receipts.test.ts` and `reads.test.ts`: `pnpm test packages/server/test/advertising/leads/receipts.test.ts packages/server/test/advertising/leads/reads.test.ts` gives "Test Files 2 passed, Tests 91 passed" (11 and 80).
  - Receipts: 50 and 51 fields, 200 and 201, 2,000 and 2,001 characters (one and two units each), 10,000 fields, a value of 1 MB, every control character, the worst case below 1 MiB, a box that opens only for this tenant and this receipt.
  - Reads: the same page twice (also a read's only page, where the cursor is null before and after); two workers; a stop before the commit (the database refuses the audit row, all is rolled back) and one after it; a stop between the last page and the end; LinkedIn's id twice; a cursor moved by another run; a stop after something was held back; `rereadFromHold` after 0, 1, 2 and 3 pages of three (the last is just before the end); no sealing key; `rereadFromHold` open in another transaction while a first read is taken and while a page is stored (no deadlock).
  - 40 seeded histories of three workers with kills, expired leases, repeated pages, held back leads and a form made readable: every lead has one receipt and one job.
  - Tried by taking lines out, each restored afterwards: the lease comparison, the check of `lastCompleteAt`, the clearing by `rereadFromHold`, and `held_back_at` at the end each make a named test and several histories fail; the cursor comparison makes its own test fail.
- No value of a lead in audit, outbox and job payloads: the test of `leaks-1` searches the audit rows, both outbox tables (job payloads stand there), the change feed, the rows of receipts and reads, everything written to the console, stdout and stderr, and the errors with the members the driver adds.
- `node autobuild/steps/tadi-checks.mjs free`, `attacks TADIS10b`, `scope TADIS10b`: each "ok".
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each exit 0. After them only a comment in `reads.ts` and one DECISIONS line were reworded; lint and all tests of `leads/` were run again and pass.
- Full verify: not run here (worktree under `/home/user/wt/`); see the Verify line.

Rule 14: nothing generic to search for. Used from the repository: `sealSecrets`/`openSecrets`, `canonicalJson`, `commitChange`, `jobEvent`, `newId`, `submissionKey` and `leadRule`.

Provides:
From `packages/server/src/advertising/leads/receipts.ts`
- `sealLead(tenantId: string, receiptId: string, fields: readonly LeadField[]): SecretBox`
- `openLead(tenantId: string, receiptId: string, box: SecretBox): OpenedLead` with `OpenedLead { fields: LeadField[]; cut: boolean }`
- `readReceipt(tx, id: string): Promise<LeadReceipt | null>`, `lockReceipt(tx: TenantWriteTx, id: string): Promise<LeadReceipt | null>`
- types `LeadReceipt`, `LeadReceiptState`, `LeadExternalIds`, `LeadField`; `MAX_FIELDS`, `MAX_NAME`, `MAX_VALUE`

From `packages/server/src/advertising/leads/reads.ts`
- `findRead(tx, key: LeadReadKey): Promise<LeadReadRow | null>`
- `takeRead(db, actor, input: TakeReadInput): Promise<LeadRead | null>`
- `renewLease(db, actor, read: LeadRead, now: string): Promise<Kept | Stale>` with `Kept { stale: false; read: LeadRead }`, `Stale { stale: true }`
- `storePage(db, actor, input: StorePageInput): Promise<StoredPage | Stale>` with `StoredPage = Kept & { stored: StoredLead[] }` (only the receipts that are new: `receiptId`, `leadId`, `at`, `state`)
- `endRead(tx, read): Promise<{ stale: boolean }>`
- `saveNarrow(tx, read, { narrow, skipped? }): Promise<Kept | Stale>`
- `restartRead(tx, read, now: string): Promise<Kept | Stale>`
- `dropAnswer(tx, read, { waitUntil, code? }): Promise<{ stale: boolean }>`
- `noteFailure(tx, read, { code, counted, waitUntil }): Promise<Stale | { stale: false; failures: number }>`
- `rereadFromHold(tx, key: LeadReadKey): Promise<void>`
- types `LeadReadKey`, `LeadReadRow`, `LeadRead`, `SkippedRange`, `ReceivedLead`, `StorePageInput`, `TakeReadInput`

For the callers (TADIS08, 09b, 10c, 11b):
- Every step that moves the row answers the `read` to go on with; the one before it is stale from then on.
- `takeRead` answers null also when `lastCompleteAt` is not the row's any more: read the row again with `findRead` and work `from` out again. It does not look at `wait_until`; when to read is the caller's.
- `rereadFromHold` is called after the form's row was written, in the same transaction (the order `storePage` locks in).
- `notTaken` is `{ formId, count }[]` with the platform's id of the form; a form without a row is passed over.
- A cursor belongs to one range. A read that is cut at skipped places must keep in `narrow` which range it is in: the row has no other place for it.
- Measured on this machine: a page of 1,000 small leads takes about 0.7 s, one of 3,000 about 1.6 s. The limit of a transaction is 30 s in a worker and 5 s in an API process.

Deviations:
- `takeRead` has one more required member, `lastCompleteAt`. Without it a form made readable between the working out of `from` and the taking is never read from its hold; the histories show the loss when the check is out.
- `endRead` with `to_at` set: `last_complete_at` is not later than `to_at` and not earlier than it was. With `to_at` null it is as in the brief. It throws a `TypeError` for a read whose cursor is not null.
- `storePage` renews the lease, and the comparison also covers `asked_at` and `from_at`; a new read clears `narrow`; `asked_at` is null after the end.
- `saveNarrow` drops the cursor and can also store `skipped`; `restartRead` moves `asked_at` to `now`.
- Line feeds and tabs are kept in answers; Q41.1623 says "control characters removed".
- Known and left: after a kill between the last page and the end, and after a restart, `not_taken` can count the same leads again. No lead is stored twice.
- Each choice has a line in `docs/DECISIONS.md`. No file outside "Owns" was changed.

Skipped: none.
