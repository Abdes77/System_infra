# TADT2S19 · Break it

- Mark: after TADM, TADR. They must be in `origin/main`, and `main` merged into this branch, before this step starts (`needs`). Read "TADT2: names
  that differ from the specs" in `docs/DECISIONS.md` first: names below are "as merged".
- Requirements: Q41.1508, Q41.1509, Q41.1578, Q41.1579, Q41.1581. Print them in full: `node autobuild/steps/tadt2-checks.mjs req Q41.1508 Q41.1509
  Q41.1578 Q41.1579 Q41.1581`.

## Outcome

Somebody who did not see the work has tried to break it: to raise outside a judged change, to reach another tenant, to make something leak. What broke
is mended.

## Read

- `node autobuild/steps/tadt2-checks.mjs part 1 2 4 5 7` (the contract file: short names, gate, rules, what the plan settled)
- the requirements above; `packages/server/src/advertising/platforms/tiktok/`; the lines this track changed in `packages/server/src/advertising/`
  (`git log --oneline --grep '^TADT2S' -- packages/server/src/advertising` and their diffs); `docs/THREAT_MODEL.md`, the part about advertising
- **Not** the reports of the steps before your own cases are written

## Owns

- `packages/server/test/advertising/platforms/tiktok/break.test.ts`
- `packages/server/src/advertising/platforms/tiktok/`, and in `packages/server/src/advertising/` only files an earlier step of this track changed
  (each named in the report)
- `packages/server/test/advertising/platforms/tiktok/attacks/` (added cases)

## Do not change

- A test of an earlier step but to make it stricter; expected results
- `autobuild/` but for your report and `FINDINGS.md`; `docs/design/`, `docs/plan/`; what "Owns" does not name, unless it had to change and the report
  says so (`Also changed:`).

## Interfaces and what is settled

- At least twenty cases of your own, written before you read the builders' tests. Look at: an answer of TikTok that names other ids than asked; ids as
  numbers, with a zero in front, with spaces; a person who changes our campaign while a change waits; two changes of one campaign at once; a clock
  change in the account's zone; the last day; a currency without decimals; an identity whose proof ends in the middle; a portfolio, a video and a form
  of the tenant's **other** account; a very long name; TikTok's text in logs, alarms and needs; a need that never ends; `transfersPassed` read from
  anywhere but its constant.
- What breaks is mended at its cause, with the case that showed it. More than one step's size: report it with the cut.

## Done when

- `break.test.ts` holds the cases, each with what it tried in one line; every one passes
- KAD27 passes on the final code, K1 passes
- the report lists `Broke:` (each with its cause, its repair and its test, or "none") and `Tried:`
- these pass: `node autobuild/steps/tadt2-checks.mjs needs tads tadh tadk tadm tadr`, `node autobuild/steps/tadt2-checks.mjs contract`, `node
  autobuild/steps/tadt2-checks.mjs types`, `node autobuild/steps/tadt2-checks.mjs tests packages/server/test/advertising/platforms/tiktok`, `node
  autobuild/steps/tadt2-checks.mjs cases --step TADT2S19`, `node autobuild/steps/tadt2-checks.mjs proof KAD27`, `node autobuild/steps/tadt2-checks.mjs
  proof K1`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tadt2-checks.mjs scope TADT2S19` exit 0; last,
  **builder only**, `node autobuild/steps/tadt2-checks.mjs save TADT2S19` ends with exit 0, and the report has its line `Verify: exit 0 in <s> s` and
  the lines `Broke:`, `Tried:`, `Rule 14:`

## Out of scope

- New features; style.

## Review

By an agent that did not see the work, on Opus at high effort. Undo each repair in your head: does its case fail? Name three things the breaker did
not try, and try them. A reviewer does not run the full `pnpm verify` (contract section 1).
