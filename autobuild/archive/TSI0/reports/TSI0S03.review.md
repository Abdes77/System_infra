# Review of TSI0S03

Problems found and fixed:

1. **Medium, correctness (`src/content.ts`).** `checkContent` could hang. A long list of holes inside an unknown part (`{ more: { a: <list of 2^27 holes> } }`) was walked place by place by `JSON.stringify`, because a hole counted as no byte (still running when stopped after 60 s). A list of 2^30 holes there was not named `too_large`. Now a list counts at least one byte for each place and stops the walk at once; the separate look at declared parts (`huge`) was no longer needed and is gone. Test: "looks at the size of a long list of holes and of what stands behind a BigInt".
2. **Low, correctness (`src/content.ts`).** A `BigInt` ended the measuring, so a huge text behind it was not named `too_large` ("answers all problems"). Same test.
3. **Low, brief (`src/currencies.ts`).** `XAD` was missing: ISO 4217 amendment 179, May 2025. A piece in the random test covers it.
4. **Low, brief (`src/text.ts`).** Texts that should be refused and passed: `xmailto:anna`, `08−12 34 56` with the minus sign U+2212, and amounts whose number begins with its sign (`€-20`, `EUR -5`). All four are pieces of the random test now. Still linear.
5. **Low, brief (`src/define.ts`).** The message for a definition that is nested too deeply (or holds itself) did not name the automation. Test added.
6. **Low, tests (`test/content.test.ts`).** The random test always put blanks around the forbidden piece. Pieces of `email`, `placeholder`, `markup`, `invisible` and `direction` now go in without blanks, so also inside words and placeholders.
7. **Unrecorded choice.** `tel:` at the end of a longer word ("Hotel: ...") is no link, although the table says any `tel:`. Kept, because ordinary instructions must pass; written in `docs/DECISIONS.md` with the choices of 3 and 4, and in the test of ordinary instructions.

Not changed, for later steps (they follow from the rule table, not from a fault in the code):

- Some ISO codes are English words, so "ALL 5 rules", "TOP 3" and "TRY 2 times" in capitals are refused as `money`; "8.00 - 17.00" is refused as `phone` (seven digits). The table and `contents.json` ask for this. Whoever moves a prompt into a version must write around it.
- Checked against a real prompt (`packages/server/src/inbox/ai/prompt/core/reply-v1.ts`), line by line, tool names left aside: only `markup` is found (`<playbook>`, `<business>`, `<next_message/>` and the like). Those lines cannot stand in a text part as they are.
- Amounts written "kr. 500", "500:-" and "500,- kr" pass: the sign is not beside the number as the table defines it.

Checked without a finding: `mayAct` (odd facts, odd staff values, missing members, order of kinds), `defineAutomation` (a `never` with a staff value, with both kinds of value, or without `why`; doubled limits; figures), `differences`, both forms of each text, list items, 23 repeated patterns of 8,000 characters (slowest 35 ms, a letter whose NFKC form is 18 times as long).

Commands, run after the last change:

- `node autobuild/steps/tsi0-checks.mjs tests cases/define.run cases/content.run cases/limits.run define content limits pure surface`: 8 files, 333 tests passed, `tsi0 tests ok`. Slowest `it` of the three step tests: 58 ms.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- The full `pnpm verify` was not run: the brief forbids it in this step.

No case file and no frozen contract file was changed. No file was copied from elsewhere.
