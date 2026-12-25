STATUS: DONE

The longer list of new fields and the new references (`tools/seed/crm-new-fields.ts`), the mark `own` for the customer's own columns, `hubspot-en` corrected to the list, and two more fixture exports: `hubspot-sv` and `pipedrive-en`.

## Done when

**typecheck, lint and check pass** (no full verify in this step, as the brief says):
- `node tools/verify.mjs --only typecheck`: `verify: ok in 0.7 s`, exit 0
- `node tools/verify.mjs --only lint`: `verify: ok in 4.7 s`, exit 0
- `node tools/verify.mjs --only check`: `verify: ok in 86.4 s`, exit 0. After this run one row number changed in `make/pipedrive.ts` and the files of `pipedrive-en` were written again; lint, the tests and the `tsc` below ran after that, `check` did not.
- The plan's `tsc -p .tmp/timpp-tsconfig.json`, which covers `tools/seed/crm-*` and `templates/crm/intake`: exit 0.

**`pnpm exec tsx autobuild/steps/timpp-noted.ts fixtures hubspot pipedrive`**: `fixtures hubspot pipedrive: every noted column is there`, exit 0. It prints one note, no fault: `Valuta is not in the list (from memory?)`.

**`crm-exports.test.ts` with its five titles for the three exports and 20 `broken:`; `crm-exports-score.test.ts` unchanged; `crm-exports-run.test.ts` unchanged with `1a read:` for all three**: the plan's command with the title counter gave `Tests  64 passed (64)`, `64 tests, every label counted`, exit 0.

**README, size, `hubspot-en`**:
- `templates/crm/intake/README.md` names every header from memory, with a table of what each header of activities and notes goes to.
- All written files together: 583,507 bytes.
- `diff -r` of `files/hubspot-en` before and after: no difference; `git status` shows none either.
- The plan's comparison of `expected/hubspot-en.jsonl` with the committed one (every earlier value and issue kept, same number of rows): exit 0.
- `write.ts` run twice gives the same `sha256sum` over all files.

## The exports

| Export | Tables (rows) |
| --- | --- |
| `hubspot-sv` | contacts 46, companies 44, deals 42, leads 41, tasks 41 |
| `pipedrive-en` | people 50, organizations 45, deals 42, activities 41, notes 42 |

Cells that cannot be read:
- `hubspot-sv`: contacts row 17 `email`, row 22 `phone`, row 25 `mobile_phone`; companies row 17 `employees`, row 26 `website`; deals row 16 `amount`, row 24 `expected_close`.
- `pipedrive-en`: people row 17 `email` (two addresses), row 22 `phone`; deals row 16 `amount`, row 24 `expected_close`.

Limits seen: `ids-joined` 2 rows in each HubSpot export, none in `pipedrive-en`. Rows with `missingRequired`: `hubspot-en` 8, `hubspot-sv` 10, `pipedrive-en` 8.

**Held against the real import once.** A throwaway profile, made from the `to` of the fixture columns and not kept, went through `runExport` and `score`: recognised, rows and columns were 100 % for all three exports (57, 66 and 47 columns), with no question about date order. That was before the one changed row named above. It shows that the plan format can give every expected value. It says nothing about whether real files have these headers.

## For the next steps

- TIMPPS05: the profile of HubSpot needs the alias `valuta` for the currency of deals (TIMPP-DETAILS D names it), marked `memory`. Pipedrive's activities and notes are not in `timpp-noted.json`; their columns, fields and reasons are in the README, section `pipedrive-en`. `Activity - Done` holds `Done` or `To do`. Labels in one cell are joined by a comma and a space.
- `make/frame.ts` now also has `columnsOf` (with `'own'`), `link`, `option`, `newOption` and `ownedBy`; `make/people.ts` has `createdAt`, `amountText`, `fullName` and `ZONE`.

## Fixture findings:

- **A name of one word has no row.** By TIMPP-DETAILS E it gives a first name, no last name and no issue. The rule in `crm-exports.test.ts` that a filled cell of a mapped column must have a value or an issue refuses such a row, and the brief allows no other change of rules. So `name_part` is proven for names of two to four words only.
- **`Activity - Due time` and `Activity - Location`** probably exist in an export of activities, but no field and none of the four reasons of B4 fits them. They are named in the README and stand in no fixture.
- `Activity - Duration` is given the reason `scale`: hours and minutes for every type, where `call_seconds` means the seconds of a call.

Deviations:
- `crm-exports.test.ts`: besides the two rules, the case `broken: a key that is no field` uses `star_sign` instead of `nickname`. The new list makes `nickname` a field of a contact, so the old case no longer damaged anything. The rule and the pattern it expects are otherwise the same.
- `make/frame.ts` is not under "Owns". Five small helpers were added there, four of them moved from `make/hubspot.ts`, because the second maker needs them too. Nothing in it was changed.
- `make/people.ts` got, beside added people and one organisation, the shared helpers named above. Nothing written before changed.

Rule 14: nothing was searched. The step adds invented data and its makers; no generic piece was written, no package added and nothing copied.

Skipped: none.
