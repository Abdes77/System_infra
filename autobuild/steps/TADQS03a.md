# TADQS03a · [free] The facts

- Requirement: Q41.2303. Needs TADQS01.

## Outcome

One pure function turns Google's answer for a location into exactly the facts we may keep.

## Read

- `autobuild/steps/TADQ-common.md`, sections 1 to 3; in section 3 the table "Fact / Google's member / Rule" and the lines under it are the whole specification
- `cases/cases.ts`, `cases/profiles.json` and `cases/answers.json` in `T`
- `packages/ads-wire-linkedin/src/names.ts` (`fitName`: the cutting loop)

## Owns

- `packages/server/src/advertising/business-profile/facts.ts`
- `packages/server/test/advertising/business-profile/facts.test.ts`

## Do not change

- `packages/server/test/advertising/business-profile/cases/**`: the cases are the specification of this step. A wrong one: TADQ-common, rule 9

## Interfaces and what is settled

- `interface BusinessProfileFacts` as in TADQ-common; `readLocation(body: unknown): { id: string; verified: boolean; closed: boolean; facts: BusinessProfileFacts }`. What must be refused throws `RangeError` with a code, never with a
  text of the answer; TADQS03b makes it `ConnectorInputError`.
- `cleanText(value: unknown, max: number): string | null` is exported: TADQS03b cleans the titles and cities of candidates with it.
- It imports nothing of the server, the database or the connectors: the registry that server-admin loads will import it.

## Done when

- `facts.test.ts` runs every profile case, its id as `[<id>]` in the title of the test
- rules without a case, each with a test of its own: U+0085, U+2028, U+2029 and U+00A0 between words; a cut that falls behind a space; a free service without a name; a service twice (kept twice); periods with 24:30, with 8:75 and without a `closeTime`; a website with
  a space inside and one with spaces around it
- also shown: no price, name of a person, coordinate, place id, label or store code of the full answer stands in what comes out; an answer of 1 MB is read in one go without a pattern that slows down with its length; a value such as `__proto__` as a name does no harm
- `node autobuild/steps/tadq-checks.mjs tests TADQS03a packages/server/test/advertising/business-profile` exits 0
- `node autobuild/steps/tadq-checks.mjs scope TADQS03a` exits 0; the report has `Rule 14:` and `Provides:`
- typecheck, lint and check pass; the full run ends with exit 0 and its line is in the report

## Out of scope

- The connector and lists of locations (TADQS03b).
