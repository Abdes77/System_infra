# TADMS10 · Fable review 1: isolation

- Mark: after TADS, TADH, TADT. All of them must be in `origin/main`, and `main` merged into this branch, before this step starts.
  Read the lines "TADM: names that differ from the specs" in docs/DECISIONS.md first: the merged code wins over this brief.
- Requirements: Q41.1201, Q41.1202, Q41.1210, Q41.1211, Q41.1212, Q41.1227. Print them in full: `node
  autobuild/steps/tadm-checks.mjs req Q41.1201 Q41.1202 Q41.1210 Q41.1211 Q41.1212 Q41.1227`.

## Outcome

Someone who did not see the work has tried to give one tenant another's account or place, or to learn of it, through the tables, the
functions and the door, and has written down what worked.

## Read

- the parts of autobuild/steps/TADM-contract.md this step needs, by `node autobuild/steps/tadm-checks.mjs part 1 2 4 5 6.1 6.13 6.15
  6.18 6.19 6.22 6.24 6.25 6.26 8`
- with `req`: Q41.1201, Q41.1202, Q41.1210 to Q41.1212, Q41.1227
- `packages/db/migrations/tenant/4120_ads_managed.sql`,
  `packages/db/migrations/platform/{4121_ads_slots,4122_ads_tasks,4123_ads_daily_look,4126_ads_closed_accounts}.sql` and their tests
  in `packages/db/test/`
- the door of TADMS07c (`packages/server/src/advertising/transport/own.ts`, `sendForSlot`), the four TikTok rows of TADMS07b in
  `packages/server/src/advertising/transport/accounts.ts` and their samples; its lines in
  `packages/server/src/advertising/transport/{managed,reach}.ts`
- `packages/server/src/advertising/managed/{door,target}.ts` and their tests;
  `packages/server/test/advertising/managed/attacks/{swapped-ids,lying-platform,foreign-ids}.json`

## Owns

- `packages/server/test/advertising/managed/review-1.test.ts`
- `packages/server/test/advertising/managed/attacks/{swapped-ids,lying-platform,foreign-ids}.json` (added cases)

## Do not change

- `autobuild/` but for your report and `FINDINGS.md`; `docs/design/`, `docs/plan/`; what "Owns" does not name, unless it had to
  change and the report says so (`Also changed:`).

## Interfaces and what is settled

- **You report; you change no product code.** Own cases first, before you read the builders' tests. A case that holds becomes a test
  in `review-1.test.ts`. A case that does not hold becomes an attack case with `step` `TADMS10r` and a finding in the report: where,
  what happens, how serious (MUST or SHOULD), what would mend it.
- Look at: a slot whose tenant is null; `ads_unknown_accounts` as an oracle; `ads_task_put` with a foreign tenant; `p_now` without a
  check (contract section 6, point 1: should 4115's clock check be added in a file 4125?); the state of a request that contradicts
  its columns; the identity columns; the order of locks; what `erp_admin` may do to `ads_slots`; every path to `sendManager` and
  `sendForSlot`; `ads_watch_next`, which answers an id nobody gave it: can it ever hand out an account that is open (no `closed_at`,
  and its tenant not closed)?

## Done when

- `review-1.test.ts` holds at least ten cases of your own and passes
- the report has `Findings:` (each with its severity, or none) and `Looked at:`
- the plan's commands for this step pass: `node autobuild/steps/tadm-checks.mjs needs tads tadh tadt`, `node
  autobuild/steps/tadm-checks.mjs contract`, `node autobuild/steps/tadm-checks.mjs tests packages/server/test/advertising/managed`,
  `pnpm kpi:k1 --gate`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tadm-checks.mjs scope TADMS10`
  exit 0; the report has the lines `Findings:`, `Looked at:`. **You do not run `save`**: the orchestrator runs the full `pnpm
  verify` after you have ended (contract section 1)

## Out of scope

- Mending (TADMS10r).

## Review

None of its own: this step is the review. The orchestrator starts it on Fable at high effort (contract section 1), by an agent that
did not see the work. What it finds is mended and reviewed in the next step.

## From steps that were built before

- TADMS05b (review): a definer function that writes a caller's value into a table with checks must refuse a bad value itself: PostgreSQL's error detail prints the whole row to the caller.
- TADMS00: judge 4121, 4122 and 4123 in their new forms.
- TADMS00 (review): judge 4123 in its new form.
- TADMS05c (review): a model of "which accounts are open" must take the computed billing state, not the stored one.
