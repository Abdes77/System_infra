STATUS: DONE

Done when:
- the cases are complete: `node autobuild/steps/tadk-checks.mjs cases guard`: "165 guard cases"; `... cases watch`: "79 watch cases"; `... kept spend`: "168 cases kept, 0 corrected"; `... kept item`: "26 cases kept, 0 corrected"
- `pnpm test packages/ads/test/guard-cases.test.ts`: 439 passed; one case was sharpened after that and the test passed again within `time 11` and the full verify. It checks: keys made with `changeKey`, one verdict per change, reasons that fit the verdict; the five figures of every verdict before which nothing in the list was allowed, against `test/reference/spend.ts`; caps and funds given exactly where a figure is over; for the watchdog what is known, and that `ok` stands only where the worst case and the funds needed fit
- `Plan changes needed:` and `Unclear:`: below
- among the cases: each of the four caps and the funds met exactly and passed by 1 ("This month: met exactly", "Next month: ...", "The total this month: ...", "The total next month: ...", "The funds: ..."); E4 refused at 40,899 and allowed at 40,900; "Two starts, only the first fits"; "A cut makes no room for a later raise" and the same with a pause; "Broken data: a start and a pause"; "A refund puts the present state over the funds"; E8 nearer and later at 33,999 and 34,000; E10 at 32,999 and 33,000; a cut after a moved end day in one list and in flight at 35,999 and 36,000; the end day at Microsoft; a safety end day at Google; the cut at Meta at 32,599 and 32,600; a second end day after one in flight (state B)
- `node autobuild/steps/tadk-checks.mjs exports TADKS09B`: "9 values and every type"; `mended TADKS09B`: "0 mended files named"; `time 11`, which runs `pnpm test packages/ads/`: "2220 tests in 8.7 s of 11", all passed
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each

Verify: exit 0
Verify time: 1607 s
Plan changes needed: no brief is contradicted. The "Read" lists of TADKS11, TADKS12 and TADKS13 should add the TADKS09B lines of docs/DECISIONS.md, because some answers go beyond the spec's words. TADKS11: with `funds` null beside a managed account the need is unknown. TADKS12: a budget or end day is raising by its cost when the item costs more alone or with what is in flight counted; `no_end_day` also when another running item without an end day makes an account not computable; the kind also from a create in flight. TADKS13: a malformed account makes the total (and, when managed, the funds) count as over for the others; `blind` goes first; the funds are for managed accounts only.
Unclear: (each is also a line of docs/DECISIONS.md; the stricter reading was taken unless it says otherwise)
- Q41.118 "after the change the item has no end day", against "its cause gives its own": a running item without an end day elsewhere gives `no_end_day` too; without it a start in a connected account would pass with an unknown total.
- Q41.120 "the item's cost in any range is higher after the change (`itemAfter`) than before it": the item alone, or with what is in flight; raising when either says so.
- Q41.118 "The kind comes from a create in the list": from one in flight too.
- Q41.117, 4 "the edits of the last `perMinutes`": one exactly that old counts.
- Q41.114 "another currency than the funds", when there are no funds: the need is unknown, no figures.
- Q41.123 "a missing rate counts as over": the unknown spending of a malformed account too. This has a price: one malformed account pauses every account of the tenant.
- Q41.123 `cause`: "the first of `limit`, `total`, `funds`" and "`blind` when ...", when both hold: `blind`. Neither is stricter, both pause.
- Q41.123 "the local days touched by the time": a day that begins exactly at its end is touched.
- Q41.123 "at least 80 % of any of the three", for a connected account: the funds are left out, since it does not spend them. This is the milder reading of the interval; no managed money depends on it.
Settled details: the lines of docs/DECISIONS.md under TADKS09B, the two settled by the plan among them. Two follow from the text as written and may surprise: a running managed campaign without an end day cannot get its first one at Google (`no_end_day`, `funds`), only be paused; a start whose create only waits for approval is `not_ours`.
How the answers were made: every expected answer was written with its arithmetic first. Then a scratch guard and watchdog (not committed), built on `test/reference/spend.ts`, were run on them. Of the first 240 cases two answers differed, and both were mistakes of the hand: "The last evening of a month, the funds count February too" (15 minutes from 23:00 do not reach February; `now` is 23:20) and "A cut in flight" (its worst case did not fit the limit; the limit is 200,000). Hand and scratch code have one author, so a misreading they share is not found this way.
Coverage: 85 single faults were put into the scratch code. 82 are caught by the final cases, five of them only after cases were added or sharpened. Three are not: two that change no answer here, because the interval is already 15 minutes for another reason (a limit passed with nothing running; an unknown budget), and one the spec leaves open (an end day set while another first end day is in flight).
Runners: `test/run/guard.ts` was run once with the scratch code in a temporary test file, 244 passed; the file is removed.
Rule 14: nothing was looked for: the rules are the product's own. The test uses the package's own calendar, conversion and reference.
Deviations: `test/run/spend.ts` is not under "Owns": `load`, `untouched` and two types are exported there now and `load` takes the two new folders, so that they are not written twice; no runner changed.
Skipped: none
