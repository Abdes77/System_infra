STATUS: DONE

# TWS18S05b · Repair what the review of the door found

There was no MUST. The four SHOULD are repaired; of the five NOTE four are repaired and one is noted. Each repair has a case that was red before it: 11 cases failed on the old code (list below), all pass now.

## The findings

TWS18-F1: repaired in counters.ts (`maySolve`) and index.ts: at most 50 x `perAddress.max` sums for an address in `perAddress.window`, over all sites, counted in the memory of the process; then `too_many` before a sum is made. A right proof is still looked at first and passes. proof.test.ts "is asked of an address 50 x perAddress.max times ..." (red: `{ proof_needed: 600 }`)
TWS18-F2: repaired in the new sender.ts and counters.ts: trust over all sites is counted by the /56 of an IPv6 sender in place of its /64 (5 x `proofAfter`), and at each site also by its /48 (25 x `proofAfter`, per process). Trust only, the lanes are as they were. counters.test.ts "the networks of one IPv6 /56, or of one /48 ..." and "the networks of a /48 lose trust at the site ..." (red: 400 trusted; now 10 and 50)
TWS18-F3: repaired in request.ts: the buffer of a body starts with 1 kB and doubles up to the limit as bytes arrive. request.test.ts "holds a few kB for a body of three bytes that then waits ..." (red: 65,536 bytes each); "puts a body together from chunks of any size ..." guards the growing and was green before
TWS18-F4: repaired in tools/kpi/sites/kws9.mjs: (c) and the solving program may store at most `perAddress.max` for each of their addresses (500 and 200), else the target is missed. That no robot meets the 2 seconds, the limit of a site or the one over all sites is said in the detail. kws9.test.ts "is a miss when only (c)" and "... only the solving program is over its target" (both red); the run without lanes now misses, see below
TWS18-F5: repaired in request.ts: a field named `__proto__` makes the form `bad_request`. request.test.ts "refuses the name __proto__ ..." (red: the field reached the caller)
TWS18-F6: repaired in ticket.ts (`checkSite`), called by `openDoor`, `makeTicket` and `askAgain`: `TypeError` for a site without `tenantId`, `siteId` or `host`. door.test.ts "a site without ids or host" (red: nothing was thrown)
TWS18-F7: repaired in sender.ts: a port behind the address, and the brackets with it, is taken off before it is counted. counters.test.ts "an address written with its port is one sender ..." (red: four trusted)
TWS18-F8: noted at point 7 of "What a caller owes" in packages/server/src/sites/door/index.ts and in docs/DECISIONS.md for TWS8, as the review asks ("none in the door now"); the refusals are unchanged
TWS18-F9: repaired in tools/kpi/sites/kws9.mjs: a run without Chromium misses the target ("missed: (c) not measured"), also without `--gate`. kws9.test.ts "is no pass without Chromium, and says why" (red: it passed)

The reviewer's own probes F1, F2, F3, F5, F6, F7 and F8 were also run as they stand in the report, appended to a copy of review.test.ts that is removed again: `1 failed | 26 passed (27)`, the one being F8, which is noted and not repaired.

KWS9 against the door without lanes, with the reviewer's loader (it writes no reading): `DOOR_MUTATION=lane ... node tools/kpi/sites/kws9.mjs --gate --sendings 10000`:

```
missed: (c), the solving program; ... (c) real Chromium from 25 addresses: 1000 of 1000 stored (at most 500), held: none; ... a program that solves from 10 addresses: 500 of 500 stored (at most 200), held: none; ... target missed
exit 1
```

## Done when

- `node autobuild/steps/tws18-checks.mjs repaired` and `node autobuild/steps/tws18-checks.mjs ticket` exit 0:

  ```
  tws18-checks repaired: ok
  tws18-checks ticket: ok
  ```

- `pnpm test packages/server/test/sites/door`, `pnpm test packages/server/test/isolation/sites-door.test.ts`:

  ```
  Test Files  7 passed (7)      Tests  118 passed (118)
  Test Files  1 passed (1)      Tests  6 passed (6)
  ```

- `KL_STEP=TWS18S05b node tools/kpi/sites.mjs --only KWS9 --gate` exits 0:

  ```
  KWS9: (a) 0 stored; (b) 94 stored and not suspect; people refused 0, suspect 1, same words twice 0; ... (c) real Chromium from 25 addresses: 500 of 1000 stored (at most 500), held: too_many 500; ... a program that solves from 10 addresses: 200 of 500 stored (at most 200), held: too_many 300; ... target met
  ```

- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each ended with `verify: ok`.
- The full verify, on the final code:

Verify: exit 0 in 1078 s

## Existing cases whose expectation changed (for the reviewer)

Each held the behaviour a finding reports; none was made to accept more than before.

- counters.test.ts, "a flood": 1,000 sums from one address is F1 itself. Now 500 sums and 500 `too_many`; the number of writes is unchanged.
- request.test.ts, "has no prototype, whatever the names": `__proto__` moved to the new case, where it is refused; `constructor` and `toString` stay.
- kws9.test.ts, "says so when there is no Chromium": the verdict is now false (F9). In the first case of the verdict the text has "(at most 500)" added.

review.test.ts is unchanged.

Deviations:
- Answers change in two places, recorded in docs/DECISIONS.md: `too_many` also for a script ticket whose address had its sums, and `bad_request` for a form with `__proto__`. The codes, their form and the order of the checks are as before. `openDoor`, `makeTicket` and `askAgain` can throw a further `TypeError`.
- F2 is not built word for word. The review accepts "a further trust counter"; its frozen case P5 holds an IPv6 sender to five counter keys, so a sixth in the table is not possible. The /56 takes the place of the /64 in the counter over all sites, which is never weaker. The /48, which the finding also names, is counted in memory, so several processes give it more.
- autobuild/SPEC.md, row KWS9, still says of (c) "reported, held only by the limits". A step may not edit it. The trunk should change it to "at most 20 stored from each address, as for a program that solves".
- What stays open, admitted in docs/DECISIONS.md: the count of sums, like the lanes, is by /64, so many networks of one line still get sums from each; people with script behind the address of a robot that used up the sums are refused until the window ends; an IPv6 address with a port and no brackets is counted as written.
- packages/server/src/sites/door/sender.ts is a new file in the owned folder. `createMemoryRateLimiter` (route-limiter.ts) was looked at for the count in memory and not used: it has one limit, window and clock for all its keys, and here each rule brings its own.
- Rule 14: nothing generic was built, nothing searched. Rule 16: no screen, nothing for `autobuild/UI_DEFERRED.md`.
- autobuild/state.json shows as changed in `git status`; it was so before this step began.

Skipped: none.
