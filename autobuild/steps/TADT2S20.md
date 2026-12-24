# TADT2S20 · Fable review 1: isolation

- Mark: after TADM, TADR. They must be in `origin/main`, and `main` merged into this branch, before this step starts (`needs`). Read "TADT2: names
  that differ from the specs" in `docs/DECISIONS.md` first: names below are "as merged".
- Requirements: Q41.1509, Q41.1578, Q41.1579. Print them in full: `node autobuild/steps/tadt2-checks.mjs req Q41.1509 Q41.1578 Q41.1579`.

## Outcome

Someone who did not see the work has asked one question of the few files that choose ids: can one tenant reach another tenant's account, identity,
object or lead, or learn of it, through this binding? The answer is written down with what was tried.

## Read

- `node autobuild/steps/tadt2-checks.mjs part 1 2 4 5.7` (the contract file: short names, gate, rules, what the plan settled)
- Only these, never "the whole diff": `packages/server/src/advertising/platforms/tiktok/{steps,media,checks,identity}.ts`; `accountOf` for the four
  operations of `packages/ads-wire-tiktok/src/call-to-action.ts` (`packages/ads-wire-tiktok/src/account-of.ts`);
  `packages/server/src/advertising/transport/{accounts,reach,index,discovery}.ts`, TikTok's part, with every path of Q41.1579 point 3
  and what TADT2S06 added (the two paths of the button, the member `asset_ids`);
  `packages/server/src/advertising/core/assets.ts`; `packages/server/src/advertising/leads/read.ts` when it exists; the target of a transfer
  (`targetOf` in `packages/ads-wire-tiktok/src/transactions.ts`, its caller in `packages/server/src/advertising/managed/`)
- the cases of Q41.1509 in `packages/server/test/advertising/platforms/tiktok/attacks/`

## Owns

- `packages/server/test/advertising/platforms/tiktok/review-isolation.test.ts`
- `packages/server/test/advertising/platforms/tiktok/attacks/{door,identities,foreign-ids,transfers}.json` (added cases with `step` `TADT2S20r`)

## Do not change

- **You report; you change no product code.** Everything else
- `autobuild/` but for your report and `FINDINGS.md`; `docs/design/`, `docs/plan/`; what "Owns" does not name, unless it had to change and the report
  says so (`Also changed:`).

## Interfaces and what is settled

- Own cases first, before the builders' tests. A case that holds becomes a test in `review-isolation.test.ts`. One that does not becomes a case with
  `step` `TADT2S20r` and a finding: where, what happens, MUST or SHOULD, what would mend it.
- Look at least at: `/identity/get/` in every spelling for a managed row, and naming our Business Center for a connected row and through discovery; an
  ad with several videos and centres; our Business Center in a query, twice, beside `bc_id`, in another path that ends like the ad create; `vouched`
  true without a real owner; the source of each id in `objectIds` (stored text of this tenant and account, or this change); a portfolio, video or form
  of the tenant's other account; a bare id that two spellings share; what a managed run can learn from errors, times and counts; a lead file's
  `task_id`; `targetOf` null.

## Done when

- `review-isolation.test.ts` holds at least ten cases of your own and passes
- the report has, each as a whole line of its own without a bullet and word for word as your prompt gives them, `Ran on: fable` (or `Ran on: opus`)
  and `Fable usage: <n> %` (or `Fable usage: unreadable`); then `Findings:` with `none` or the number, and the findings below, each with its severity;
  and `Looked at:` (file by file)
- these pass: `node autobuild/steps/tadt2-checks.mjs needs tads tadh tadk tadm tadr`, `node autobuild/steps/tadt2-checks.mjs contract`, `node
  autobuild/steps/tadt2-checks.mjs types`, `node autobuild/steps/tadt2-checks.mjs tests
  packages/server/test/advertising/platforms/tiktok/review-isolation.test.ts`, `node autobuild/steps/tadt2-checks.mjs proof K1`, `node
  autobuild/steps/tadt2-checks.mjs fable TADT2S20`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tadt2-checks.mjs scope TADT2S20` exit 0; **you do
  not run `save`**: the orchestrator runs the full `pnpm verify` after you have ended; the report has the lines `Ran on:`, `Fable usage:`,
  `Findings:`, `Looked at:`

## Out of scope

- Mending (TADT2S20r); money (TADT2S21).

## Review

None of its own: this step is the review. The orchestrator starts it on Fable at high effort while the week's Fable usage is under 70 %, else on Opus
at high with a line in `autobuild/FABLE_OWED.md` (contract section 1), by an agent that did not see the work. What it finds is mended and reviewed in
the next step.
