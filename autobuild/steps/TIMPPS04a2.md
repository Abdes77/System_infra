# TIMPPS04a2 · Fixture exports: HubSpot in Swedish, Pipedrive

## Outcome

Two more exports in the frame of TIMPPS04a1: the same system in another language, and one whose headers carry the object's name. (Q40.45)

## Read

- `autobuild/steps/TIMPP-DETAILS.md` A, D, E; `templates/crm/intake/fixtures/types.ts`, `index.ts`, `make/hubspot.ts`, `make/people.ts`; `tools/seed/crm-exports.test.ts`; `templates/crm/intake/README.md`
- `docs/design/part-40-vendors/hubspot.md` 2.2, 2.3; `docs/design/part-40-vendors/pipedrive.md` "The files", "Column headers", "What an export leaves out", 5

## Owns

- templates/crm/intake/fixtures/make/hubspot.ts, make/pipedrive.ts, the folders of both exports under files/ and expected/, lines in index.ts; added people in make/people.ts (nothing written before may change)
- templates/crm/intake/README.md section "Fixtures" (added lines); docs/DECISIONS.md (added lines)

## Do not change

- The written files of `hubspot-en`, `types.ts`, `tools/**` (a rule of the test that cannot hold here: TIMPP-DETAILS A "A wrong fixture or test"); `packages/**`.

## Interfaces

- `hubspot-sv` (contacts, companies, deals, tasks) uses only Swedish headers the note names or that you mark `memory`; where neither exists, the English one stays (labels of both languages occur together). Dates `YYYY-MM-DD HH:mm` in one column, a day without a time in another; amounts in SEK.
- `pipedrive-en`: people, organizations, deals, activities, notes. `Deal - Stage` and `Deal - Status`: sales won and lost at several stages (expected `stage`: `won` or `lost`), open ones with the stage's word, equal labels to the template's option, own stages as new options **without** the status in them. The `Deal - Status` column has `to: ['stage']`, like `Deal - Stage`. A
  person whose organisation's name two organisations share: say in the README what the plan can give. Headers of activities and notes come from memory: list them in the README.
- Dates in another form than HubSpot's.

## Done when

- typecheck, lint and check pass (`node tools/verify.mjs --only …`); no full verify in this step (`pnpm verify` runs in a later step and must then exit 0)
- `crm-exports.test.ts` passes unchanged with its five titles for `hubspot-sv` and `pipedrive-en`, and `hubspot-en` as before
- the README names every header that came from memory; all written files together stay under 2 MB; the files of `hubspot-en` are byte for byte the same

## Out of scope

- Profiles (TIMPPS05); Pipedrive's leads and products.
