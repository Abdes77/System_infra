# Review of TAS5S26

No changes needed.

Nothing under `packages/` or anywhere else is changed by this review, so the full `pnpm verify` was not run again: the line `Verify: exit 0 in 3491 s`
in the step's report is the builder's, not mine. What I ran is listed under "Commands".

## Found and left as it is

- **Minor, by the brief.** Everything that fails before the provider is asked and leaves the lease running (a database that is not reachable, a mail that
  cannot be rendered) marks the address too. A later refusal is then `unconfirmed`, though nobody mailed it. The second line in `docs/DECISIONS.md` names
  this price for a killed run; it holds for these failures as well.

## Checked

- **Where the flag is set.** `takeRecipient` reads the message log in the transaction that holds the row lock, only on a take-up whose recipient still has a
  `leaseId`. A release after a 5xx sets it, one after a 429 does not. Time outs, cut connections, a 409 and a row that could not be written all keep their
  lease, so the next take-up marks them.
- **It is never lost.** Every writer of a recipient (`settled`, the take, the release, `revokeShare`) carries the other members on. An attempt with a row in
  the log is not marked, but one marked before stays so.
- **Every end goes through `outcomeOf`:** `sendTaken`, `giveUpRecipient`, and `endedRecipients`, which `endShare` and the daily job share. A `sent` row
  still wins, `delayed`, `bounced` and `complained` included.
- **Where the flag can be seen.** `publicState` builds its answer member by member; audit rows and events name ids, counts and the state only.
- **Tests that prove something.** Each of these changes to the source, made for the try only and put back, turned tests of `crash.test.ts` red: `outcomeOf`
  that changes nothing (11 red: every case of the first five kinds, and four beyond the brief); `giveUpRecipient` without it (1); `endedRecipients` without
  it (2); a 429 that marks (2); the `leaseId` not looked at (2). The builder's mutation, the flag never set, I did not repeat.
- **Scope.** The source changes are in `send.ts` and `store.ts`, inside "Owns" but for the member `unanswered` of `TakenRecipient`, which the brief needs and
  the report names. In `crash.test.ts` only the import of `./support.ts` changed, the rest is added; the other suites are untouched. No protected or frozen
  file is changed, no file was copied, and both lines for `docs/DECISIONS.md` are there.

## Commands

- `pnpm test packages/server/test/share/crash.test.ts`: 48 tests passed, 14 of them in `describe('a mail nobody answered for')`.
- `ERP_SLOW_TESTS=1 pnpm test packages/server/test/share/kill.slow.test.ts`: exit 0, `TAS5 KAS15: shares=200 addresses=500 kills=5 twice=0 lost=0`.
- `pnpm test packages/server/test/share packages/server/test/isolation/jobs.test.ts`: 16 files, 471 tests passed.
- `node tools/verify.mjs --only typecheck` (0.6 s, so most likely answered from its cache), `--only lint`, `--only check`: each exit 0.
