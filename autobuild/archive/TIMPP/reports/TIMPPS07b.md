STATUS: DONE

# TIMPPS07b: the vCard address book

A `.vcf` file is recognised by the profile `vcard` and its 23 fixed columns are mapped or left out with a reason. No reader was written and nothing was merged.

Built: `templates/crm/intake/profiles/vcard.json`, `fixtures/make/vcard.ts`, `fixtures/files/vcard/contacts.vcf` (46 cards, versions 2.1, 3.0 and 4.0), `fixtures/expected/vcard.jsonl`, one entry in `fixtures/index.ts`, the README sections `## vcard` and `### vcard` under "Fixtures", three lines in `docs/DECISIONS.md`.

## Done when

Verify: exit 0
Verify time: 1516 s

(`pnpm verify`, in the background; last lines `verify: ok in 1515.7 s`, `exit 0`. Nothing was changed after it but this report.)

- `pnpm exec tsx autobuild/steps/timpp-noted.ts fixtures vcard`: exit 0, `fixtures vcard: every noted column is there`.
- `pnpm exec tsx autobuild/steps/timpp-noted.ts profiles vcard`: exit 0; also with all eight systems, exit 0.
- `crm-exports.test.ts`, unchanged: `rows:`, `links:`, `expected:`, `safe:`, `same bytes: vcard` pass.
- `crm-exports-run.test.ts`, unchanged: `1a read:`, `1a recognised:`, `1a rows:`, `1a columns:`, `1a plan:`, `left out: vcard` pass.
- `crm-profiles.test.ts`, unchanged: `static:`, `readme:`, `owner:`, `named:`, `apart:`, `subset:`, `recognise:`, `columns:` (and `links:`) `vcard` pass.
- The step's first check (the three test files with every title counted): `327 tests, every label counted`, exit 0. The typecheck of the track's files, the 2 MB limit and the surface test check: exit 0.
- Rounds of repair: none. The checks passed on the first run; a later change of the fixture (birthdays with and without a year spread over all versions) passed them again.

## `uid`

It is `none: system`, not `sourceId`. Not every card of a real export has one: Google writes none (`google-contacts.md` 2.8, marked [M]) and the two real Apple files of the note have none (`apple-icloud-contacts.md` 2).

## Column names

No real export file was available. A vCard has no header row: the names are those of the merged reader, which are exactly the list of design 14.2. It has no `categories` and no `department` column, so none is named. No name comes from memory.

| Table | Column | From the notes (section) | From memory |
| --- | --- | --- | --- |
| vcard cards | `full_name` | the reader's column, `part-40.md` 14.2 | |
| vcard cards | `first_name` | the reader's column, `part-40.md` 14.2 | |
| vcard cards | `last_name` | the reader's column, `part-40.md` 14.2 | |
| vcard cards | `organisation` | the reader's column, `part-40.md` 14.2 | |
| vcard cards | `title` | the reader's column, `part-40.md` 14.2 | |
| vcard cards | `email_1` | the reader's column, `part-40.md` 14.2 | |
| vcard cards | `email_2` | the reader's column, `part-40.md` 14.2 | |
| vcard cards | `email_3` | the reader's column, `part-40.md` 14.2 | |
| vcard cards | `phone_1` | the reader's column, `part-40.md` 14.2 | |
| vcard cards | `phone_2` | the reader's column, `part-40.md` 14.2 | |
| vcard cards | `phone_3` | the reader's column, `part-40.md` 14.2 | |
| vcard cards | `phone_1_type` | the reader's column, `part-40.md` 14.2 | |
| vcard cards | `phone_2_type` | the reader's column, `part-40.md` 14.2 | |
| vcard cards | `phone_3_type` | the reader's column, `part-40.md` 14.2 | |
| vcard cards | `street` | the reader's column, `part-40.md` 14.2 | |
| vcard cards | `city` | the reader's column, `part-40.md` 14.2 | |
| vcard cards | `region` | the reader's column, `part-40.md` 14.2 | |
| vcard cards | `postal_code` | the reader's column, `part-40.md` 14.2 | |
| vcard cards | `country` | the reader's column, `part-40.md` 14.2 | |
| vcard cards | `url` | the reader's column, `part-40.md` 14.2 | |
| vcard cards | `birthday` | the reader's column, `part-40.md` 14.2 | |
| vcard cards | `note` | the reader's column, `part-40.md` 14.2 | |
| vcard cards | `uid` | the reader's column, `part-40.md` 14.2 | |

KIMP1a: (`pnpm exec tsx tools/kpi/crm-exports.ts --print`)

    vcard: recognised 100 % (1 of 1), wrong 0, rows 100 % (46 of 46), columns 100 % (20 of 20): met
      limits: none
      missing required: 3 rows (last_name 3)
    all: recognised 100 % (40 of 40), wrong 0, rows 100 % (1537 of 1537), columns 100 % (926 of 926): met
    unread: none
    no profile: none

Limits:

- missing-required: a card without a last name (a company alone, or a given name alone) is refused by the store.
- What the reader's fixed columns do not hold is not imported: categories, department, labels of e-mails and addresses, photos, a fourth e-mail or telephone, a further address, a middle name. `apple-icloud-contacts.md` 5.2 and `google-contacts.md` 2.8 name the gap; it is the reader's and the design's, not the profile's.

Fixture findings: none.

Deviations:

- No person was added to `fixtures/make/people.ts`: the cards are the shared address book of the other address book exports.
- `packages/intake/test/surface.test.ts` was not changed.
- The note of 3.0 "Apple" cards has a birthday without a year as `--MMDD`, not Apple's special form with an omitted year (not described in the notes' section used here); the cell is what the reader gives for `--MMDD`.

Existing code: the reader of `@erp/intake-files` and the shared fixture helpers are used; nothing generic was written that would have needed a search.

Skipped: none. No screen was built.
