# TADFS11 review: Results

## Problems found

1. **Medium, fixed.** `src/hash.ts`, `withoutContacts`: up to three signs were allowed between two digits. A number written
   `+49 (030) - 12 34 56`, repeated by Meta in an error, came through in full in `message` and `field`. Now up to five signs.
   Test: `test/hash.test.ts`, "withoutContacts".
2. **Low, fixed.** `src/hash.ts`, `holdsPhone`: with an extension or a second number in the phone field (`+1 202 555 0143 ext. 9`), only
   all digits together were looked for, so a key `won:12025550143` went out plain. Now each number of the field counts.
   Test: `test/hash.test.ts`, "holdsPhone" (three rows).
3. **Low, fixed.** `src/hash.ts`, `hashPhone`: digits of a script that is not read were dropped and the rest hashed: `+` with 91 in
   Devanagari and then `98765 43210` became the hash of another number. Such a phone now counts as absent.
   Test: `test/hash.test.ts`, "digits of a further script".
4. **Low, fixed.** `src/results.ts`, `parse`: `[hidden]` can be longer than what it replaces, so a message could pass the 1,000
   characters of the contract. It is cut again. Test: `test/results.test.ts`, "the message keeps to 1,000 characters".

One line for 2 and 3 is at the end of `docs/DECISIONS.md`.

## Not changed, for later steps

- **Same `ctx.now` for `build` and `parse`.** With a later `now` in `parse`, a result near the age limit or just ahead of the clock
  changes sides, the count no longer fits and every sent result of the request becomes `unknown`. The wire cannot see this; TADFS12
  should say it in `WIRE_NOTES`, TADC must keep to it.
- **Currencies Meta's list lacks** (MAD, KZT, GEL and others with two digits) are refused as `bad_currency`, because `digitsOf` gives
  null for them, as its own step wants. A company that sells in one loses those results unless TADC sends them without value and currency.
- **`+44 (0)20 7946 0018`** is hashed with the 0 in brackets, as the requirement says "digits only"; Meta will not match that hash. The
  0 cannot simply go: Italian numbers keep it. TADC can hand over numbers in E.164 form.
- An extension is hashed with the number, for the same reason.

## Checked without a finding

- Own people with blanks, capitals, plus signs, Cyrillic, Arabic, Devanagari and Turkish letters, tried plain and in error text; the
  digits of their phones also in key, click id and lead id. Apart from 1 to 3 nothing plain came out. What is no valid address
  (`ana maria@example.com`) gets no hash; in an error its first word stays.
- One bad result against the others: every refusal is decided per result, `refusalOf` does not throw on broken text, time, value or
  lead id, and no refused result is in the body.
- Table, value, age, `fbc`, hashes and whole-request errors against Q41.726, the common file's points 11 and 12 and Meta's pages; HUF
  without decimals equals `packages/money`.
- `results-size:` builds the entry with every optional field and measures it: 1,038 bytes, 252 fit, 250 is right.
- Each tag's tests prove their sentence; no test weakened, no stub, nothing copied (no `THIRD_PARTY.md` row needed), no frozen contract
  file changed.

## Commands

- `pnpm test packages/ads-wire-meta`: 26 files, 1,591 tests passed
- `tadf-checks.mjs` `cases s11`, `open s11`, `fixtures all`, `scope TADFS11`, `drift TADFS11`, `package`: ok
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0
- No full `pnpm verify`: no code file outside `packages/ads-wire-meta` was changed (common file, "Reviewers").

Fixture corrections: none

Shared ground changed: none
