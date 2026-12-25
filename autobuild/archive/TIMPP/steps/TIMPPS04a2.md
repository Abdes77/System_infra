# TIMPPS04a2 · The new fields; fixture exports: HubSpot in Swedish, Pipedrive

## Outcome

The rule "every column the notes know is named and has a field or a reason" (TIMPP-DETAILS B4) reaches the frame of TIMPPS04a1: the longer list of new fields, a mark for the customer's own columns, and `hubspot-en` corrected to it. Then two more exports: the same system in another language, and one whose headers
carry the object's name. (Q40.45)

## Read

- `autobuild/steps/TIMPP-DETAILS.md` A, B4, B6, D, E, G; `hubspot` and `pipedrive`, `newFields` and `newReferences` in `autobuild/steps/timpp-noted.json`; the head of `timpp-noted.ts`
- `templates/crm/intake/fixtures/types.ts`, `index.ts`, `make/frame.ts` (`draft`, `blank`, `unreadable`, `recordTable`, `otherTable`, `csv`), `make/hubspot.ts`, `make/people.ts`; `tools/seed/crm-new-fields.ts`, `crm-exports.test.ts`, `crm-exports-run.test.ts`; `templates/crm/intake/README.md`
- `docs/design/part-40-vendors/hubspot.md` 2.2, 2.3; `docs/design/part-40-vendors/pipedrive.md` "The files", "Column headers", "What an export leaves out", 5

## Owns

- tools/seed/crm-new-fields.ts; tools/seed/crm-exports.test.ts (only the two rules named below)
- templates/crm/intake/fixtures/types.ts (the member `own` and the comment on `to`), make/hubspot.ts, make/pipedrive.ts, expected/hubspot-en.jsonl (written by the script), the folders of both new exports under files/ and expected/, lines in index.ts; added people in make/people.ts (nothing written before may change)
- templates/crm/intake/README.md section "Fixtures" (added lines, and what is no longer true there); docs/DECISIONS.md (added lines)

## Do not change

- `fixtures/files/hubspot-en/` (its files stay byte for byte the same), every other file of `tools/**`, `packages/**`, the list and its checker in `autobuild/steps`. A rule of a test that cannot hold here: TIMPP-DETAILS A "A wrong fixture or test".

## Interfaces

- **The new fields:** `NEW_FIELDS` equals `newFields` of the list; new beside it `NEW_REFERENCES: Record<string, Record<string, string>>` equals `newReferences` (type key -> field key -> the type it points at).
- **`crm-exports.test.ts`**, two rules and nothing else: the type a new reference points at comes from `NEW_REFERENCES` (today: "the key of the type it points at"); a column marked `own` has `to: null`, with one more `broken:` case. No other rule and no count changes.
- **`hubspot-en`** gets the `to` of the list for the columns that were left to the rules (`Lead status`, `Annual revenue`, `Description`, `Deal type`, and `status` beside `done` for `Task status`), with expected values written from the same invented facts as the cells; `Loyalty card no` is `own`. Of `expected/hubspot-en.jsonl` only values and issues
  of these keys are added; every other one stays.
- `hubspot-sv` (contacts, companies, deals, leads, tasks) uses the Swedish headers of the list; where it has none, the English one stays (labels of both languages occur together), or a Swedish one you know, marked `memory`. It has the columns `hubspot-en` lacks: `Employee range`, `Stängningsdatum`, the table of leads. Dates
  `YYYY-MM-DD HH:mm` in one column, a day without a time in another; amounts in SEK.
- `pipedrive-en`: people, organizations, deals, activities, notes. `Deal - Stage` and `Deal - Status`: sales won and lost at several stages (expected `stage`: `won` or `lost`), open ones with the stage's word, equal labels to the template's option, own stages as new options **without** the status in them. The `Deal - Status` column has `to: ['stage']`, like `Deal - Stage`. A
  person whose organisation's name two organisations share: say in the README what the plan can give. `Person - Name` holds the whole name (`name_part`). Headers of activities and notes come from memory: list them in the README; each gets a field or a reason of B4 too.
- Dates in another form than HubSpot's.

## Done when

- typecheck, lint and check pass (`node tools/verify.mjs --only …`); no full verify in this step (`pnpm verify` runs in a later step and must then exit 0)
- `pnpm exec tsx autobuild/steps/timpp-noted.ts fixtures hubspot pipedrive` exits 0
- `crm-exports.test.ts` passes with its five titles for `hubspot-en`, `hubspot-sv` and `pipedrive-en` and at least 20 `broken:`; `crm-exports-score.test.ts` unchanged
- `crm-exports-run.test.ts` passes unchanged with `1a read:` for all three: the real reader gives the generator's tables
- the README names every header that came from memory; all written files together stay under 2 MB; the files of `hubspot-en` are byte for byte the same, and no expected value it had is changed

## Out of scope

- Profiles (TIMPPS05); Pipedrive's leads and products.
