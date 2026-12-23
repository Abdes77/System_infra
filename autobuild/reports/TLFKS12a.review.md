# TLFKS12a: review

The structure, the order of the problems, the quote rule and the language check are right, and the tests assert real results. Probing `claimProblems` with about 130 short letters found the faults below. All are fixed in `packages/finder/src/internal/letter-claims.ts` and `src/data/claim-words.json`; unless a point says otherwise, `test/letter-claims-run.ts` has a case for it.

## Found and fixed

Serious (a letter without a source passed):

1. `a3`, `a4`, `m2` were allowed as two tokens, so "a 3 year promise" and "Elle a 3 employés" gave nothing. They now count only when written in one piece.
2. `som alltid` was allowed as "as always", but it also means "who always" in Swedish and Norwegian and hid that promise. `free to` hid "free to all shops". Both are gone, and so is `free from`; `you are free to` and `we are free to` are allowed.
3. A unit went to the number before it even when the next one stood closer: a fact `Vans: 20 / EUR 45` on two lines held "EUR 20" and not "€45"; `in 2024 €45` held "45 customers".
4. Amounts read as plain numbers, which a fact about customers could hold: `5 mill. kr`, `5 mrd kr`, Finnish `45 e`, `99 öre`, `pence` (no test for this one), currency signs outside the list (`₺50`), and `pct`.
5. Digits of other scripts and the Norwegian `ettusen` were not seen; `2½` was read as 21.
6. `1st`, `1:a`, `1er` were held by any fact with a 1. They are now the claim "first".
7. Missing common forms: `världsledande`, `branschledande`, `verdensledende`, `bransjeledende`, `gratisbesök` and its like, `ilmaiskäynti`, `livstidsgaranti`, `testvinnare`, Finnish `sadat` and `tuhannet`, French `vingtaine` and its like. Only some of these have a test case.

Medium:

8. "a $50 visit" was read as Australian dollars, so a good letter was refused beside the fact "$50".
9. One word of 30,000 letters (`hundra` repeated) ran for more than a minute. It now takes under 0.1 s.

## Checks

Run one after another on the final tree:

- `node packages/finder/test/gate.mjs purity surface internal internal.node letter-claims letter-claims.node`: `gate ok`, exit 0
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each (lint failed once on the format of a line of this review; formatted, then all were run again)

Also checked: `GOOD_LETTERS` have subjects of 24 to 34 characters and 51 to 72 words, one link each. No file was copied from elsewhere, no dependency added, no frozen file changed.

## Left as it is

- The step is now 932 changed lines with its report and decisions, over the guide of about 770; the added lines are mostly test cases.
- A currency in brackets (`45 (EUR)`) is not joined to its number, so the 45 counts as a plain number and a fact with a plain 45 holds it.
- "free from streaks" is refused as a price; the letter is then written again.
- The limits the builder names (`1,200` is always 1200, a denial in a fact holds the claim word) still hold.

Decisions (already in docs/DECISIONS.md):

- TLFKS12a: (review) a phrase that allows holds only where it can mean nothing else: `som alltid` ("who always" in Swedish and Norwegian), `free to` and `free from` no longer hide a claim, `you are free to` does. A unit between two numbers belongs to the closer one (`in 2024 €45`). A currency sign that is not in the list is a currency of its own, and digits of other scripts are held by no source.
