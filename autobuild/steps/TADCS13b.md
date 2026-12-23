# TADCS13b · Corrections

- Mark: **after TADI** (with TADS, TADK, TADH) in `main`, merged here. **Written before that merge**: first run `node
  autobuild/steps/tadc-checks.mjs names`: it prints what TADCS01 found to differ; the merged code wins over this brief. A
  behaviour that is missing: `STATUS: BLOCKED` with the exact text, never a stand-in.
- Requirements: Q41.1718. Print them: `node autobuild/steps/tadc-checks.mjs req Q41.1718`

## Outcome

When the amount of a won sale changes, or it is not won after all, Google is told the new value under the same key, at most
three times; the other platforms are told nothing, and our own count is right everywhere.

## Read

- the rules and types this step needs: `node autobuild/steps/tadc-checks.mjs part 1 3 4.6 4.8 4.29` (of
  `autobuild/steps/TADC-common.md`; "section" and "default" below mean its sections and the points of its section 4)
- with `req`: Q41.1718, Q41.1712
- `packages/server/src/advertising/results/{scan,claim,look,record,send,rules,value,erase}.ts`

## Owns

- `packages/server/src/advertising/results/correct.ts`
- `packages/server/src/advertising/results/scan.ts`
- `packages/server/src/advertising/results/claim.ts`
- `packages/server/src/advertising/results/send.ts`
- `packages/server/src/advertising/results/record.ts`
- `packages/server/test/advertising/results/correct.test.ts`
- `docs/DECISIONS.md` (lines at its end only)

## Do not change

- `packages/server/test/advertising/results/attacks/`: frozen, written before the code; the specification of every later step
- `packages/server/test/advertising/results/oracle.ts`, `oracle/`, `planted.json`: frozen, the second opinion
- what "Never edited" in section 3 lists, unless "Owns" names it; in `autobuild/` only your report, `FINDINGS.md` and what
  "Owns" names

## Interfaces and what is settled

- `onChanged(row, sale)` of the scan, filled here. **Before it was sent** (`first_sent_at` null): not won: `skipped`, `not_won`;
  **won again: `ready` with `won_at`, `ready_at` and, without a `qualified` row, the origin anew from the history (default 29);
  a made-up `qualified` row not sent yet moves with it**; `not_qualified` and good again: `ready`, the instant stays, because it
  is the first by definition; never for a row that is `denied`, erased, or in question.
- **After it was sent, at Google only**, within 30 days of `sent_at`: another amount, or not won (value 0; the number of
  conversions stays, nothing can take one back). The same key, time and target, the new value. At most 3, at least 24 hours
  apart; a change meanwhile waits and only the last value goes.
- **The row stays `sent`**; `correction` holds state, value, times, number; `correction_at` says when it is due (the send job
  looks for it by its own index), `correction_attempt` and `correction_sending_at` count and heal it as `attempt` and
  `sending_at` do the row, and the claim writes `claim_id`. It passes consent, age, account, hold, target, switches and the
  second look like a first send, but not "still won". Not allowed, or failed for good: only `correction` says so. One in doubt
  is sent again: same key, same value.
- A batch holds first sends or corrections, never both of one key; a correction never changes `first_sent_at`, `sent_at` or
  `maybe_taken` of the row.
- At the other four: nothing is sent, `reason` `changed_after_sent` (`untied` stays). A `qualified` row is never corrected.
  `counts` follows the record at every platform, also for rows that never left.

- **From the review of TADCS09a.** The new amount of a correction goes through `amountOf`.

## Done when

- `correct.test.ts`: another amount, not won, won again; four changes in a week; 31 days; consent taken back, the person erased,
  the account moved between send and correction; an answer lost, a kill between claim and record: the simulator holds the last
  value once
- before the first send: won, lost, won again with another advertisement between; good, lost, good again; the made-up
  `qualified` row
- at the other four no request; `counts` in each case
- these pass: `node autobuild/steps/tadc-checks.mjs needs tadi`, `node autobuild/steps/tadc-checks.mjs tests
  packages/server/test/advertising/results/correct.test.ts`, `node autobuild/steps/tadc-checks.mjs attacks TADCS13b`, `node
  autobuild/steps/tadc-checks.mjs scope TADCS13b`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0; the report has `Rule 14:`, `Provides:`,
  `Deviations:`, and no line `Verify:`: **the full `pnpm verify` is made after you by the track session (section 1), never by
  you**

## Out of scope

- Microsoft's adjustments (TADB2, if wanted).

## Review

By an agent that did not see the work, on Opus at high effort. Can a correction send what a first send would not be allowed to
send, or make Google count a second conversion? What happens when the row is erased while its correction is out? Do not run the
full `pnpm verify` (section 1).
