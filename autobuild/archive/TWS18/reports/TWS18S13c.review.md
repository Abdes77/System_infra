# Review of TWS18S13c

No changes needed.

The verdict *met* is the one the numbers give, the rule was fixed before them, and the changed door decides and counts as the old one did. KWS9 (e) was not run again: its verdict is final here, and nothing it measures was changed by this review.

Changed frozen file, reviewed: `docs/contracts/tenancy.md` (section 3, one new row `door_count_all`; it says what migration 4579 does; its sha256 matches the record line in docs/DECISIONS.md and `tools/contract-frozen.json`).

## Is the verdict the one the numbers give?

Yes. Worked out again from the raw times (`.tmp/kws9-signins.json`, 98,880 sign-ins) with a separate script for the percentiles and an own bootstrap with other random numbers (600 rounds):

| | Recorded | Worked out again |
| --- | --- | --- |
| Code asked for | 1.019 (1.004 to 1.037) | 1.019 (1.004 to 1.037) |
| Code entered | 1.034 (1.017 to 1.054) | 1.034 (1.017 to 1.055) |
| Code asked for, over idle turns | 1.032 (1.006 to 1.049) | 1.032 (1.008 to 1.050) |
| Code entered, over idle turns | 1.038 (1.013 to 1.062) | 1.038 (1.013 to 1.061) |

Each ratio is at most 1.05 and each gated interval reaches at most 0.020. `autobuild/kpi.json`, `docs/KPI_LOG.md`, docs/DECISIONS.md and the report agree. In about 6 % of the drawn rounds "code entered" was over 1.05: met, but not with certainty, as the report says.

## Was anything chosen after the numbers were seen?

Nothing found.

- The target (1.05), the reach (0.03) and the test for them are unchanged from the patch of TWS18S13a (compared file by file).
- Turns, plan, judge and ratio were last written at 21:50 UTC on 24 December, before the first trial (21:53) and the counted run (23:58). These are file times; everything is in one commit, so git cannot show the order.
- The question and threshold for changing the door carry the time 21:51 in docs/DECISIONS.md, also before that trial.
- The percentiles quoted from the raw times of TWS18S13a (1.003, 1.034, 1.060, 1.127) are right.

## The door

- **Same decisions and order.** The old and the new `counters.ts` were played against each other with 90,000 random sendings (1,500 rules; IPv4 and IPv6; both ticket kinds; with and without a sum; windows running out), each with a table in memory: 0 differences in the answers or in the stored counts.
- **A failure between the counters** leaves none counted, where one by one the lane's counters stayed. A failure at the first counter always left that state, the sending is refused either way, and `mayAsk` still bounds the address in memory. Accepted.
- **Rights and form.** `door_count_all` is executable by `erp_client` only, has `pg_temp` last and qualified types, checks all counters before it writes, and answers no key. The site's row is locked last, so sendings cannot deadlock; `door-clean` skips locked rows.

## One thing to know about the method (no defect, nothing changed)

A sign-in is sorted by when its code was asked for. A code entered at the very end of a turn is therefore timed in the next one, mostly of the other kind, which draws that ratio slightly towards 1. Leaving out sign-ins of the last 0.1 or 0.2 seconds of each turn gives 1.035 and 1.038 for "code entered", still under 1.05. This was worked out after the numbers and is no reading. It is part of TWS18S13a's method, so it was left as it is; whoever next changes the method can leave out the end of each turn as well.

## Checked

| Command | Result |
| --- | --- |
| Door tests, `sites-door.test.ts`, `door-marks.test.ts`, `definer-functions.test.ts`, `client-functions.test.ts` | 14 files, 237 tests passed |
| `tws18-checks tests tools/kpi/test/kws9.test.ts kws9.test.ts` | ok |
| `tws18-checks kept`, `scope`, `load`, `kpi KWS9`, `verified TWS18S13c` | each ok |
| `node tools/verify.mjs --only typecheck`, `lint`, `check` | each `verify: ok` |
| `node tools/kpi/sites.mjs --only KWS9 --gate --parts abcd` | `a trial, nothing recorded: passed`; so it now also passed on the final form of 4579 |

No full verify was run: this review changed nothing outside `autobuild/`, and the builder's record (`Verify: exit 0 in 1612 s`) belongs to the tree as it is (`tws18-checks verified`).

Tests: no expectation of the door was loosened. The one changed behaviour in `kws9.test.ts` (*not measured* is recorded with `pass: false` instead of thrown) is what point 4 asks.

Licences: no file was copied, so `THIRD_PARTY.md` needs no row.
