# TADL2S06a · [free] The pure rules: raising list, start table, end days, bids, errors, live.json (money)

- **[free]** Pure functions and data over the wire's own types and our own small ones. No type of TADS is needed: the
  errors verdict is a plain value that fits the quoted `ErrorVerdict`. TADL2S06, S10 and S11 call these functions; they
  do not replace them.
- Requirements, in full: `node autobuild/steps/tadl2-checks.mjs req Q41.1502 Q41.1508 Q41.1588 Q41.1589 Q41.1591
  Q41.1592 Q41.1593 Q41.1597 Q41.1599`

## Outcome

The decisions of the binding that need no other track exist as small pure functions, each proven against the cases of
TADL2S01: which operation can raise, what a start sends for each pair of words, when an end day starts something again,
which bid is sent, what an error means.

## Read

- autobuild/steps/TADL2-contract.md (all of it: gate, rules, folders, reviews)
- packages/server/test/advertising/platforms/linkedin/cases.ts, cases/{start,end-days,bids,errors}.json
- packages/ads-wire-linkedin/src/wire.ts (`WireBid`, `WireGoal`, `WireError`), src/bids.ts, src/create.ts,
  src/extras.ts, src/notes.ts, src/days.ts (as an example; it is not exported)
- packages/server/src/connectors/ (one small pure file, for the style); tools/checks/no-crm-code.mjs

## Owns

- packages/server/src/advertising/platforms/linkedin/raising.ts, start.ts, end-days.ts, bids.ts, errors.ts, live.json
- packages/server/test/advertising/platforms/linkedin/raising.test.ts, rules.test.ts, live.test.ts;
  packages/server/test/advertising/platforms/linkedin/cases/more-TADL2S06a.json when a case is missing

## Do not change

- packages/server/test/advertising/platforms/linkedin/speaker* and its helpers (TADL2S04a or S04b may be at work there);
  `packages/ads-wire-linkedin/**`; existing files of packages/server/test/advertising/platforms/linkedin/cases/;
  `packages/server/package.json` (the dependency lines stand since S01)
- what contract section 3 lists; under autobuild/ only your report and FINDINGS.md

This step may run beside TADL2S04a and TADL2S04b, each in its own working tree (contract, note to the session): they own
different files and do not depend on each other. Shared are only lines added at the end of docs/DECISIONS.md. The full
`pnpm verify` runs go one after the other.

## Interfaces and what is settled

- No file imports anything but types of `@erp/ads-wire-linkedin` and each other. No clock, no request, no vendor URN.
- `raising.ts`: `export const raising: Readonly<Record<string, { is: 'read' | 'setup' | 'lowers' | 'raises'; why: string
  }>>`: the 23 operations of `wire.operations` and the seven extras, by name. `raises`: `setStatus`, `setBudget`,
  `setEndDay`, `setRun`, `setGroupTotal`. `lowers`: `deleteDraft`. `setup`: every create, `createAd` too, the two of a
  picture, `setBid`, `tieConversion`, `sendResults`. The rest `read`. The five of the manager are not listed: a binding
  cannot name them.
- `start.ts`: `startOf(group: string | null, adGroup: string | null): { steps: readonly ('open_group' | 'start' |
  'resume')[] } | { refused: 'end_day_over' | 'changed_outside' }` (null: gone), the first table of Q41.1589, **read as
  TADL2S01 settled it**: "not `ACTIVE`" of a group means `DRAFT` or `PAUSED`; a group with any other word than `DRAFT`,
  `PAUSED`, `ACTIVE`, or one that is gone, is `changed_outside`, also beside a LinkedIn campaign that says `COMPLETED`;
  `startAlone(group, adGroup): { steps: readonly 'set_status'[] } | { refused: 'end_day_over' | 'changed_outside' }` for
  a LinkedIn campaign alone; `underRefusal(under, row, { today, endDay: boolean })` for points 1 to 3 of Q41.1588
  (`endDay: false`, for an end day that starts again, leaves out the end-day part and nothing else), with `under: {
  complete: boolean; rows: { id, status, dailyMinor, endDay }[] }` and `row: { id, ours, dailyMinor, endDay }`: null,
  `changed_outside` or `end_day_over`. An amount or a day that is null at either side counts as different.
- `end-days.ts`: `startsAgain({ word, endAt, pausedBy, now }): boolean`, `groupRefusal({ rowPaused, word })`, both of
  Q41.1591; `runRefusal({ word, endAt,
  pausedBy, endDay, now })`: `end_day_over` when the new end is not after now, `changed_outside` when the word is `ACTIVE`, `endAt` is over and `pausedBy` is
  set (a later end alone could start what somebody paused; settled after the review of S01), else null; no case holds these two
  yet: they go into `more-TADL2S06a.json`, for S06a and S11; `startDay({ planDay, startDayDone, now }): string` and `endsBefore(startDay, endDay): boolean` of Q41.1593.
- `bids.ts`: `bidToSend(goal: WireGoal | null, bid: WireBid): WireBid | { refused: 'bid_not_for_goal' }`, the table of
  Q41.1592; what no row has is refused.
- `errors.ts`: `verdictOf(error: WireError, operation: string): { kind: 'plan_limit' } | { kind: 'not_the_account' } |
  null`: `FIELD_VALUE_TOO_LOW` of `createAdGroup` and `setBudget`; class `permission` of the **seven** operations of
  Q41.1597, `tieConversion` among them; else null.
- `live.json` in the form of Q41.1502: `apiVersion` as the wire's, `checkedOn` null, `everPassed` false, every point of
  Q41.1599 `open` (15 named ones, `result_repeat`, and `wire_<operation>` for each note of `WIRE_NOTES` that is not
  confirmed, 11 today; the two of the manager are literally `wire_manager.createAccount` and
  `wire_manager.identityState`), `money` the five in bold.

## Done when

- `casesFor('TADL2S06a')` all pass, and `casesOf('start')` as a whole for the pure part
- `raising.ts` names exactly the operations of `wire` and `linkedinAds`; a removed line, an extra line and a wrong word
  are each found
- every bid that is sent gives, through the real `setBid`, the same three fields as `createAdGroup` with that goal; a
  refused one gives other fields than `createAdGroup`, or has no goal, or both operations throw (a combination no row
  has)
- a sweep of all pairs of words: no pair gives `open_group` unless the LinkedIn campaign is `DRAFT`; none gives a step
  for a word that is not in the table
- `startsAgain` is false for every word but `COMPLETED` and an `ACTIVE` one whose end is over, and always when
  `pausedBy` is set
- `live.test.ts`: the points equal the list; every id of `money` is a point; `everPassed` is false; the version is the
  wire's
- `pnpm test packages/server/test/advertising/platforms/linkedin` passes
- the gate's `scope`, `report` (`Rule 14:`, `Provides:`) and the three `--only` phases pass; last, builder only, the
  full `pnpm verify` ends with exit 0 and the report has its line `Verify: exit 0 in <s> s`

## Out of scope

- `nextStep`, `binding`, `refuse` (S06, S10, S11). The exception itself (TADS).

## Review

By an agent that did not see the work, Opus, high. Money. Work out the start table and the bids from the spec without
the cases, then compare; for the start table with the settled reading above (any group word but `DRAFT`, `PAUSED`,
`ACTIVE` is `changed_outside`, also beside `COMPLETED`), which is no finding. Look for an input that starts something a
person paused.
