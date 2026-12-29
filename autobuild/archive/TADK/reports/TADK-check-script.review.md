# Review: five numbers of autobuild/steps/tadk-checks.mjs

**Verdict: each new value is right and stricter: yes (5 of 5).** No number has to go down, none differs from mine.
The script judged has the SHA-256 `4b132811f2efda99511382397a83ac0775f7e583ccad20a57dad81e2b533ddec`; only that
content may be sealed.

Worked out by hand from `autobuild/SPEC.md` as committed. Nothing was run, and no file of `packages/ads/src`,
`packages/ads/test`, `autobuild/steps/TADKS15B.md` or a report of TADKS15B was opened. The committed spec already
holds the new values of E5 (table and decision 30), so I had seen those four before I derived them; the 103,100 is not in it.
The old rule was read in the spec text before `becc04567`.

## The rule

From the day `c` of the change on, the open days count at most (Q41.111, 5c for a month, 4c for a Meta week):

- old: `f × p + left(c) × b`, Meta `f × p + (week(c) + 0.25) × b`
- new: `f × max(p, b)` in place of `f × p`, the rest the same

and never more than `f × ΣB` (the day rule). Open days before `c` count `f × B` alone. `left` and `week` include `c`.

## E5 (`from` 1 January, 1,000 a day read to 18, raised to 1,200 on 20 January)

`b` 1,200, `p` 1,000, `c` 20. Settled: 1 to 18 = 18,000. Day 19 is open, with nothing read. This holds with the script's clock
too: Google and Microsoft at noon on the 20th (24 h), Meta at noon on the 21st (48 h, with a row of 1,200 for the 21st).

**1 and 2. Google, Microsoft** (`f` 2; `left(20)` = 12; the day rule from the 20th is 2 × 12 × 1,200 = 28,800 and does not bind)

| | settled | day 19 | day of the change | rest | total |
| --- | --- | --- | --- | --- | --- |
| old | 18,000 | 2 × 1,000 = 2,000 | 2 × 1,000 = 2,000 | 12 × 1,200 = 14,400 | **36,400** |
| new | 18,000 | 2,000 | 2 × 1,200 = 2,400 | 14,400 | **36,800** |

Both platforms give the same: after a change in the month neither 30.4 nor the 31 days are used, only `left(c)`.

**3 and 4. Meta** (`f` 1.75; weeks from Sunday: 17 to 23, 24 to 30, 31 January; `week(20)` = 4; the day rule from the 20th
to the 23rd is 1.75 × 4 × 1,200 = 8,400 and does not bind)

| | settled | day 19 | day of the change | 20 to 23 | 24 to 30 | the 31st | total |
| --- | --- | --- | --- | --- | --- | --- | --- |
| old, no end day | 18,000 | 1,750 | 1.75 × 1,000 = 1,750 | 4.25 × 1,200 = 5,100 | 7 × 1,200 = 8,400 | 1.75 × 1,200 = 2,100 | **37,100** |
| new, no end day | 18,000 | 1,750 | 1.75 × 1,200 = 2,100 | 5,100 | 8,400 | 2,100 | **37,450** |
| old, end day | 18,000 | 1,750 | 1,750 | 5,100 | 7.25 × 1,200 = 8,700 | 2,100 | **37,400** |
| new, end day | 18,000 | 1,750 | 2,100 | 5,100 | 8,700 | 2,100 | **37,750** |

The other numbers of the E5 line rightly stay: next month 36,480 (30.4 ×), 33,600 (28 ×), 35,700 (4 × 8,400 + 2,100),
36,900 (4 × 8,700 + 2,100), and LinkedIn 48,800 and 67,200 (with an end day only the day rule).

## 5. "month end, both in January" (`turn(…, false)`, 31 January 22:30 UTC, New York raised from 100 to 2,500)

It is 23:30 in Amsterdam and 17:30 in New York; with 30 minutes of effect `c` is 31 January, `p` 100, `b` 2,500. Both are Google
accounts. In both, days 1 to 29 are settled and 30 and 31 open (the 30th would settle at 23:00 UTC, and at 05:00 UTC on 1 February).

- Amsterdam: 89,900 of an item that is not listed + 2,900 settled + open the higher of 200 read and min(400, 3,040 − 2,900 = 140) = **93,000**.
- New York: 2,000 of an item that is not listed + 2,900 settled + 2 × 100 for the 30th = 5,100, and for the 31st:
  - old: min(2 × 2,500 = 5,000; 2 × 100 + 1 × 2,500 = 2,700) = 2,700, so 7,800; total 93,000 + 7,800 = **100,800**
  - new: min(5,000; 2 × 2,500 + 1 × 2,500 = 7,500) = 5,000, so 10,100; total 93,000 + 10,100 = **103,100**

Next month stays 3,040 + 30.4 × 2,500 = 79,040. The verdict stays `refused`, `total_cap` (over 100,000 before and after). Here the
day rule sets the new number, not the sum of 5c.

## Is the rule itself the higher worst case?

Yes. Let the allowance start anew at any instant of day `c`. Before it, that day can cost at most `f × max(p, b)`, whichever
of the two budgets the day limit already follows; after it, all days together at most `left(c) × b` (Meta `(week(c) + 0.25) × b`). The sum is the new bound,
so it holds for every instant. As `max(p, b) ≥ p`, it is never below the old one; it is higher only for a raise, and equal for a cut.

It is strictly needed only when the higher day limit works **before** the allowance starts anew. When both switch at one instant, however late,
the old `f × p + left(c) × b` is already the most (Google's page read literally). The spec says so in decision 30 and takes the
higher reading; that is the safe side.

## The rest of the diff

`git diff --stat`: 2 lines out, 2 in, nothing staged, no change of mode. Word by word only these five numbers differ (E5 has 36,400 twice).
All other cases, inputs, verdicts and code are as in `HEAD` (`ddb025407f9995b9c77ac64b59344623cd4121cacbe6c9ddf4c07efad0bd27d3`).

I also looked for numbers in `spend` and `guard` that the rule should have moved and that were left: none. E4 and E11 are cuts, E8, E9, E10 and
E12 have `p` = `b`, in E7 5d and the day rule decide, and "a raise where it is February" (7,040) is held by the day rule up to
the end day (2 × 10 × 200 + 3,040), old and new.

## Doubts

- None about the five numbers. No line of the script pins a raise with one or two days left except number 5, and there the day rule decides; E5
  is what pins the sum.
- `autobuild/plan.json` still names the old hash in 27 places, so those checks fail until the script is sealed. That is expected.
