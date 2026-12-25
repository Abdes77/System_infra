STATUS: DONE

# TWS18S14b · Repair what the second review of the door found

The review has two SHOULD, two NOTE and no MUST. The coordinator added one repair while the step ran: order 679.

## Findings

The report's five probes ran first, on the unchanged door: all five failed as described (`Tests 5 failed (5)`).

TWS18-F10: repaired in packages/server/src/sites/door/counters.ts; cases in packages/server/test/sites/door/counters.test.ts, "an IPv6 line and a whole site (TWS18-F10)" (5 cases, all red on the old counters.ts). Once half of `perSite.max` is taken, the /56 and the /48 of an IPv6 sender are counted before the site and each has a part of its number; over it that network is `suspect`, is not counted at the site, and nobody is refused. At TWS8's numbers one line takes 1,051 of 2,000 places. Of `proofAfter` a /48, and so each /56 in it, has at most half.
TWS18-F11: repaired in the documents only, the smallest repair the review accepts: the sizes, the alarm and what to do when it rings stand in docs/DECISIONS.md. The door still sets no limit; the reason is there. New case in packages/db/test/door-marks.test.ts, "what a flood leaves in the table (TWS18-F11)". That case was not red before: it holds the documented numbers (200 and 280 bytes a row, a day under 4 GiB). The review's own probe stays red against its 1 GB: 3.3 GiB.
TWS18-F12: repaired in `checkRule` (counters.ts): `perAddress.max` above 2,147,483,647 is a `TypeError`; case at the real table in packages/server/test/sites/door/table.test.ts, and a line in the bad rules of counters.test.ts, both red before.
TWS18-F13: noted docs/DECISIONS.md: a process that still answers `DoorUnavailable` after the database is back is started again. The probe failed as described. The repair belongs in the connection pool all apps share, so it is a step of its own.

## Order 679 (no `URL.canParse` in the door)

Repaired in packages/server/src/sites/door/request.ts, `hostOf`: `new URL` in a `try`, same decisions. Case in packages/server/test/sites/door/request.test.ts, "(order 679)": 20,000 calls for each of three senders, each with a wrong origin beside it.

What I saw on Node 22.24.0:
- The fault is real: a bare loop over `https://www.müller.de` answers false for good from call 4,565.
- **For an ordinary umlaut host the door was not hit.** My first case, with `www.müller.test`, was green before the repair; 300,000 calls gave no wrong answer. The fault needs a text that lies in memory in one piece, and the door joins `https://` and the host at each call.
- It did hit a host of 4 characters (`ü.de`, refused from call 2,266 on) and a `Referer` with a raw umlaut in its host (from call 2,218), which no browser writes. The case now holds all three. It was red before at `ü.de` (`refused: 20000`), where it stops; the `Referer` was seen red in a script of its own.

## Done when

- `node autobuild/steps/tws18-checks.mjs repaired TWS18S14 TWS18S14b`, `ticket`, `kept`: each `ok`; `scope`, not asked for, `ok` too.
- `pnpm test packages/server/test/sites/door`: `Test Files 11 passed (11)`, `Tests 207 passed (207)`. `pnpm test packages/server/test/isolation/sites-door.test.ts`: `Tests 9 passed (9)`. `pnpm test packages/db/test/door-marks.test.ts`: `Tests 26 passed (26)`.
- Red before: the final door cases on the old counters.ts and request.ts gave `Tests 8 failed | 59 passed (67)`; on the repaired files all pass.
- `node tools/kpi/sites.mjs --only KWS9 --gate --load-minutes 1`: exit 0, "KWS9, a trial, nothing recorded: passed". Its senders are IPv4, so it does not exercise the new counters. The whole measurement was not run: no finding is about it, and an IPv4 sending makes the same statements as before. Said plainly: this one-minute trial, which does not gate the sign-in, read 1.030 (0.993 to 1.058) for the code asked for and 1.052 (1.000 to 1.102) for the code entered; the target is 1.05, and intervals this wide decide nothing. The counted run is the acceptance's.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: `ok in 45.4 s`, `ok in 4.5 s`, `ok in 83.4 s`.

Verify: exit 0 in 1376 s

(`Tests 63989 passed | 48 skipped (64037)`; nothing failed.)

Deviations:
- TWS18-F10 differs from the repair the review proposed. Counting the networks at every sending turned the frozen probe "an IPv6 address written in other ways" (review.test.ts) red, because it lists the exact counters. So they count from half of the site's number on. Each process learns that from its own next answer; what it has under way at that moment passes without them.
- For the trust there is no counter of its own for a /56: the existing one of the /48 got the lower limit. The price: one line can take the part of its whole /48, whose neighbours are then asked for a sum or are `suspect` at that site.
- The review's first F10 probe cannot pass word for word beside its second: the line no longer takes the site's trust, so the person is trusted without a sum and the probe's helper throws "expected proof_needed". My case first uses the trust up from three IPv4 addresses. The second F10 probe and the F12 probe pass unchanged.
- docs/RUNBOOK.md did not get the lines the review names for F11 and F13: it is outside the track's paths and `scope` would fail. The text is in docs/DECISIONS.md for whoever merges the track.
- The door's contract in autobuild/SPEC.md is unchanged; `MAX_PER_ADDRESS` is an addition inside counters.ts. No migration, no file under docs/contracts/ or `packages/*/test/contract/` and neither reviewers' file changed.
- Rule 14: nothing generic was built, nothing searched for. Rule 16: no screen.

Skipped:
- Nothing live. Not measured: how long the kernel keeps a dead connection (TWS18-F13).
