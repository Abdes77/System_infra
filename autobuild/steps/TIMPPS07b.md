# TIMPPS07b · The vCard address book

**Waits for: TIMPRS05 (vCard in `readSource` of `packages/intake-files`), merged into this branch by the orchestrator.** Everything else it needs is in the tree. The orchestrator may merge heads of TIMPK and TIMPR that are further along than this. If `readSource` still answers `unknown_format` for a vCard: `STATUS: BLOCKED`. Never merge, never write a reader.

## Outcome

A `.vcf` file from a phone, Google or Outlook is recognised and mapped like the other address books. (Q40.43, Q40.45)

## Read

- `autobuild/SPEC.md` Q40.43; `autobuild/steps/TIMPP-DETAILS.md` A, B, D, E, G; `vcard` in `autobuild/steps/timpp-noted.json`; `docs/design/part-40.md` 14.2 (the table `cards`)
- `docs/design/part-40-vendors/apple-icloud-contacts.md` 5; `google-contacts.md` 2.8; `outlook-contacts.md` 2.5; `autobuild/reports/TIMPPS09a.md` (what it says of vCard)
- the vCard reader in `packages/intake-files/src/`; `templates/crm/intake/profiles/google-contacts.json`; `templates/crm/intake/fixtures/make/frame.ts`; `tools/seed/crm-exports.test.ts`, `crm-profiles.test.ts`, `crm-exports-run.test.ts`

## Owns

- templates/crm/intake/profiles/vcard.json; fixtures/make/vcard.ts, fixtures/files/vcard/, fixtures/expected/vcard.jsonl, one line in fixtures/index.ts, added people in fixtures/make/people.ts; README.md section `## vcard` and lines in "Fixtures"
- packages/intake/test/surface.test.ts only as TIMPP-DETAILS A allows; docs/DECISIONS.md (added lines)

## Do not change

- The other fixtures and profiles, every other file of `packages/**`, `tools/**`, `autobuild/steps/timpp-noted.*` (TIMPP-DETAILS A "A wrong fixture or test" and "A fault in `profile-plan.ts`"). No existing test is loosened.

## Interfaces

- Export `vcard`: one file `contacts.vcf` with at least 40 cards: versions 2.1, 3.0 and 4.0 as the notes describe them (quoted-printable and a charset in 2.1), folded lines, several e-mails and phones, an organisation without a person (`missingRequired`), a card with one name, a note with line breaks, a birthday with and without a year.
- The profile `vcard`: one table `cards`; required are a few of the reader's own column names (all its columns are always there). `first_name`, `last_name`, `email_1`, `phone_1`, `title` → the template's fields; `organisation` → `company_name`; the address parts joined → `address`; `note` → `notes`; `url` → `website`; `email_2`, `email_3`, `phone_2`, `phone_3` → the fields of those names; `birthday`:
  `private`; `full_name`: `duplicate`; the phone types joined → `phone_labels`: the profile names every column of the reader. If the merged reader has another column than the list (`categories`, `department`), name it too, with a field or a reason, and say so in the report. No column is marked `own`: the reader's columns are fixed. `uid` is `sourceId` only if every card of real exports has one: decide and say why; else `system`.
- `1a read: vcard` of `crm-exports-run.test.ts` (it comes by itself with the export) proves that `readSource` gives exactly the generator's table (names, columns, cells). Take the cells from the invented person and the notes, never from the reader's answer.

**Report:** as TIMPPS05 (`## Column names`, the sentence, `KIMP1a:` for `vcard`, `Limits:`, `Fixture findings:`).

## Done when

- `pnpm verify` exits 0 (TIMPP-DETAILS A; the report has `Verify: exit 0`; it also covers TIMPPS09a)
- `pnpm exec tsx autobuild/steps/timpp-noted.ts fixtures vcard` and `… profiles vcard` exit 0
- `crm-exports.test.ts` passes unchanged with its five titles for `vcard`; `crm-exports-run.test.ts` unchanged with `1a read:`, `1a recognised:`, `1a rows:`, `1a columns:`, `1a plan:` and `left out:` for `vcard`; `crm-profiles.test.ts` unchanged with `static:`, `readme:`, `named:`, `apart:`, `subset:`, `recognise:` and `columns:` for `vcard`, and everything before
- at most three rounds of repair, then `STATUS: BLOCKED` with the misses by cause

## Out of scope

- Making companies out of cards without a person; pictures; groups.
