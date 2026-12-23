# TADF2S04c · [free] Pure pieces: European places, the two names, codes for a person

## Outcome

Four small pure files that `nextStep` and `onError` will use, built now because they need only the wire's constants and plain inputs: which place needs the European
names, what must become of the names that stand in an account, whether a reading is still fresh, and which error a person must settle.

## Read

- `autobuild/steps/TADF2-common.md`
- `node autobuild/steps/tadf2-checks.mjs req Q41.1547 Q41.1553.4`
- `packages/server/test/advertising/platforms/meta/cases/`: `judgments.ts`, `countries.json`, `names.json`, `errors.ts`, `errors.json`
- `packages/server/src/advertising/platforms/meta/pages.ts`

## Owns

- `P/countries.ts`, `P/names.ts`, `P/fresh.ts`, `P/person.ts`
- `PT/countries.test.ts`, `PT/names.test.ts`, `PT/person.test.ts`

## Do not change

- `PT/cases/**`: written before this code, they are its specification.

## Interfaces

```ts
// P/countries.ts
export const EUROPE: ReadonlySet<string>;       // 34
export const NEAR_EUROPE: ReadonlySet<string>;  // as countries.json has them
/** The kernel's PlanPlace fits this shape. A radius place is one whose radiusKm is a number. */
export function needsEuropeanNames(places: readonly { country: string; radiusKm: number | null }[]): boolean;

// P/names.ts
export interface Names { payor: string | null; beneficiary: string | null }
export type NamesState = 'same' | 'missing' | 'other' | 'half';
export function namesState(stands: Names, wanted: { payor: string; beneficiary: string } | null): NamesState;
export function judgeNames(given: { origin: 'managed' | 'connected'; legalName: string | null; payerName: string | null }, stands: Names):
  { keep: true } | { set: { payor: string; beneficiary: string } } | { refuse: 'dsa_name_missing' | 'our_name_missing' | 'dsa_name_too_long' | 'dsa_unclear' };

// P/fresh.ts: a reading may be acted on for less than 60 seconds; both are UTC instants (StepDone.at, ctx.now)
export function isFresh(readAt: string, now: string): boolean;

// P/person.ts
export type PersonNeed = 'legal_name' | 'our_name' | 'verify_advertiser' | 'page_access';
export function personFor(code: string, at: { operation: string; origin: 'managed' | 'connected' }):
  { who: 'tenant' | 'staff'; need: PersonNeed; then: 'fail' | 'wait' } | null;
```

**Settled**

- No name in any error, log or thrown text of these files: only codes.
- `person.ts` compares the numbers as S01b settled it: 10 and 200 to 299 before the slash, the long ones on either side. It is asked only for errors that were not applied; that is the core's rule
  (Q41.1519, 3) and is not checked here.
- **Later wiring.** S08 writes `P/errors.ts`: `onError` calls `personFor` and adds `kind: 'person'` and `holds: 'change'`. S09b calls `needsEuropeanNames` with `facts.campaign.targeting.places` and
  `judgeNames` with `facts.account.origin` and `facts.advertiser`. `isFresh` serves the reading of the names (S09b) and of the account's limit (S10). None of the files changes then.
- The answer for a country the lists do not know is `false`: the plan's check allows only two capital letters.

## Done when

- `countries.test.ts`: both sets equal `countries.json`; every country alone, as a country and as a radius; mixed lists; `EUROPE` equals the 34 codes in the wire's note of `createAdGroup` (`WIRE_NOTES`)
- `names.test.ts`: every case of `names.json`; `isFresh` at 59,999 and 60,000 ms, for a reading from the future (not fresh) and an instant nobody can read (throws); spaces around a name; no input makes `judgeNames` return one name without the other (300 generated)
- `person.test.ts`: every row of `errors.json` gives its `person`; every code of the wire's fixtures that has no row in the table of Q41.1553, 4 gives null
- `node autobuild/steps/tadf2-checks.mjs tests` with the three test files (full paths) and `T` pass
- `node autobuild/steps/tadf2-checks.mjs free`, `untouched`, `types`, `scope TADF2S04c` pass
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0; the full `pnpm verify` ended with exit 0
- the report has `Verify: exit 0`, `Rule 14:`, `Provides:`

## Out of scope

- `raising.ts`, `live.json`, `onError` itself (S08); requests (S09b).
