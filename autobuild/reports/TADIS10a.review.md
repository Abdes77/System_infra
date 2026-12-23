# TADIS10a: review

Changed after the full run: `packages/server/src/advertising/leads/page-time.ts`, `packages/server/test/advertising/leads/page-time.test.ts`, `docs/DECISIONS.md`. The full verify was not run on them; the next joined run covers them.

## Found and fixed

1. **High: a proof overtaken by a later round without the Page began a chain, and the next proof then signed the time across that round.** While the Page is missing, the state kept only the first round without it. Rounds of 08:00 and 08:40 lack the Page; a proof whose request left at 08:20 arrives after them; the old code began a chain at 08:20, and a proof of 10:00 went on with it. Leads of 08:20 to 10:00 in a confirmed form that is not ours were taken, although a complete list of 08:40 lacked the Page (Q41.1615: such a list is a gap). The builder's report names the late proof but says the harm is one instant; that holds only if another round without the Page comes before the next proof. Proofs are dated with the instant their request was sent (TADIS09a), so late ones are normal.
   Fix: while `chainFrom` is null, `chainUntil` holds the last complete round without the Page. The three members, and so the three planned columns, stay as they are.
2. **High, same cause: the same-instant case of the builder's report.** Page already missing, then a further round without it and a proof of one instant. Round first gave a chain of that instant; proof first gave none. "No other time is signed either way" was not right: the next proof within 48 hours went on with that chain. Now both orders leave the same state, sign nothing, and begin the 60 minutes again at that instant.
   What still depends on the order: a round given first, 60 minutes or more after the first one, has already answered `lost: true`. No function of one event at a time can take that back, and it signs no time.
3. **Low:** a state with `chainFrom` null, `chainUntil` set and nothing missing could never begin a chain again. It now begins one.

## Tests

- New: the overtaken proof; the same instant in both orders; 5,000 seeded histories in any order of arrival, where no chain begins at or before a round without the Page that was not itself overtaken.
- The slow reference now also gives `missingSince` and the last round, and all 5,000 histories are compared with it. Before, those of the same-instant case were left out whole; now only their `lost` is.
- Expected values changed: in the tests of `page-proof-3` and `page-proof-13`, `chainUntil` after a round without the Page is the instant of that round, not null. The frozen cases say "the chain has ended" and still hold (`chainFrom` null). The test of the one-instant chain is replaced by the two new ones, since that chain no longer exists.
- Against the old `page-time.ts` 6 of the 73 tests fail, among them the new ones.

## For TADIS09a

- Only `chainFrom` says whether there is a chain. `proofsOf` gives no connected proof while `chain_from` is null, whatever `chain_until` holds. This replaces the sentence "a chain that ended has `chainFrom` and `chainUntil` null" in the builder's report.
- `lookForPage` must store all three members after every round without the Page, not only the first.
- `giveUpPage` ends the chain by clearing all three.

## Checked, nothing to change

- `judgePageLead` against rules 2 to 6 of Q41.1615 and the 56 rows: order of the rules, both ends of the signed time, 10 minutes, 7 days, two proofs, staff only (`page-proof-153`).
- 48 hours exact and one second more; one sign-in that still lists the Page; a broken list; no sign-in; 59 minutes.
- An own form that is not read, with an own ad, outside the signed time is taken: rule 5 names marker and ad only, and the builder's decision line says so.
- No clock, database or import in the file; errors name members, never values. Nothing was copied, so `THIRD_PARTY.md` needs no row. No frozen contract file changed.

## Commands

- `pnpm test packages/server/test/advertising/leads/page-time.test.ts`: 73 passed.
- `tadi-checks.mjs free`, `attacks TADIS10a`, `scope TADIS10a`, `report TADIS10a 'Rule 14:' 'Provides:'`: ok.
- `tools/verify.mjs --only lint`, `--only check`, `--only typecheck`: exit 0. The first typecheck, run beside the other two, was killed for lack of memory (exit 137); alone it passed.
