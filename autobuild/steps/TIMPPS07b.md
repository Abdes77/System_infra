# TIMPPS07b · The vCard address book

**Waits for: TIMPRS05 (vCard in `readSource` of `packages/intake-files`), with TIMPRS03ba and TIMPRS04 before it, merged into this branch by the orchestrator.** The orchestrator may merge heads of TIMPK and TIMPR that are further along than this. If `readSource` still answers `unknown_format` for a vCard: `STATUS: BLOCKED`. Never merge, never write a reader.

## Outcome

A `.vcf` file from a phone, Google or Outlook is recognised and mapped like the other address books. (Q40.43, Q40.45)

## Read

- `autobuild/SPEC.md` Q40.43; `autobuild/steps/TIMPP-DETAILS.md` A, B, D, E; `docs/design/part-40.md` 14.2 (the table `cards`)
- `docs/design/part-40-vendors/apple-icloud-contacts.md` 5; `google-contacts.md` 2.8; `outlook-contacts.md` 2.5; `autobuild/reports/TIMPPS09a.md` (what it says of vCard)
- the vCard reader in `packages/intake-files/src/`; `templates/crm/intake/profiles/google-contacts.json`; `tools/seed/crm-exports.test.ts`, `crm-profiles.test.ts`

## Owns

- templates/crm/intake/profiles/vcard.json; fixtures/make/vcard.ts, fixtures/files/vcard/, fixtures/expected/vcard.jsonl, one line in fixtures/index.ts, added people in fixtures/make/people.ts; README.md section `## vcard` and lines in "Fixtures"
- tools/seed/crm-exports.test.ts (one added test); packages/intake/test/surface.test.ts only as TIMPP-DETAILS A allows; docs/DECISIONS.md (added lines)

## Do not change

- The other fixtures and profiles, every other file of `packages/**` and `tools/**`. No existing test is loosened.

## Interfaces

- Export `vcard`: one file `contacts.vcf` with at least 40 cards: versions 2.1, 3.0 and 4.0 as the notes describe them (quoted-printable and a charset in 2.1), folded lines, several e-mails and phones, an organisation without a person (`missingRequired`), a card with one name, a note with line breaks, a birthday with and without a year.
- The profile `vcard`: one table `cards`; required are a few of the reader's own column names (all its columns are always there). `first_name`, `last_name`, `email_1`, `phone_1`, `title` → the template's fields; `organisation` → `company_name`; the address parts joined → `address`; `note` → `notes`; `url` → `website`; `email_2`, `email_3`, `phone_2`, `phone_3` → the fields of those names; `birthday`:
  `private`; `full_name`: `duplicate`; the phone types: left out of the profile. `uid` is `sourceId` only if every card of real exports has one: decide and say why; else `system`.
- `crm-exports.test.ts` gets the title `read: vcard`: `readSource` on the file gives exactly the generator's table (names, columns, cells).

**Report:** as TIMPPS05 (`## Column names`, the sentence, `Limits:`, `Fixture findings:`).

## Done when

- `pnpm verify` exits 0 (TIMPP-DETAILS A; the report has `Verify: exit 0`)
- `crm-exports.test.ts` passes with its five titles for `vcard` and `read: vcard`; `crm-profiles.test.ts` unchanged with `static:`, `readme:`, `apart:`, `subset:`, `recognise:` and `columns:` for `vcard`, and everything before
- at most three rounds of repair, then `STATUS: BLOCKED` with the misses by cause

## Out of scope

- Making companies out of cards without a person; pictures; groups.
