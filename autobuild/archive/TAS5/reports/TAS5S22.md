STATUS: DONE

The send job asks one question at the start and again before each claim: still a member, the share still stands, both features still there after
the bill, and for a copy the export and the rights of the request. A run that gets to nobody in time fails instead of coming again. `endShare` gets the
tenant's features from its caller. The line about records that may not be exported looks at what this copy can show. No migration, no new
dependency, no screen, no frozen file changed.

Verify: exit 0 in 2934 s

`Test Files 2639 passed | 34 skipped (2673)`, `Tests 114547 passed | 63 skipped (114610)`: 24 tests more than after TAS5S21, all of this step; it adds
no skipped test. Nothing under `packages`, `docs` or `tools` changed after that run started.

Mutation: red

## Done when

- **`pnpm test packages/server/test/share/send.test.ts`**: `Tests 57 passed (57)`, with `describe('asked again before each mail')`, 19 tests.
  - `assistant.screens` off, for a link and for a copy; `assistant.share` taken by a trial's offer and by `readonlyFeatures` (link and copy in each,
    the raw row asserted to have it still): `feature_off`, 0 mails, nothing cut and no PDF.
  - `records.csv` and `reports.export` taken in the same two ways: the copy ends `no_export`, a link still goes out.
  - Sender removed while the stand-in renderer works: `member_missing`, nobody told. Role changed at that moment: `rights_changed`. 0 mails in both.
  - Attribute changed between the first and second of three: one mail, two `cancelled`, told `sent: 1, notSent: 2`, one PDF. Sender of a link removed
    between two addresses: one mail, the other `cancelled`.
  - Nothing changed: three mails, one PDF, four questions. All addresses `sent`, then role changed and `assistant.screens` off: `done`, code null, nobody told.
  - Slow every time, through the queue: five times `failed`, no run answered `again`, 0 mails, five PDFs, `too_slow`, the sender told.
    Slow only before the second of two: `again(1)`, then the second gets its mail, once.
  - An error of the question: thrown on with nothing written; on the last attempt `check_failed`, the sender told, 0 mails.
  - Beyond the brief: a read-only workspace without `readonlyFeatures` still sends; `TenantBusyError` on the last attempt ends nothing; and the two
    choices named under Deviations.
  - Slowness is a clock moved forward (`Date.now`), not real waiting.
- **`describe('the send job')`, one case more**: `tenant_runtime` is called 0 times while the commit of `endShare` runs, and the same counter sees the
  calls before it. With the features not handed on to `writeEnd` this case is red (tried and put back).
- **`crash.test.ts`**: `leaseUntil` less `claimedAt` is above `RUN_LIMIT_MS` with the job's own lease, for a link and a copy. With `LEASE_MS` at
  10,000 both are red (2 failed, 32 passed); put back.
- **`copy.test.ts`**: the two cases of the brief and two more (a formula over a narrower type; a link rule through one). With only the screen's own
  types looked at, the reference case and the link rule case are red.
- **The question itself**: with the answer of the start used again in place of the question before each claim, 8 of the 19 are red; put back.
- **`ERP_SLOW_TESTS=1 pnpm test packages/server/test/share/kill.slow.test.ts`**: exit 0, `TAS5 KAS15: shares=200 addresses=500 kills=5 twice=0 lost=0`.
- **`pnpm test packages/server/test/share packages/server/test/isolation/jobs.test.ts`**: the one joint run with the new tests had 11 failures, all
  in `send.test.ts`: its sender had reached the daily limit of shares. The set-up of the new `describe` now deletes the shares of the cases before
  it, and that file passes alone (57). The other 15 files passed in the joint run, and all 16 passed in the full verify. The joint command itself was not run again.
- **`node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`**: each exit 0.

Tests of today that changed: `assistant.screens` in the set-up of `send-support.ts` and of `expire.test.ts`, and the lease assertion the brief names in
`crash.test.ts`. `copy.test.ts` has more roles and one more field in its set-up. No limit, count or check is loosened.

For the reviewer: between the answer of the question and the provider's a change can still slip through (the claim and one call). It is
written at the top of `send.ts` and in `docs/DECISIONS.md`, and not closed, as the brief says.

Rule 14: no search; everything here is specific to this product or small glue.

Reuse: `tenantAllowance`, `recipientAccess`, `mayExport`, `permissionsVersion`, `screenTypeIds`, `exportAccess`, and the helpers of the share suites. New
test helpers in `send-support.ts`: `rendererThat`, `onTrialWithout`, `readOnlyWith`.

Deviations:
- `packages/server/test/share/expire.test.ts` is not under "Owns". Three of its cases run the send job on a workspace of their own, so its set-up
  needed `assistant.screens` too. One line.
- The time is also looked at after the question at the start. If that question took the 13 s of `COPY_MS`, the copy would end for good as
  `too_large`; the run now fails as `too_slow`.
- If the question fails on the last attempt and every mail is out, the share ends `done`, not `check_failed`.
- The export line also stands for a link rule through a narrower type and for a formula hidden from the export alone. The brief names only the
  screen's types and its references, but says the line may never be missing where something was left out.
- The question also asks whether the share was taken back or has expired, so that this keeps its place between membership and rights.
All but the first and the last are in `docs/DECISIONS.md` with the five lines the brief gives.

Skipped: none.
