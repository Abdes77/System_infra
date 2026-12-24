STATUS: DONE

# TADMS20b · The money rules in a random model

Built `packages/server/test/advertising/managed/model/`. The rules of TADMS18a, TADMS18b and TADMS20a hold together: no rule had to be
mended. All commands ran in lane 1 through `lane.sh run 1`. Nothing is committed.

## Done when

- `model.test.ts`: the six timelines end as written, step by step (`putIn` of every account after every step, each amount, the row an
  entry goes to, silence, reversal; at the end what left, `leftMinor` 40 and `money_left` of timeline 6). By name: paid 100, in 100, 60
  spent and unreported, an unclear entry of -60: 100 left, nothing more. Two transfers back: exactly 100 net left, never more.
  Passed, see the next lines.
- 5,000 histories: `MANAGED_MODEL_RUNS=5000 node autobuild/steps/tadm-checks.mjs tests .../model/model.test.ts`: `Tests 162 passed
  (162)`, `tadm-checks tests: ok`, exit 0. 0 in every count, each planted fault found. Slowest test 0.76 s, a batch of 250 takes
  0.31 s on average (limit 5 s; measured in a run with the JSON reporter, after which only the printed summary changed).
- The tests of TADMS18a, TADMS18b and TADMS20a: `node autobuild/steps/tadm-checks.mjs tests` with the four files of the brief:
  `Test Files 4 passed (4)`, `Tests 143 passed (143)`, `tadm-checks tests: ok`, exit 0.
- `node autobuild/steps/tadm-checks.mjs free`: `free: 22 files read`, ok, exit 0. `... contract`: `contract: 2 copies`, ok, exit 0.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each exit 0.
- `node autobuild/steps/tadm-checks.mjs scope TADMS20b`: ok, exit 0.
- No `save` and no full `pnpm verify` (lane builder).

Counts: 5,000 histories (20 batches, seeds 411282000 to 411282019): more sent than paid 0, starved for 3 days 0, a loss that stands 0, money no row shows 0.

Planted faults, each alone in the same histories, with the number of the history that found it, and by what it is found in `pnpm test`:

| fault | found by history | what went wrong | in `pnpm test` |
|---|---|---|---|
| `match_failed_first` | 17 | starved | timeline money-1 |
| `silence_is_proof` | 12 | over | timeline money-3 |
| `trust_balance` | 3 | over | timeline money-1 |
| `back_counts_early` | 59 | over | the two transfers back |
| `old_gap_again` | 360 | starved | seed 225 |
| `loss_not_reversed` | 63 | loss_stands | timeline money-4 |

Events, and the share of the 5,000 histories that have the kind: paid 9,227 (73 %, beside the first payment every history has), spent
10,351 (70 %), of them listed before the figures 1,772 (28 %), extra run of the job 12,209 (78 %), extra reading 3,036 (42 %), extra
list 3,178 (43 %), list unreadable for hours 3,087 (42 %), by hand and called a transfer 2,269 (33 %), by hand and unclear 2,270 (33 %),
credit 3,017 (41 %), two transfers of one amount within minutes 1,063 (17 %), staff ask back 3,219 (41 %), suspended 3,769 (62 %), lifted
2,715 (46 %), write-off 1,199 (18 %), month's turn 5,690 (100 %), deposits in 44,180 (100 %), back 8,858 (65 %), tax 3,299 (45 %).
Answers: given 15,650 (86 %), refused 2,585 (36 %), lost but done 2,661 (39 %), lost and never done 2,535 (37 %), late by 1 to 120 hours
2,606 (39 %). The other 27,001 transfers were refused because the account was suspended.

What the four counts do not see (I ran 23 more wrong variants over 2,500 histories, not kept; 14 were found). For the reviewer, the nine that were not:
- a row in doubt left out of `putIn`: with one account nothing is sent while a row is open. Timeline money-5, with two accounts, is the
  case for it; I did not run this variant against the timelines.
- `lossRoom` without spending or without balance: the next reading reverses the excess, and the count allows the highest losses booked.
- a base of the month that is too high (two variants): it breaks the customer's limit of the month, which is none of the four counts.
- silence at once, silence never, an entry never given to a silent row, no long look when something is unexplained: they only make the
  rules stricter or slower, within what the counts allow.

