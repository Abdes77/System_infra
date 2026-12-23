# TADT2S20r · Repairs after review 1

- Mark: after TADM, TADR. They must be in `origin/main`, and `main` merged into this branch, before this step starts (`needs`). Read "TADT2: names
  that differ from the specs" in `docs/DECISIONS.md` first: names below are "as merged".
- Requirements: Q41.1509, Q41.1579. Print them in full: `node autobuild/steps/tadt2-checks.mjs req Q41.1509 Q41.1579`.

## Outcome

Every finding of the isolation review is mended at its cause and kept from coming back by its case, or it is written down why it is none.

## Read

- `node autobuild/steps/tadt2-checks.mjs part 1 2 4 5 7` (the contract file: short names, gate, rules, what the plan settled)
- `autobuild/reports/TADT2S20.md`, `Findings:`; the cases with `step` `TADT2S20r`; the files the findings name

## Owns

- `packages/server/src/advertising/platforms/tiktok/`, `packages/server/test/advertising/platforms/tiktok/`
- `packages/server/src/advertising/transport/{accounts,reach,index,discovery}.ts` (TikTok's lines), `packages/server/src/advertising/core/assets.ts`,
  `packages/server/src/advertising/leads/read.ts`, `packages/server/test/advertising/transport/`
- `packages/ads-wire-tiktok/src/call-to-action.ts`, `packages/ads-wire-tiktok/test/`

## Do not change

- `packages/server/test/advertising/platforms/tiktok/review-isolation.test.ts`: protected in this step. When it is wrong: `STATUS: BLOCKED` with what
  is wrong
- `autobuild/` but for your report and `FINDINGS.md`; `docs/design/`, `docs/plan/`; what "Owns" does not name, unless it had to change and the report
  says so (`Also changed:`).

## Interfaces and what is settled

- Each finding, MUST and SHOULD: mended with a test that fails without the repair, or refused with the reason from the spec in `docs/DECISIONS.md`. No
  finding: one line there that says so; the step then only runs its checks (its work is that line and the report).
- No repair loosens a point of "Isolation, decided" (contract section 4).

## Done when

- the report lists each finding with what was done and its test; `cases --step TADT2S20r`, KAD27 and K1 pass
- these pass: `node autobuild/steps/tadt2-checks.mjs needs tads tadh tadk tadm tadr`, `node autobuild/steps/tadt2-checks.mjs contract`, `node
  autobuild/steps/tadt2-checks.mjs types`, `node autobuild/steps/tadt2-checks.mjs tests packages/server/test/advertising/platforms/tiktok
  packages/server/test/advertising/transport`, `node autobuild/steps/tadt2-checks.mjs cases --step TADT2S20r`, `node autobuild/steps/tadt2-checks.mjs
  proof KAD27`, `node autobuild/steps/tadt2-checks.mjs proof K1`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tadt2-checks.mjs scope TADT2S20r` exit 0; last,
  **builder only**, `node autobuild/steps/tadt2-checks.mjs save TADT2S20r` ends with exit 0, and the report has its line `Verify: exit 0 in <s> s` and
  the lines `Rule 14:`, `Mended:`

## Out of scope

- Anything no finding names.

## Review

By an agent that did not see the work, on Opus at high effort. Undo each repair in your head: does its test fail? Did a repair open something else? A
reviewer does not run the full `pnpm verify` (contract section 1).
