# TIMPPS07b review: the vCard address book

The profile `profiles/vcard.json` was right and is unchanged. The fixture and the README were corrected. No frozen contract file was changed by the step or by this review.

## Problems found and changed

1. **Medium: the README and the step report said a department is not imported.** It is: the reader joins the parts of `ORG` (settled in `docs/DECISIONS.md`, TIMPRS02a), so `ORG:Acme;Sales` gives `company_name` "Acme, Sales". No card of the fixture had a department, although the Apple and Google notes both describe it. The README now says what happens. Some 3.0 cards have a department, and Apple's others have the empty second part.
2. **Medium: birthdays without a year were not in the forms of the notes.** The brief asks for "versions as the notes describe them".
   - 2.1 had `BDAY:--0202`, but the note says 2.1 has no such form. Those are gone.
   - Apple cards had `--MMDD`. The note gives the year 1604 with `X-APPLE-OMIT-YEAR=1604` (`apple-icloud-contacts.md` 2.5 and 2.6), and Apple's cards now have that. The step report said the notes used here do not describe it; they do.
   - The cell of such a birthday is `1604-05-17`, the day as written. The column is `private` and never imported.
3. **Low: a company card had no `N` line.** The notes describe a card with no name parts in `N`, and `N` as required in 2.1 and 3.0. The two cards now have an empty `N`, and Apple's also has `X-ABShowAs:COMPANY`.
4. **Low: no 4.0 card had a `tel:` address**, a form the notes name. Two cards now have it, and their numbers come out in international form.

Files changed: `templates/crm/intake/fixtures/make/vcard.ts`, `fixtures/files/vcard/contacts.vcf` and `fixtures/expected/vcard.jsonl` (both written again by `write.ts`), `templates/crm/intake/README.md`, one line in `docs/DECISIONS.md`. The existing tests, unchanged, prove the new forms through the fixture (`1a read: vcard`, `1a rows: vcard`).

## Fault for the chain session

Not repaired: `packages/intake-files` is not this track's.

- **Input:** `URL:http\://www.acme.example`, the form of old Apple exports (`apple-icloud-contacts.md` 2.5: "Remove the backslash before `:`").
- **Answer of `readSource`:** the cell `http\://www.acme.example`. The transform then refuses it as `invalid_url`, and the contact comes without a website.
- **Expected:** `http://www.acme.example`. `unescaped` in `packages/intake-files/src/vcard.ts` does not know `\:`.

The README names this under `### cards`. The fixture has no such address.

## Open, for a later decision

- A department inside `company_name` keeps contacts of one company from having the same company name. Only a separate column of the reader would solve it (design 14.2 has none).

## Checked without a finding

- Every noted column is in the profile with the target of the list. `uid` as `system` is what the brief allows, and the reason given holds.
- Escapes, folding, quoted-printable and `CHARSET` of the generator against the notes; the expected values come from the invented person.
- Scope: nothing under `packages/**` or `tools/**` changed, and no test was changed or loosened. No copied files, so no row in `THIRD_PARTY.md`.

## Runs after the changes

- All checks of the step in `autobuild/plan.json`: exit 0 (`327 tests, every label counted`; `timpp-noted.ts` for `fixtures vcard` and for the profiles of all eight systems). One sentence of the README was reworded after them; `crm-profiles.test.ts` then passed again (142 tests).
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- KIMP1a for `vcard`: recognised 100 %, wrong 0, rows 46 of 46, columns 20 of 20; missing required 3 rows, as before.
- The full `pnpm verify` was not run: TIMPP-DETAILS A forbids it to the reviewer. The builder's full run is from before these changes; the next full run covers them.
