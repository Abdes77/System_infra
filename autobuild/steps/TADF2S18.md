# TADF2S18 · [after TADR] Review 1: can one tenant reach another

Brief to be corrected from TADF2S05a. A review: it reads and reports, it changes no code. It runs on Fable at high effort; while the account's weekly Fable usage is 70 % or more, on Opus at high effort, with one line in `autobuild/FABLE_OWED.md`, and is repeated on
Fable after the reset.

## Outcome

A written answer to one question: can one tenant reach another tenant's account, Page, object, name or lead through this binding? Each finding has the way to it, step by step.

## Read

- `autobuild/steps/TADF2-common.md`
- `node autobuild/steps/tadf2-checks.mjs req Q41.1509 Q41.1519.1 Q41.1519.10 Q41.1551.1 Q41.1552`
- `packages/server/src/advertising/platforms/meta/{steps,europe,pages,index,before-start,cap-steps,end-days,media}.ts`; `packages/ads-wire-meta/src/{dsa,instagram,by-country}.ts`; the sources of `advertiser` in `packages/server/src/advertising/core/facts.ts`
- `packages/server/test/advertising/platforms/meta/fields.json`, `cases/attacks.json`, `attacks-run.test.ts`; `packages/server/src/advertising/transport/reach.ts` against the requests of the wire
- **Not** the reports of the builders

## Owns

- `autobuild/FABLE_OWED.md`

## Done when

- the report has `Reviewed on:` (the model), `Read:` (file and commit), `Findings:` (each: how serious, file and line, the way to it, the test that would show it; or "none"), `Looked at and found sound:` (at least eight ways that were tried in thought)
- the questions are answered one by one: every id of `objectIds`; whose names reach `dsa_set`; a Page that serves two tenants; a list with a stranger's object; `fields` for a connected account; the extras that nothing calls; `readSpendByCountry` (whose money, and `breakdowns` at the door); two ids of one tenant in swapped places. When an entry was added to `reach.ts` for this track (S05a, point 12), this review reads it too
- `node autobuild/steps/tadf2-checks.mjs scope TADF2S18`, `untouched` and `T` pass

## Out of scope

- Repairs (S20). Money (S19).
