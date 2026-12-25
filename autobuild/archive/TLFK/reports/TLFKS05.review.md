# TLFKS05 review

Five problems found, all of them a wrong `legal_person`, which would let an unlawful letter through. All are fixed in the working tree with a test each. `addressKindOf` and its list needed no change.

## Problems and changes

| # | How serious | Problem | Change |
|---|---|---|---|
| 1 | high | `Eksempel AS under stiftelse` (Norwegian for "being formed") was a legal person, because its last word is also "foundation". The same for `SARL Exemple en formation`, `AB Exempel under bildning` and `Oy Esimerkki, perustettava`, by the ending at the start. Before registration there is no legal person. | These phrases stand on the `nobody` list of NO, FR, SE and FI: no vote |
| 2 | high | Every Swedish number with a third digit of 2 or higher and a right check digit was a legal person. Simple partnerships (`enkla bolag`), which are only their partners, get such numbers too. Ten digits of a telephone number (`08…`) also passed one time in ten. | Only numbers that begin with 2, 5, 7, 8 or 9 vote for a legal person; 0, 1, 3, 4 and 6 give no vote. A personal number is still a sole trader |
| 3 | medium | `Kim Example T / A Works Ltd` (spaces) and `T/As` were not read as `T/A` | Spaces around a stroke between two single letters are closed; `t/as` is on the list |
| 4 | medium | `Kim Example, sole trader, Works Ltd`, `Kim Exempel Enskild firma AB` and `Kim Eksempel ENK AS` were legal persons (the builder named this case for the reviewer) | Beside the ending of a legal person, words for a sole trader in the middle count as a contradiction: `unknown`, also with a legal person's number or register code. Not for `EI`, an ordinary word |
| 5 | low | `Kim Eksempel, BA` was a legal person in Norway: `BA` is also a degree | `BA` is off the list of names; the register's code `BA` still counts. The builder's test name `Eksempel BA` was therefore taken out |

Files: `packages/finder/src/form.ts`, `packages/finder/src/data/legal-forms.json`, `packages/finder/test/form-run.ts`, and three lines in `docs/DECISIONS.md`.

## Deviations from the brief

- Number 2 is stricter than the brief and Q39.104 ("third digit 2 or higher: legal person"). Source read: Skatteverket, SKV 709 edition 8 (2006), at docs.swedenconnect.se: numbers are also given to `enkla bolag`, `partrederier` and branches, and "Man kan således inte utläsa den juridiska formen av enbart organisationsnumret" (the form cannot be read from the number alone). SKV 709 does not say what each first digit means. That comes from Swedish Wikipedia and spiris.se, which differ on 6 (`samfällighet` / `enkelt bolag`) and agree that 9 is HB and KB.
- Number 4 goes beyond "at the end or the start", only in the direction that closes.

## Left as it is, for the calling session

- By SKV 709 no Swedish number proves the form. The lawyer who approves Sweden should be told that a number alone counts as proof here for the groups 2, 5, 7, 8 and 9.
- A twelve-digit number beginning with `19` or `20` with a third digit of 2 or higher still counts as a legal person, as the brief says.
- Rare names still give a false `legal_person`: a surname `Earl` at the end in France, `Sci Fi …` at the start in France, `T.A.` or `T/A-Works` for `T/A` in Britain.
- `conseil en formation` (training) in a French name now gives `unknown`: a few good firms are lost, none is approached wrongly.
- The endings the builder marked "not read" were not checked against the law here either.

## Checked without a finding

- Folding and splitting of names, endings of other countries, `Object.hasOwn` on country and register code, no number in any output or error.
- Address: exact match, one `@`, no `+` or dots removed, shared hosts, broken addresses, null site; the words of the list name no person or closed function. A subdomain of the site is general, as `sameOwnDomain` has it.
- No frozen file changed, no file copied, no dependency added.

## Commands, after the changes

- `node packages/finder/test/gate.mjs purity surface internal internal.node form form.node address address.node`: `gate ok`, exit 0
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each

`pnpm verify` and `pnpm test:e2e` were not run, as the brief says. Code, data and tests together: 653 lines.

Decisions:
- TLFKS05: (review) a Swedish number says a legal person only when it begins with 2, 5, 7, 8 or 9, stricter than the brief's third digit alone: Skatteverket (SKV 709) gives such numbers to simple partnerships too (group 6) and says that the number alone does not show the form. Groups 1 (estates) and 3 (from abroad), 0 and 4 give no vote.
- TLFKS05: (review) a firm that is still being formed gives no vote (`under stiftelse`, `under bildning`, `perustettava`, `en formation`): there is no legal person before the registration. Words for a sole trader in the middle of a name contradict the ending of a legal person.
- TLFKS05: (review) `BA` at the end of a name in Norway gives no vote, as it is also a degree (`Kim Eksempel, BA`); the register's code `BA` still counts. This replaces what the line above says of `BA`.
