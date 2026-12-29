# TWS18S14b · review

Reviewed by: fable, effort 30 as this session sets it (the environment names the model, Fable 5.2)

I read the brief, autobuild/reports/TWS18S14.md, the step's diff (777af6a32..8379969ac) and the whole of counters.ts, table.ts and 4579_door_count_all.sql, as an attacker: is each finding closed at its cause, and does the repair open something new. Two problems found and repaired, one admitted, the rest holds.

## Problems found

### 1. SHOULD · TWS18-F10 was not closed for rules whose site number is small: one /48 still put a site into suspect, with timing

The counters of the /56 and the /48 ran for a window of their own, from their first count. A counter begun late in one window of the site lived into the next one. There the network had what the counter had left and, when it ended, its part again: two parts in one window of the site, beside the half that is free to all. Where the quarter or the third of `perSite.max` is the part (a site number below 20 or 75 times `perAddress.max`) that reaches the end: with 200 for the site and 10 for an address one /48 wrote 201 at the site, and a person who solved the sum was suspect. The comment said "a network alone does not reach the end". At TWS8's numbers it gave 1,001 + 49 + 50 of 2,000 (reckoned, not run): no danger there.

Probe, red before (`expected 201 to be 167`): packages/server/test/sites/door/counters.test.ts, "has its part once in a window of the site, also when its counter began in the window before".

Changed:
- packages/server/src/sites/door/counters.ts: the two counters belong to one window of the site. The end of that window, as the table has it, is in their keys (inside the HMAC, so a key is as long and says as little as before) and they run for `perSite.window`. That half is taken, with that end, is kept in a map of its own (`halfTaken`, at most `MAX_REMEMBERED`), no longer among the counters over their limit.
- packages/server/src/sites/door/table.ts: `Counted` has `ends`, the end of the window in ms, from the row's `expires_at`; the same for every process. `countDoor` gives out what it gave before.
- packages/server/test/sites/door/support.ts: the table in memory says `ends`, too.
- Where a count given in the table's place says no `ends`, the counters are as the builder wrote them (case "has its part also where a count given in place of the table does not say when the window ends").
- New case at the real table, which the step had none of for F10 (all five ran on the table in memory): packages/server/test/sites/door/table.test.ts, "from one IPv6 line is counted at the site to half of its number and the part of the line (TWS18-F10)": 60 sendings of one line through `door_count_all` with five counters, the rows read back: site 31 of 40, line 11, /48 10. It was not red before; it covers the path with the table's own `ends`.
- docs/DECISIONS.md, two lines at the end (`TWS18S14b (review, TWS18-F10)`).

### 2. SHOULD · a case of the step was red by chance, in about one run of six

counters.test.ts, "2,000 sendings without a sum from one /56 ...", ended with `expect(key).not.toContain('2001')` for every key written. A key ends in 32 hex signs of an HMAC, which hold "2001" by chance in one key of 2,300, and the case writes some 420 different keys: red in 16 % of the runs (reckoned from 200,000 random keys; it happened in my second run, at a `plain-here` key). Changed to `not.toMatch(/2001:?0?db8/i)`: the address as written and in full hex. It still fails when a key holds the address; it no longer fails for a hash. Not a loosening: the old line tested a property no key can promise.

### 3. Admitted, not repaired (docs/DECISIONS.md, second line of the review)

- TWS18-F10, a rest of it: area the limits of the public door (when a sum is asked), severity low, nobody is refused and no data is reached; owner: this track's door. (Shortened by the orchestrating session before the push, board orders 685 and 723: details of what is not repaired do not go into a pushed text. The chain session has the reviewer's full wording.)

## What holds

- F10 otherwise: order of the counters in the one call (lane, lane over all sites, /56, /48, site) is the same for every caller, so no two calls wait for each other; five counters, the function takes eight; a network over its part is not counted at the site and nobody is refused; keys are per rule, tenant and site. What a process has under way when half is taken passes without the network counters, and each process learns it from its own next answer: said in DECISIONS, small. A neighbour in the same /56, or five lines of one /48, can make the others of that network suspect at one site once half is taken: said in the step's report, and it refuses nobody.
- F11: documents only, as the S14 review accepts; the numbers and the alarm are in docs/DECISIONS.md. The new case of door-marks.test.ts runs in that file's scratch database, so its `truncate` touches no other test.
- F12: `perAddress.max` over 2,147,483,647 is a `TypeError`; the largest multiple sent to the table is 25 times that, 11 digits of the 16 the function takes; `perSite.max` up to `Number.MAX_SAFE_INTEGER` has 16 digits.
- F13: noted, as the brief allows for a NOTE.
- Order 679 exists (`coord.mjs orders`, 25 December, 02:47 UTC) and names `URL.canParse`; `hostOf` has the same answers; no other `URL.canParse` in the door or in packages/site/src.
- Neither reviewers' file changed; no migration; nothing copied, so no row for THIRD_PARTY.md; no screen.

## For whoever merges the track

docs/RUNBOOK.md is outside the track's paths (`tws18-checks.mjs scope`), so the alarm of TWS18-F11 and the sentence of TWS18-F13 (a process that still answers `DoorUnavailable` after the database is back is started again) stand in docs/DECISIONS.md only. They have to be carried into docs/RUNBOOK.md at the merge; no step of this track can.

## Frozen contract files

None changed: nothing under docs/contracts/ or `packages/*/test/contract/`.

## Commands

- `pnpm test packages/server/test/sites/door`: `Test Files 11 passed (11)`, `Tests 210 passed (210)` (207 of the step and 3 new). counters.test.ts three more times: 31 passed each.
- `pnpm test packages/server/test/isolation/sites-door.test.ts`: `Tests 9 passed (9)`. `pnpm test packages/db/test/door-marks.test.ts tools/kpi/test/kws9.test.ts packages/site/test/ticket.test.ts`: `Tests 112 passed (112)`.
- `node autobuild/steps/tws18-checks.mjs repaired TWS18S14 TWS18S14b`, `ticket`, `kept`, `scope`: each `ok`.
- `node tools/kpi/sites.mjs --only KWS9 --gate --load-minutes 1`: exit 0, "KWS9, a trial, nothing recorded: passed" (203.3 sendings a second; its senders are IPv4, so it does not reach the network counters). autobuild/kpi.json untouched.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: `ok in 22.6 s`, `ok in 4.3 s`, `ok in 70.5 s`.
- The full verify, run again as autobuild/steps/TWS18-verify.md says because code changed:

Verify: exit 0 in 1404 s

(autobuild/reports/TWS18S14b.verify.json: tree 2eea868247d06d9fddaecbfb229738dfedb6358f, 63,992 passed, 0 failed, the tree unchanged while it ran.)
