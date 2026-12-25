# Review of TADKS13A

One serious fault (money) found and mended. The rest of the step does what Q41.114, Q41.118, Q41.119 and Q41.123 say.

## Found and changed

1. **Serious (money), mended.** `neverSpent` in packages/ads/src/funds.ts said that an account which has left the older month never spent anything, although a campaign in it with only a lifetime budget can have spent on the last evening. Such a campaign has no row in `days` (`itemAfter` writes the daily budget in force, and there is none), and its figures come late.
   Run with `guardChanges`: total 100,000, New York 60,000 in January, a new account in Amsterdam with 45,000 left of a lifetime budget, a raise in New York from 100 to 200. 31 January 22:30 UTC: refused, `total_cap`, 105,600. 23:30 UTC, February in Amsterdam: allowed, 60,600. January could so end over the total. Now it is held back like every other raise in those hours. With nothing left of the lifetime budget (0) the exception still holds.
   The text of Q41.114 has the same gap, so this is stricter than the text. `test/reference/total.ts` has the same condition.
   Two new fixed cases in `test/fixtures/guard/months.json`: "Month end, the account in February has a lifetime budget" (failed before) and "... has nothing left of a lifetime budget".
2. **Small, mended.** The comment on `total_cap` in packages/ads/src/guard.ts said a held raise waits for the last midnight of all accounts. It waits for the midnight of its own account, as the comment on `guardChanges` says.
3. **Small, mended: the gate `time 19` was at its edge.** On this machine, today, the build as it was took 19.0 to 20.2 s in three runs, so the gate could fail by chance. packages/ads/test/reference/spend.ts is cheaper now, as the build report proposed. Old and new in turn, four pairs: 19.8 s and 18.7 s on average; the last three runs of the final tree: 15.9 to 16.3 s. The machine itself varies by about 2 s (one run of the new file took 20.8 s), so the gate has more room but is not safe from noise.

Mended: packages/ads/src/funds.ts: `neverSpent` did not look at lifetime budgets
Mended: packages/ads/test/reference/spend.ts: slower than needed, no rule changed: larger steps to the start of a day, rows and figures by day, settled days and whole weeks and months worked out once. Old beside new: the same answers on every fixed case, 4,000 generated month ends, 18,000 generated accounts and 11,303 inputs of the guard (a third with a broken value, a third in other zones). 697 more inputs with a day far ahead or far back were left out, because the old file needs too long for them
Reference corrected: Q41.114: `neverSpent` in test/reference/total.ts: 80,000 + 2,900 + 200 + 2,700 in New York and 45,000 left in Amsterdam are 130,800 in January, over 130,000

Plan changes needed: two
- autobuild/SPEC.md, Q41.114, "One exception": add "and no campaign of it has only a lifetime budget with something left". Whoever writes a second reading of the total (KAD1, TADKS18) needs it.
- TADKS13B: the saving in `test/reference/spend.ts` that the build report names for it is done here.

Checks: exit 0
(`pnpm test packages/ads/`: 33 files, 3,393 tests; `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`; of tadk-checks.mjs: `mended`, `cases guard` 217, `cases watch` 116, `spot`, `signatures`, `exports`, `hardlimit`, `run` 533, `kept` 457 kept and 2 corrected, `speed 5` 3.74 and 3.77 ms, `time 19`. No full verify: only files of `packages/ads` changed, documents apart, see TADK-common.md.)

## The "Fable owed" questions

- **Can a month still end over the total by a change the guard allowed?** Not found after the change. A throwaway simulation, not kept, with what the stories of the step do not have: lists of one to three changes, changes an hour in flight, one or two campaigns, new accounts, lifetime budgets read eight hours late, zones up to 26 hours apart. 4,000 stories at LinkedIn's day rule, 67,035 starts and raises allowed, 539 of them in the older month with a known total: 0 over. Without mend 1 the same stories do go over.
  Not covered, as the plan already says: the month after the next (March after a raise in January).
- **Can the watchdog miss one?** Not found. The story of `months-watch.test.ts` with 6,000 other seeds and six pairs of zones (Kiritimati with Pago Pago, with GMT-12 and with Honolulu, Chatham with Niue, Apia with GMT-12, Tokyo with New York): 0 over, 3,691 with a pause.

## Worked out by hand from the spec, then compared (all equal)

- 31 January 23:30 UTC, New York to 2,500 at Google: 2,000 + 2,900 settled; the 30th 200; the 31st the least of 5,000 and 200 + 2,500: 7,800. February 30.4 x 2,500 = 76,000.
- Amsterdam to 200 at that time: the least of 10 x 400 and 200 + 28 x 200 = 4,000, with 3,040 of New York 7,040; then 6,080 + 3,040 = 9,120.
- The same in dollars at 1.1234: 4,493.6 up 4,494, and 3,040: 7,534; 6,830.272 up 6,831, and 3,040: 9,871.
- Microsoft at the end of February: 4,000 + 31 x 100 = 7,100 in March, 30 x 200 + 3,100 = 9,100 after it.
- Watchdog, 09:20 UTC: 36,000 + 22,000 known, the 30th 0, the 31st 2,000: 60,000, `pause` at 59,999 and `near` at 60,000.
- Never read since the last day of the month before: 2,000 for the month, 4,000 for the funds.

## Checked

- The two `Fixture corrected:` lines: 2 x 2,000 = 4,000 and 3 x 2,000 = 6,000, right by Q41.123 with `R` null.
- The `Mended:` lines, by reading. `src/spend.ts`: what is kept hangs only on its key (platform, `now`, `figuresReadAt`, zone) and every store has a bound; rows that do not rise go the old way. The older tests keep their seeds, counts and comparisons; the hashes kept in the `diff` tests are the real ones.
- The watchdog adds days only for the account still in the earlier month and only over 24 hours apart; `couldComeMinor` stays the account's own amount.
- `total_cap` stands once; with no total limit `no_limit` stands alone; pauses pass with every basis.
- The four deviations of the report: tests and speed only, as TADK-common.md allows.
- No exported shape changed; no stub, secret, copied file or new dependency; no frozen contract file changed.
- The line for this review is in autobuild/FABLE_OWED.md; the choices are in docs/DECISIONS.md as `- TADKS13A review:`.