Rule 14: used the installed `fast-check` (MIT) for generating, seeding and shrinking, and the readers of `test/advertising/managed/expected/read.ts`. The rest is this product's own rules; nothing was searched on the registry, no package added, nothing copied.

Provides: test helpers in `packages/server/test/advertising/managed/model/` (for TADMS22r and TADMS29b):
- `rules.ts`: `rules`, `type Rules` (all rules as one value), `faults: Record<Fault, Rules>`, `type Fault`
- `platform.ts`: `class Platform` (the truth of one account), `interface Answers` (all that our side can learn), `Plan`, `Entry`, `HOUR`, `DAY`
- `books.ts`: `class Books` (rows, reading, list, claims, staff), `Row`, `Tenant`, `isOpen(row)`, `isSilent(row)`
- `world.ts`: `class World` (tenant with a list of accounts), `class Account`, `wrongs`, `type Wrong`
- `random.ts`: `history: Arbitrary<History>`, `runHistory(given: History, rules: Rules): { wrong: Set<Wrong>; kinds: Map<string, number> }`
- `timeline.ts`: `playTimeline(timeline: MoneyTimeline, rules: Rules): string[]` (every place where the rules come to something else)
- `MANAGED_MODEL_RUNS=<n>`: that many histories, the search for each fault, and the counts printed

Deviations:
- Size: about 1,610 lines, twice the aim of 770. I saw no cut that leaves a whole half: timelines, histories and faults share one harness.
- A mistake in the tests of three earlier steps is mended: in `fast-check` 5 `fc.assert` returns a promise ("Has to be awaited"), and
  the eleven property tests of `deposit-amount.test.ts`, `deposit-loss.test.ts` and `deposit-match.test.ts` did not await it, so a
  failing property could not fail its own test. They await it now, and all eleven hold. No rule and no expectation changed.
- "More sent than paid" excuses exactly what nobody could know when the last deposit was claimed: money put in by hand and tax on top
  of an amount, until the list shows them. Without that every transfer by hand would count. The excuse is worked out from the truth.
- "Starved" holds back what is rightly in doubt (open, silent, unread or unclear amounts) and does not run while a deposit is open
  (Q41.1242: the account then gets nothing more) or the account is suspended.
- "8 days later" for money that no row shows counts from when TikTok's list has the entry, hours in which the list could not be read
  left out. See the line for FINDINGS.
- The simulated staff answer right, 1 to 3 days after they are asked, and about a row in doubt not before 5 days have passed, when
  nothing can move any more. What a wrong answer costs is KAD22's.
- `back_counts_early` also counts a transfer back that failed by silence: with one account nothing is sent while a row is open.
- A lifted suspension may keep a part of the money, else a living account hardly ever has a gap from an old month.

Also changed: `.env.example` (the variable `MANAGED_MODEL_RUNS`; the check `env-example` asks for every variable that is read)

Skipped: none

Lines for docs/DECISIONS.md:
- TADMS20b: in the random model "money at the platform that no row shows 8 days later" counts from the time TikTok's list has the entry: the list is read 48 hours back every day and 35 days back once a week (Q41.1242), so 8 days are the weekly look and a day.
- TADMS20b: the model does not count as "more sent than paid" what nobody could know when the last deposit was claimed (money put in by hand, tax on top of the amount), until the list shows it.
- TADMS20b: `fc.assert` of `fast-check` 5 is asynchronous; the property tests of TADMS18a, TADMS18b and TADMS20a did not await it and do now.

Lines for autobuild/FINDINGS.md:
- TADM-F6 (from TADMS20b): an entry that TikTok lists more than 48 hours after the money moved is outside the daily look and is found by the weekly one, so up to about 12 days after the movement when it is listed 5 days late. Q41.1282 asks KAD22 for "8 days later" with entries "listed up to 5 days late": TADMS29b must count from the listing, as this model does, or the daily look must reach further back.
- TADM-F7 (from TADMS20b): when TikTok takes tax on top of an amount, a deposit of all that is free leaves more than was paid by that tax, and no rule can know it before the list shows it. Every later deposit counts it. TADMS19b may want to keep a margin once the real behaviour is known.
- TADM-F8 (from TADMS20b): `fc.assert`, `fc.sample` and `fc.check` of `fast-check` 5 must be awaited; no check looks for a forgotten `await`. Other tracks that use `fast-check` should look at their tests.

Verify: exit 0 in 1563 s (1563 test files, 59829 tests)
