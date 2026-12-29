# TADKS13C · A later month is never dearer

## Outcome

A raise the guard allows today cannot be followed by any later month over a limit only because that month is longer:
campaigns that run on without an end day count next month as the dearest one there can be. And what the kernel was never
told is no longer taken for nothing in two places.

## Read

- autobuild/steps/TADK-common.md
- autobuild/SPEC.md lines 362 to 382 (Q41.114, the total by calendar month), 449 to 511 (Q41.118, Q41.119)
- docs/DECISIONS.md: `grep -n "^- TADK plan (after TADKS13A\|^- TADKS13A" docs/DECISIONS.md`
- packages/ads/src/spend.ts, src/guard.ts, src/funds.ts; test/reference/total.ts, test/guard-cases.test.ts,
  test/month-inputs.ts

## Owns

- packages/ads/src/spend.ts, src/guard.ts, src/funds.ts
- packages/ads/test/fixtures/guard/later.json (new); test/fixtures/guard/raising.json only for the one corrected case below
- packages/ads/test/later.test.ts (new); test/reference/total.ts and other test files where they must follow the rule;
  docs/DECISIONS.md (new lines, see TADK-common.md)

## Do not change

- packages/ads/package.json, tsconfig.json, test/imports.test.ts, any other package
- any exported shape or signature; what `worstCase`, `watchSpend` and `fundsNeeded` answer; packages/ads/test/fixtures/**/*.json
  except as named above

## The three rules (decided; no contract change, no new reason)

1. **Next month as the dearest** (Q41.119, last part): the table `D`, for who has no end day or one more than 35 days after
   `today`. One internal function beside `itemCost`; the guard asks it in place of `itemCost` for the range `next`,
   in both places where it does so. `D` is worked out from `CAPABILITIES` and the constants of `spend.ts`, not typed.
2. **"Never spent"** (Q41.114): also not with `figuresReadAt` null, nor with a campaign that is not ours and has a daily
   budget over 0. The same in `test/reference/total.ts`, written from the text (`Reference corrected: Q41.114: ...`).
3. **A connected account that was never read** (Q41.118, `no_figures`): refuses every raise of the tenant.

## The fixed cases, before the code

By hand from the spec first, each with its `why`. All connected, zone UTC, 20 January 12:00, figures read then. `p` is a person's
campaign, 1,000 a day read since 1 January, no end day; `c` is ours, paused, 100, end day 10 February, and is started.
The planner's answers, for you to check after your own:

| Tag (guard) | Situation | Next month; answer |
| --- | --- | --- |
| `later-month-day-platform` | Microsoft, limit 33,800, and 33,799 | 31,000 + 2,800; allowed, then `next_month_cap` (it was 30,800) |
| `later-month-week-platform` | Meta, limit 38,075, and 38,074 | 35,000 + 3,075; the same. Also one each at TikTok (36,425) and LinkedIn (40,600) |
| `later-month-google` | Google, limit 33,440, and 33,439 | 30,400 + 3,040, as before |
| `later-month-end-day-35`, `later-month-end-day-36` | Microsoft, `p` ends 35, 36 days after today | 30,800; 33,800 |
| `later-month-total` | `p` in another account; total 33,800, and 33,799 | allowed, then `next_total_cap` |
| `later-month-lifetime` | Microsoft, `p` has also 29,000 left of a lifetime budget | 29,000 + 2,800 = 31,800 |
| `later-month-in-flight` | Microsoft, in place of `p` one of ours without an end day, 1,000 raised to 1,200 in flight | 37,200 + 2,800 = 40,000 |
| `connected-never-read` | Google, `figuresReadAt` null, no rows, no `p` | refused, `no_figures` (it was allowed) |
| `connected-never-read-other-account` | the same null in another, empty connected account; and in a managed one | refused with `no_figures`; then allowed |
| `left-never-read` | the month end of `test/fixtures/guard/months.json`, "never spent", with `figuresReadAt` null at the account that has left | your own: with rule 3 for a connected one, `total_cap` alone for a managed one |
| `left-person-campaign` | the same with a person's campaign of 100 a day and no rows | `total_cap`, `worstCase` null |

One old case changes, `guard/A first end day at Microsoft is not raising`: `accountNextMinor` and `totalNextMinor` 31,000, not
28,000; the verdict stays. Name it with `Fixture corrected:`. In the planner's trial no other case changed.

## Look at this too (the reviewer as well)

The review of TADKS13A found "nothing was read" taken for "nothing was spent". The planner looked through `funds.ts`,
`guard.ts` and `spend.ts` for more of the kind. Rules 2 and 3 are two of them. These are left; judge each, work out one
example, mend it when a small stricter reading harms no healthy tenant, else write why not (one decision line each):

- `tooOld` (guard.ts) takes the first day from rows of `days` over 0. A campaign with only a lifetime budget never has such
  a row, and one that was found running may have none: then figures of any age are never `no_figures`, and never `blind` in
  `watchSpend`. (An account that was idle and starts today with old figures must still be able to start.)
- `item.rows.get(i) ?? 0` (`budgets` in spend.ts): a day without a row had no budget. Right for what
  `itemAfter` wrote, not for a campaign seen for the first time; the spec now makes the row the caller's duty (Q41.110).
- `item.read.get(i) ?? 0` on settled days, and spending of an item that is no longer listed (`allItems` makes it paused with 0):
  its last, unread evening counts nowhere. Also the caller's duty (Q41.110). Is there any case the input itself shows?
- `previousMaxMinor` 0 for an old budget that was not known (`itemAfter`), and `state.dailyMinor ?? 0` with a change in flight.
- `inTotalCurrency`: 0 without a rate is 0. Fine for what is spent; check that nothing unread is among it.
- `watchSpend` on a connected account that was never read: what is known is 0. Its own limit and the total cannot see
  what people spent there. It must not pause every tenant that connects an account.

## Done when

- `node autobuild/steps/tadk-checks.mjs cases guard TADKS13C`, `... run spend item guard watch`, `... spot spend item guard watch turns` and
  `... kept spend item guard watch` pass (three cases corrected in all since TADKS09B)
- `... exports TADKS13C`, `... signatures guardChanges worstCase`, `... hardlimit` and `... speed 4` pass
- **`D` is right**: for every platform, with and without an end day, the most that `this` costs on the first day of each month of
  2026 to 2033 for a campaign that ran all along equals `D` (the planner: equal for all twelve)
- **property over three months**, at least 1,000 generated inputs in several tests: one to three accounts, all six platforms, people's
  campaigns with and without an end day, one raise the guard allows on any day of a month. Take the state after it to the
  first day of each of the next three months (no further change, nothing read since but what a greedy platform spent): no account
  month over its limit, no total over the budget. The same inputs with the plain `next` pass a limit at least once:
  the test shows both, with January to March among them
- inputs in which every running campaign has an end day at most 35 days ahead and every connected account was read: the
  answers of `guardChanges` are byte for byte those of before (at least 1,000)
- a pause and everything that is not raising is allowed as before
- the report has the lines `Plan changes needed: ` (or `none`), `Never read: ` (one sentence for each point of "Look at this
  too") and `Speed: `
- `... time 16`, `pnpm test packages/ads/`, typecheck, lint and check pass; the report lines of TADK-common.md

## Out of scope

- Budgets people change themselves, a new campaign of theirs, another rate of exchange in a later month.

**Fable owed**: independent review of the three rules (money): is any later month still dearer than what was judged, is a
raise refused that a healthy tenant needs, and is there one more place where "not read" counts as "nothing"?
