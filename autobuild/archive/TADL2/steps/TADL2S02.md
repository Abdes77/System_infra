# TADL2S02 · [free] The wire: state, schedule, total (money)

- **[free]** It touches only our own package, which is in `main` since pull request 116.
- Requirements, in full: `node autobuild/steps/tadl2-checks.mjs req Q41.1586 Q41.1591 Q41.1595`

## Outcome

The wire can say LinkedIn's own word and schedule for a group or a LinkedIn campaign, move the end of a LinkedIn
campaign with its whole schedule, and set a total on a group. The contract file and `wire` stay as they are.

## Read

- autobuild/steps/TADL2-contract.md (all of it: gate, rules, folders, reviews)
- packages/ads-wire-linkedin/src: `changes.ts`, `create.ts` (`runSchedule`), `objects.ts` (`objectPath`, `getObject`),
  `amounts.ts`, `days.ts`, `ids.ts`, `json.ts`, `notes.ts`, `index.ts`, `errors.ts` (`parsing`, `unreadable`)
- packages/ads-wire-linkedin/test: `operations.ts`, `surface.test.ts`, `conformance.test.ts`, `fixtures.ts`,
  `injection.test.ts`, `parse-never-throws.test.ts`; `fixtures/{getObject,setEndDay,setBudget}/`
- autobuild/SPEC.md, the table "What the vendor's pages say beyond the wire" (B1); the two vendor pages it names for
  groups and campaigns

## Owns

- packages/ads-wire-linkedin/src/run.ts, src/group-budget.ts, src/extras.ts; additions to `src/index.ts`,
  `src/notes.ts`; `export` in front of `update` and `updated` in `src/changes.ts`
- packages/ads-wire-linkedin/test/run.test.ts, test/group-budget.test.ts,
  test/fixtures/{readState,setRun,setGroupTotal}/; additions to test/operations.ts, surface, conformance, injection,
  parse-never-throws

## Do not change

- `src/wire.ts`; `src/adapter.ts`, `wire.operations`, `account-of.ts`; `packages/server/**` (TADL2S01 may be at work
  there)
- what contract section 3 lists; under autobuild/ only your report and FINDINGS.md

This step may run beside TADL2S01, each in its own working tree (contract, note to the session): they own different
files and do not depend on each other. Shared are only lines added at the end of docs/DECISIONS.md. The full `pnpm
verify` runs go one after the other.

## Interfaces and what is settled

- **Fixtures first** (`build*`, `answer*`, `error*`, page and date read), then the code.
- `src/extras.ts`: `export const linkedinAds = Object.freeze({ readState, setRun, setGroupTotal })`; S03 adds four.
  `src/index.ts` exports `linkedinAds` and `LINKEDIN_NOTES` too. `LINKEDIN_NOTES` stands in `notes.ts`, one note per
  extra, `confirmed: false`.
- `readState: WireOperation<{ kind: 'campaign' | 'ad_group'; id: string }, { id: string; word: string; startAt: number |
  null; endAt: number | null } | null>`: `GET` by `objectPath`, no query, `maxResponseBytes` as `getObject`; 404 is
  null. Another `kind`: `TypeError`. `word` is `status` as LinkedIn writes it and must match `^[A-Z][A-Z_]{0,39}$`, else
  `unreadable`. A schedule or a member of it that is absent or null is null; one that is there and is no whole number
  above 0: `unreadable`, never null. Another id in the answer: `unreadable`.
- `setRun: WireOperation<{ adGroupId: string; startAt: number; endDay: string; startAgain: boolean }, { id: string }>`:
  `PARTIAL_UPDATE` of `adCampaigns/{id}`, body `{ patch: { $set: { runSchedule: { start, end } } } }`, and `status:
  'ACTIVE'` in `$set` only when `startAgain` is `true`. `start` is `startAt` unchanged, also when it lies in the past;
  `end` is 00:00Z of the day after `endDay`. `TypeError`: `startAt` null or no whole number above 0, an `endDay` that is
  no day, an end not after the start, **an end not after `ctx.now`** (as `setEndDay` does today; settled here), a
  `startAgain` that is no boolean. 204 gives the id.
- `setGroupTotal: WireOperation<{ campaignId: string; startAt: number; endDay: string; totalMinor: number }, { id:
  string }>`: `PARTIAL_UPDATE` of `adCampaignGroups/{id}`, `$set: { totalBudget: moneyAboveZero(ctx, totalMinor),
  runSchedule: { start, end } }`; the same refusals. Its note says that nothing sends it but the live check (Q41.1595).
- The schedule of both comes from one function (`wholeSchedule` in `run.ts`), built from `days.ts`; no second day
  arithmetic.
- `accountOf` answers the account for all three without a change; a test shows it, also with a foreign id in the input.
- **The harness** (settled here, because it is written for exactly 28): `test/operations.ts` gets `EXTRAS` and their
  effects as lists of their own. In `conformance.test.ts` the functions that use `NAMES` take the list of names, so that
  the same rules, gaps and planted faults run a second time over `{ operations: linkedinAds, manager: null }` and
  `LINKEDIN_NOTES`; it prints `KAD14 28 of 28` as before and `KAD14 extras 3 of 3`. No check is dropped.
  `surface.test.ts` line 51 (`toEqual(['WIRE_NOTES', 'wire'])`) must grow by the two names; every other line stays, and
  new ones say that `linkedinAds` is frozen and holds exactly `EXTRAS`. `injection` and `parse-never-throws` take the
  extras into their tables.

## Done when

- every fixture passes in the conformance test; `KAD14 28 of 28` and `KAD14 extras 3 of 3` are printed
- a test each: a start in the past goes out unchanged; `status` is in the body only with `startAgain: true`; every
  refusal above; yen (0 digits) and a three-digit currency in `setGroupTotal`
- a generated test (`mulberry32`, 2,000 inputs): each throws a `TypeError` or gives a body with an end after the start
  and after `ctx.now`, a `start` equal to the input, no member but the named ones, and the account of the context
- hostile texts and broken answers of the existing tables run over the three
- `pnpm test packages/ads-wire-linkedin` passes; `src/wire.ts` is unchanged (`scope`)
- the gate's `scope`, `report` (`Rule 14:`, `Provides:`, `Pages opened:`) and the three `--only` phases pass; last,
  builder only, the full `pnpm verify` ends with exit 0 and the report has its line `Verify: exit 0 in <s> s`

## Out of scope

- The other four operations (S03). Who sends what (S10, S11).

## Review

By an agent that did not see the work, Opus, high. Money. Open the two vendor pages and compare the bodies member by
member; list them under `Pages opened:`. Ask of each input: can this start something that was paused, or move an end
further than asked?
