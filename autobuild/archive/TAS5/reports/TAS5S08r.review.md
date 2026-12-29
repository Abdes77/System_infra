# Review of TAS5S08r

No changes needed.

Nothing under `packages/` was changed by this review, so the full `pnpm verify` was not run again. The step's own report has `Verify: exit 0 in 2034 s` for the same code; that is the builder's reading, not mine.

## Checked, by reading the code

- **The three rules** against the brief: the limits to the second (`expires_at < now`, `coalesce(sent_at, created_at)`, `created_at`), the end of a stuck share (`failed`, `timeout`, `sent_at`, `note` null). Each change repeats the condition its rows were found with, so a share that changed in between is left alone.
- **Races with the send job:** rule 3 takes the row lock that `takeRecipient` takes. A claim made first is seen again under the lock and the share is left; a closed share answers `gone` to a later claim. The lease is compared as ISO text in UTC with collation `C`, the same form `toISOString` writes. The send job reads the state again before it ends a share, so it does not end one twice.
- **`noteOpen` with `for key share`:** it waits for a removal or the removal waits for it. The openings are deleted by a later statement than the share, so an opening committed in between is seen.
- **Slices:** at most 1,000 in all and 100 closed. `again` follows from what was found, and the changes use the same conditions, so a full slice cannot repeat without end.
- **Tenant boundary:** every statement names the tenant and runs through `ctx.db` or `ctx.commit`. The features are read once, outside the transaction.
- **Privacy:** the audit row and the event hold three counts. No address, title, note or screen is in an error text or log line of this step.
- **`endShare` after the split** into `endedRecipients`, `writeEnd` and `sentCounts`: same statements, same order, same notification.
- **Indexes:** each rule matches an index of migration `4640`.
- **Tests:** they assert rows, counts, notifications and mails that arrived, with real locks for the two races. None was weakened. Every item of "Done when" for `expire.test.ts` has its test.
- **Scope:** `send.ts` is unchanged; no migration, dependency, copied file, stub, new screen or second copy of existing code.

## The deviations of the report

All are sound and have their line in `docs/DECISIONS.md`: 100 closed shares a run; the sender told only when a mail did not go out; a queued share left to rule 3 for its addresses; `confirmedState` in `store.ts`.

## Left as it is (low)

- The note of a link nobody was mailed stays until the link goes, 90 days at the latest. The brief's rule 2 asks for addresses, so this is as written.
- A share its sender took back while it was still queued, and whose send job never ran, is closed as `failed`, `timeout`, and the sender is told that it was not sent. `endShare` tells the sender of a share taken back in the same way (TAS5S07r).
- The step added the line F-TAS5-4 to `autobuild/FINDINGS.md`, outside its own report. Earlier steps of this track did the same; the line is a finding, not a change of plan or rules.

Frozen contract files changed: none, neither by the step nor by this review.

## Commands

- `pnpm test packages/server/test/share packages/server/test/isolation/jobs.test.ts`: `Test Files 11 passed (11)`, `Tests 289 passed (289)`.
- `pnpm kpi:k1 --gate`: `K1: 0 leaks (2828 cases, 0 failed; ... tenant jobs covered 55 of 55)`.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
