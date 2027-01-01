# TADL2S11 · [after TADM, TADR] The order of requests: starting, changing, stopping (money)

- **[after TADM, TADR]** Starts only when TADM (with TADS, TADK and TADH) and TADR are in `origin/main` and merged in
  here. **TADL2S05 corrects the names, files and commands below against the merged code first**; read its lines in
  docs/DECISIONS.md ("TADL2: names that differ from the specs").
- Requirements, in full: `node autobuild/steps/tadl2-checks.mjs req Q41.1587 Q41.1588 Q41.1589 Q41.1590 Q41.1591
  Q41.1592 Q41.1596`

## Outcome

Starts, pauses, budgets, end days, bids and removals leave in the order of the spec, the raising request last, and
nothing leaves when LinkedIn's state is not the one we remember.

## Read

- autobuild/steps/TADL2-contract.md (all of it: gate, rules, folders, reviews)
- packages/server/test/advertising/platforms/linkedin/cases/{order,start,killed,end-days,bids}.json;
  packages/server/src/advertising/platforms/linkedin/*.ts
- `advertising/core/steps.ts`; the tests of S07 and S08

## Owns

- packages/server/src/advertising/platforms/linkedin/change.ts, additions to next-step.ts;
  packages/server/test/advertising/platforms/linkedin/change.test.ts, start.test.ts

## Do not change

- TADS's files; the functions of S06a, but for a mistake found (one line in docs/DECISIONS.md)
- what contract section 3 lists; under autobuild/ only your report and FINDINGS.md

## Interfaces and what is settled

- The rows of `set_status`, `set_budget`, `set_end_day`, `set_bid` of the table of Q41.1587, with `startOf`,
  `startAlone`, `underRefusal`, `startsAgain`, `groupRefusal`, `bidToSend` of S06a.
- **Start**: `state_group`, `under` (one page, kept as the spec says, `nextCursor` not null is not complete),
  `state_run`, in this run; then what `startOf` says. `open_group` and `start` keep `{ object: { kind, id, status } }`.
  The core checks the exception itself; the binding only builds the step in the form it accepts.
- A LinkedIn campaign alone: refused unless the row of its group is `active`; then the same three reads, `startAlone`,
  `underRefusal` with the end day; `set_status` last.
- `start` refused because its first day has passed: `failed` with LinkedIn's code, the half start settled and the group
  paused (S07), never tried again by itself.
- **Pause**: stands since S06 and is not changed.
- **End day**: `state_run`; when it would start again also `state_group` and `under` in this run, with `groupRefusal`
  and `underRefusal(…, { endDay: false })`; `set_run:<our id>` with `name: 'setRun'`, `raises: true`, the start LinkedIn
  gave. The wire's `setEndDay` is never sent.
- **Budget, end day** with two LinkedIn campaigns not `removed`: `budget_unclear`.
- **Removal**: the word first; `DRAFT` gives `deleteDraft`, else `removed`; `notFound` is fine; `under` read to its end
  before a group goes; only an object of our mirror with `ours`.
- The binding passes no `lifetimeLeftMinor` and no cap.

Settled after the review of S01 (money): `set_end_day` asks `runRefusal` of S06a right after `state_run`: a new end that is over is `end_day_over`; an
`ACTIVE` LinkedIn campaign whose end is over and whose row is paused is `changed_outside`; nothing is sent in either case. Every `setRun` counts as one
that can start spending, also without `startAgain` (note of S02's review).

From the review of S06a (money): a LinkedIn campaign that says `DRAFT` while its row has `paused_by` set would be started together with its group. Such a start is
`changed_outside`, nothing sent, with a case. What a later end alone does to a `COMPLETED` LinkedIn campaign that somebody paused is on no vendor page: it stays as
the cases have it, `setRun` counts as raising, and the question goes to "Not verified" and into `TADL2-2`.

The rule "United States only" of S10 holds for every change of a managed row that names places too.
From TADK's ready message, point 24: neither budget nor end day is changed while the LinkedIn campaign is still to be made.

**Reading a pause back** (reviews of S09a; money): with a currency and digits that do not fit, the wire refuses `getObject` for a group and a LinkedIn campaign. So a pause, and a
`set_status` to `removed`, of these two is read back with `readState` (an ad with `getObject`), by a `readBack` of the step with the `expect` and `keep` of the lines "TADL2S09a" in
docs/DECISIONS.md. A case with a wrong pair: the pause goes out, is read back and is confirmed.

"United States only" is held by TADR's shared ground (see S10); here only the cases for changes stand.

## Done when

- `casesFor('TADL2S11')` and `casesOf('start')` pass through the real journal, wire, speaker and simulated platform
- both tables of Q41.1589, with a stop between the two requests and after a lost answer
- 2,000 generated states per action kind: at most one raising step, always last, `open_group` only in the exact form of
  the exception
- planted `open_with_active` and `half_start_applied` are found
- a pause has no read in front of it and leaves under a stop
- `pnpm test packages/server/test/advertising/platforms/linkedin` passes
- the gate's `scope`, `report` (`Rule 14:`, `Provides:`) and the three `--only` phases pass; last, builder only, the
  full `pnpm verify` ends with exit 0 and the report has its line `Verify: exit 0 in <s> s`

## Out of scope

- The live check (S16).

## Review

By an agent that did not see the work, Opus, high. Money. Find a pair of states at LinkedIn and in our rows that starts
more than the guard judged, by each of the three kinds of start.
