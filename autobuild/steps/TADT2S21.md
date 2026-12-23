# TADT2S21 · Fable review 2: money

- Mark: after TADM, TADR. They must be in `origin/main`, and `main` merged into this branch, before this step starts (`needs`). Read "TADT2: names
  that differ from the specs" in `docs/DECISIONS.md` first: names below are "as merged".
- Requirements: Q41.1508, Q41.1576, Q41.1577, Q41.1581, Q41.1582. Print them in full: `node autobuild/steps/tadt2-checks.mjs req Q41.1508 Q41.1576
  Q41.1577 Q41.1581 Q41.1582`.

## Outcome

Someone who did not see the work has asked one question of the files that decide about money: can a request that raises leave outside a judged change,
not as its last step, or with a limit read wrongly, and can money for TikTok move that nobody decided?

## Read

- `node autobuild/steps/tadt2-checks.mjs part 1 2 4 5` (the contract file: short names, gate, rules, what the plan settled)
- Only these: `packages/server/src/advertising/platforms/tiktok/{raising,steps,checks,start,unseen,needs}.ts`; the reading of budgets and end days in
  `packages/ads-wire-tiktok/src/objects.ts`; `packages/server/src/advertising/limits/guard-input.ts`, `packages/server/src/advertising/watch/job.ts`,
  `packages/server/src/advertising/sync/figures.ts`, `packages/server/src/advertising/changes/{claim,record}.ts` (this track's lines and what
  surrounds them)
- `packages/server/test/advertising/platforms/tiktok/{transfers,portfolio-account}.test.ts`; `tools/ads/live-tiktok-transfer.ts` and the file it
  writes

## Owns

- `packages/server/test/advertising/platforms/tiktok/review-money.test.ts`
- `packages/server/test/advertising/platforms/tiktok/order/{create,ad,switch,change}.json`,
  `packages/server/test/advertising/platforms/tiktok/attacks/transfers.json`,
  `packages/server/test/advertising/platforms/tiktok/errors/{media,different,approval}.json` (added cases with `step` `TADT2S21r`)

## Do not change

- **You report; you change no product code.** Everything else
- `autobuild/` but for your report and `FINDINGS.md`; `docs/design/`, `docs/plan/`; what "Owns" does not name, unless it had to change and the report
  says so (`Also changed:`).

## Interfaces and what is settled

- Own cases first. A case that holds becomes a test in `review-money.test.ts`; one that does not becomes a case with `step` `TADT2S21r` and a finding,
  MUST or SHOULD.
- Look at least at: a budget that reads lower than TikTok may spend (`AUTO_BUDGET_INCREASE`, `SCALE_BUDGET`, `scheduled_budget`, a missing word, 125 %
  on a day, rounding); a null that becomes 0 or disappears; an end day one zone off; a start whose checks are older than the run; an action whose
  raise is not its last step; a pause that waits behind something; the difference of unlisted spending taken between two readings; a transfer sent
  twice, to the wrong account, or with the lock false; the live command with two terminals.

## Done when

- `review-money.test.ts` holds at least ten cases of your own and passes
- the report has `Ran on:`, `Findings:` and `Looked at:`
- these pass: `node autobuild/steps/tadt2-checks.mjs needs tads tadh tadk tadm tadr`, `node autobuild/steps/tadt2-checks.mjs contract`, `node
  autobuild/steps/tadt2-checks.mjs types`, `node autobuild/steps/tadt2-checks.mjs tests
  packages/server/test/advertising/platforms/tiktok/review-money.test.ts`, `node autobuild/steps/tadt2-checks.mjs fable TADT2S21`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tadt2-checks.mjs scope TADT2S21` exit 0; **you do
  not run `save`**: the orchestrator runs the full `pnpm verify` after you have ended; the report has the lines `Ran on:`, `Findings:`, `Looked at:`

## Out of scope

- Mending (TADT2S21r); isolation (TADT2S20).

## Review

None of its own: this step is the review. The orchestrator starts it on Fable at high effort while the week's Fable usage is under 70 %, else on Opus
at high with a line in `autobuild/FABLE_OWED.md` (contract section 1), by an agent that did not see the work. What it finds is mended and reviewed in
the next step.
