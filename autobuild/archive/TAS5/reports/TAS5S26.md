STATUS: DONE

A recipient whose attempt had no answer (time out, cut connection, killed run, 5xx) is marked `unanswered: true` in the JSON of the recipients and then ends as
`sent` or `unconfirmed`, whatever a later attempt is told. `outcomeOf` in `store.ts` makes that choice for `sendTaken`, `giveUpRecipient` and
`endedRecipients`. No migration, no new dependency, no screen, no frozen file changed.

Verify: exit 0 in 3491 s

`Test Files 2639 passed | 34 skipped (2673)`, `Tests 114572 passed | 63 skipped (114635)`. Nothing under `packages`, `docs` or `tools` changed after that
run started. `tools/db/prune-test-tenants.test.ts` did not fail.

Mutation: red

The flag never set, by hand: 12 failed, 36 passed. Red are all 7 cases of the first five kinds and the 5 under "Beyond the brief"; only the two
"as today" cases stay green. Two more, each put back: the row of the log not looked at in `takeRecipient` makes "stays held" red; `releaseRecipient` without the flag makes the 5xx case red.

## Done when

- **`pnpm test packages/server/test/share/crash.test.ts`**: `Tests 48 passed (48)`, of them 14 in `describe('a mail nobody answered for')`. Each asserts the mails
  the provider holds and the state in the row.
  - Taken by the provider and the connection dropped, lease ended, then 429 on the last attempt: one mail, `unconfirmed`. The flag is not in `publicState`,
    the audit rows or the events.
  - The same, then `suppressed`, then `paused`: one mail, `unconfirmed` both times; the log has the row of that refusal and the provider was asked once.
  - The same, then a 422: one mail, `unconfirmed`.
  - A 500 (the provider took the mail), then 429 on the last attempt: one mail, `unconfirmed`.
  - The same as the first, then a 422 whose run is killed before it records, then given up; and in a second share ended by the daily job: one mail, `unconfirmed`.
  - First attempt itself `held`, killed before it records: `held`, 0 mails, no flag. 429 at all five attempts of the queue: `failed`, 0 mails, no flag.
  - Beyond the brief: `held` and `limited` as the later refusal; the share taken back in place of given up; a 429 that gives the lease back and then a 422 (the flag
    stays); a flagged address whose repeat went through, killed before it records and then given up: `sent`.
- **Cases of today unedited**: the diff of `crash.test.ts` has only added lines, apart from the import line of `./support.ts`; `send.test.ts`, `store.test.ts` and
  `expire.test.ts` are untouched and pass in the joint run below.
- **`ERP_SLOW_TESTS=1 pnpm test packages/server/test/share/kill.slow.test.ts`**: exit 0, `TAS5 KAS15: shares=200 addresses=500 kills=5 twice=0 lost=0`.
- **`pnpm test packages/server/test/share packages/server/test/isolation/jobs.test.ts`**: exit 0, `Test Files 16 passed (16)`, `Tests 471 passed (471)`.
- **`node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`**: each exit 0. **`pnpm verify`**: exit 0, above.

Rule 14: no search; everything here is specific to this product or small glue.

Reuse: `confirmedState` also answers whether the log has a row (it says `unconfirmed` only without one); the seams and `Provider` of `crash.test.ts` and
`send-support.ts`; `suppress` of the email suites; `sharesExpireRun`.

Deviations:
- The head of `send.ts` has no table of kills but a list; the row is a point of that list.
- `TakenRecipient` has a new member `unanswered`: that is how `takeRecipient` hands the flag on, as the brief asks, though the type is not under "Owns".
- The new `describe` deletes the shares of the cases before it, as `send.test.ts` does: together they would come to the limit of 50 shares a person and day.

Two lines in `docs/DECISIONS.md`, both given by the brief.

Skipped: none.
