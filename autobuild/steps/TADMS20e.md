# TADMS20e · The built money rules mended: tax, late figures, what is left

- Mark: second free half (contract section 6, point 29). It uses TADH, which is in `main`, and nothing of TADS or TADY: no name,
  table, function, port, job or simulator of theirs is used, copied, stubbed or guessed. A step that finds it needs one:
  `STATUS: BLOCKED` with the name.
- Requirements: Q41.1240, Q41.1243, Q41.1202, Q41.1282. Print them in full: `node autobuild/steps/tadm-checks.mjs req Q41.1240
  Q41.1243 Q41.1202 Q41.1282`.
- Beside: wave 1 (contract section 6, point 29)

## Outcome

What may be written off follows from a dated reading that is a week old, a tax that TikTok's own entry proves is our cost at
once, what may still lie at an account is no more than what was seen, and thousands of histories with tax find nothing else.

## Read

- the parts of autobuild/steps/TADM-contract.md this step needs, by `node autobuild/steps/tadm-checks.mjs part 1 2 3 4 6.14 6.29
  6.31 6.36 7.deposit-amount 7.deposit-loss 7.deposit-gap 8`
- `packages/server/test/advertising/managed/model/` (all; `platform.ts` has the truth, `world.ts` the counts)
- `packages/server/test/advertising/managed/expected/{money.json,read.ts,expected.test.ts}`, the state `old-gap-of-tax`
- `docs/research/advertising-managed-tiktok.md`, "Sign and tax"; the note `manager.readBalance` in
  `packages/ads-wire-tiktok/src/notes.ts`

## Owns

- `packages/server/src/advertising/managed/{deposit-amount,deposit-loss,deposit-gap}.ts`
- `packages/server/test/advertising/managed/{deposit-amount,deposit-loss,deposit-gap}.test.ts`
- `packages/server/test/advertising/managed/model/`, `packages/server/test/advertising/managed/expected/` (added states and
  members)
- `packages/server/test/advertising/managed/{free-half,deposit-match}.test.ts` (the new members of a row)

## Do not change

- `autobuild/` but for your report; `docs/design/`, `docs/plan/`; what "Owns" does not name, unless it had to change and the
  report says so (`Also changed:`). In a lane your lines for `docs/DECISIONS.md` and `autobuild/FINDINGS.md` stand in the
  report.

## Interfaces and what is settled

- **The red test of each repair is written and shown to fail on the built rule first**; the report has its name and output (`Red
  first:`).
- **`DepositFact` gets `netMinor` and `endedAt`.** `netMinor`: TikTok's amount without tax, null until its entry is found. Where
  it is known, money in counts with it instead of the higher of `deltaMinor` and `movedMinor`: 100.00 asked, 119.00 taken,
  100.00 arrived is 100.00 put in, not 119.00; 100.00 asked, 90.91 arrived is 90.91. The third count (`seenMinor`) still wins
  when more lies there. Money back: the smallest of the three. So a proven tax is booked as our cost in the transaction that
  finds the entry, and `lossToReverse` has nothing to undo.
- **`deposit-gap.ts`**: `gapReading`, `gapMinor`, `autoWriteOff` exactly as contract section 7 has them, formula and table.
  `lossRoom` stays only as the limit for reversing; its comment says that it never says what may be written off, and a test
  reads the sources: nothing but `lossToReverse` imports it.
- **`leftMinor`**: when a balance was read after the last deposit ended and after the last pause and no deposit in is in doubt,
  exactly that balance can still lie there (100.00 in, 90.00 spent, 9.00 tax, 1.00 read: 1.00, not 10.00); without that proof
  the difference stands and is "at most". 0 is the special case the spec names.
- **In the model** a third kind of tax beside `inside` and `top`: taken from the balance by what was spent, the same day or up
  to 3 days later, also after the month's turn and after the last pause, 0 to 11 %; the balance that is read can still hold it
  (a trait). It stands in no figure; a trait lists it as an entry of an unclear type. Dated readings and the job's write-off of
  contract section 6, point 36, run in it.
- **The two bounds are counted apart** (point 36). `over`: what we asked to be put in, less what came back, is never above the
  money received plus the losses written off by the gap plus the tax **inside** our deposits that an entry proved. **Tax on top
  never raises this bound**, for it never made room. `out`: what left our Business Center is never above received plus our cost,
  but for tax on deposits that no list has shown yet, which is printed (TADM-F7). `World.over()` excuses tax on top twice today
  (`unforeseen` and the losses): that goes.
- An expected result that stands is changed only when contract section 6, point 31 or 36, says so, with the reason in `why`.

## Done when

- red first, then green: `a write-off on late figures would send money twice` (400.00 in, 40.00 a day, one day late: 0 on every
  day; the old rule says 40.00); `money in silence is no loss` (150.00 received, 50.00 in silence: 0, not 50.00); `tax on top
  does not touch the customer` (free 0, not -19.00); `what is left is what was seen`
- `deposit-gap.test.ts`: every line of the table of contract section 7, each condition of `gapReading` broken alone, one second
  before and after 7 and 5 days, a closed account that cannot be read, and 2,000 seeded histories in which the gap is never more
  than what truly went to tax or was kept
- the model with 5,000 histories passes with both bounds; the share of each kind of tax is printed and none is 0
- planted faults, each found within 500 histories: the balance taken as what is left; `putIn` lowered by a fallen balance; tax
  booked as spending; a deposit too large by exactly the tax on top; a write-off on a reading of yesterday
- attack cases: a customer that starts and stops so that tax falls between two readings gets no unit more than it paid; an entry
  whose net amount is above the one asked for
- the plan's commands for this step pass: `node autobuild/steps/tadm-checks.mjs needs tadh`, `node
  autobuild/steps/tadm-checks.mjs apart`, `node autobuild/steps/tadm-checks.mjs contract`, `node autobuild/steps/tadm-checks.mjs
  tests packages/server/test/advertising/managed/model packages/server/test/advertising/managed/expected
  packages/server/test/advertising/managed/deposit-amount.test.ts packages/server/test/advertising/managed/deposit-loss.test.ts
  packages/server/test/advertising/managed/deposit-gap.test.ts packages/server/test/advertising/managed/deposit-match.test.ts
  packages/server/test/advertising/managed/free-half.test.ts`, `MANAGED_MODEL_RUNS=5000 node autobuild/steps/tadm-checks.mjs
  tests packages/server/test/advertising/managed/model/model.test.ts`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tadm-checks.mjs scope
  TADMS20e` exit 0; the report has the lines `Rule 14:`, `Provides:`, `Red first:`. **In a lane (contract section 3) you do not
  run `save`**: the orchestrator runs `node autobuild/steps/tadm-checks.mjs save TADMS20e --report` when your work is joined.
  Only when you are told to work in the main checkout do you run `node autobuild/steps/tadm-checks.mjs save TADMS20e` yourself,
  last, and copy its line `Verify: exit 0 in <s> s`

## Out of scope

- Who pays the tax (the owner; default: we do). The real jobs (TADMS29b).

## Review

By an agent that did not see the work, on Fable at high effort (contract section 1). On paper: the table of contract section 7,
and one history with all three kinds of tax over a month's turn. Then find a history in which a write-off is paid for with money
that is sent again. A reviewer does not run the full `pnpm verify` (contract section 1).
