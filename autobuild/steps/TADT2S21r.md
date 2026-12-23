# TADT2S21r · Repairs after review 2

- Mark: after TADM, TADR. They must be in `origin/main`, and `main` merged into this branch, before this step starts (`needs`). Read "TADT2: names
  that differ from the specs" in `docs/DECISIONS.md` first: names below are "as merged".
- Requirements: Q41.1508, Q41.1576, Q41.1581, Q41.1514. Print them in full: `node autobuild/steps/tadt2-checks.mjs req Q41.1508 Q41.1576 Q41.1581
  Q41.1514`.

## Outcome

Every finding of the money review is mended at its cause and kept from coming back by its case, or it is written down why it is none. The capacity of
TikTok is the measured one.

## Read

- `node autobuild/steps/tadt2-checks.mjs part 1 2 4 5 7` (the contract file: short names, gate, rules, what the plan settled)
- `packages/server/src/advertising/capacity/defaults.ts` and its test; `autobuild/reports/TADT2S21.md`, `Findings:`; the cases with `step`
  `TADT2S21r`; the files the findings name

## Owns

- `packages/server/src/advertising/platforms/tiktok/`, `packages/server/test/advertising/platforms/tiktok/`,
  `packages/ads-wire-tiktok/src/{objects,call-to-action}.ts`, `packages/ads-wire-tiktok/test/`
- `packages/server/src/advertising/limits/guard-input.ts`, `packages/server/src/advertising/core/objects.ts`,
  `packages/server/src/advertising/changes/outside.ts`, `packages/server/src/advertising/watch/job.ts`, `packages/server/src/advertising/sync/`,
  `packages/server/test/advertising/limits/guard-input.test.ts`
- `packages/server/src/advertising/capacity/defaults.ts` (TikTok's row), `packages/server/test/advertising/capacity/`
- `tools/ads/live-tiktok.mjs`, `tools/ads/live-tiktok.ts`, `tools/ads/live-tiktok-transfer.ts`, `tools/test/`

## Do not change

- `packages/server/test/advertising/platforms/tiktok/review-money.test.ts`: protected in this step. When it is wrong: `STATUS: BLOCKED` with what is
  wrong
- `autobuild/` but for your report and `FINDINGS.md`; `docs/design/`, `docs/plan/`; what "Owns" does not name, unless it had to change and the report
  says so (`Also changed:`).

## Interfaces and what is settled

- **In this order:** the repairs; then KAD30 on the repaired code; then TikTok's row in `capacity/defaults.ts`; then the other proofs, on the code
  that is delivered. The row is the measured number in place of the estimate 3,370, rounded down, and never above 5,000.
- As TADT2S20r: mended with a test that fails without the repair, or refused with the reason in `docs/DECISIONS.md`. No finding: one line there.
- A finding in TADS's, TADM's or TADK's own rules is not mended here: it goes to the chain session in the report's line `For the chain session:`, with
  the case.

## Done when

- the report lists each finding with what was done and its test; `cases --step TADT2S21r` passes; KAD30 is recorded and the row in
  `capacity/defaults.ts` equals it; KAD2, KAD3, KAD22 and KAD28 pass on the final code
- these pass: `node autobuild/steps/tadt2-checks.mjs needs tads tadh tadk tadm tadr`, `node autobuild/steps/tadt2-checks.mjs contract`, `node
  autobuild/steps/tadt2-checks.mjs types`, `node autobuild/steps/tadt2-checks.mjs tests packages/server/test/advertising/platforms/tiktok
  packages/server/test/advertising/limits packages/server/test/advertising/capacity`, `node autobuild/steps/tadt2-checks.mjs cases --step TADT2S21r`,
  `node autobuild/steps/tadt2-checks.mjs proof KAD30`, `node autobuild/steps/tadt2-checks.mjs proof KAD2`, `node autobuild/steps/tadt2-checks.mjs
  proof KAD3`, `node autobuild/steps/tadt2-checks.mjs proof KAD22`, `node autobuild/steps/tadt2-checks.mjs proof KAD28`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tadt2-checks.mjs scope TADT2S21r` exit 0; last,
  **builder only**, `node autobuild/steps/tadt2-checks.mjs save TADT2S21r` ends with exit 0, and the report has its line `Verify: exit 0 in <s> s` and
  the lines `Rule 14:`, `Mended:`, `Capacity:`, `For the chain session:`

## Out of scope

- Anything no finding names.

## Review

By an agent that did not see the work, on Opus at high effort. Undo each repair in your head: does its test fail? Is anything read more kindly than
before? A reviewer does not run the full `pnpm verify` (contract section 1).
