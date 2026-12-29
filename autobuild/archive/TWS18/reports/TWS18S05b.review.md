# Review of TWS18S05b · Repair what the review of the door found

Verify: exit 0 in 1103 s

(one full `pnpm verify` through `tws18-checks.mjs verify TWS18S05b`, after the last change outside `autobuild/` and `docs/`: 62,504 passed, 0 failed)

Reviewed by: fable, high (the environment names the model, Fable 5.2; it names no effort, so the effort is the one autobuild/plan.json gives this review)

Read for it: the brief, autobuild/reports/TWS18S05.md, then the diff of the step as an attacker, with packages/server/src/sites/door/** whole, `addressKey`, `clientIp`, `verifySolution` of altcha-lib 2.10, tools/kpi/sites/kws9.mjs and kws9-plan.mjs, the tests of the door and autobuild/reports/TWS18S05b.md. No product code was changed; two test cases were added.

## Found and changed

1. **SHOULD, the memory of the new counts had no case** (`packages/server/test/sites/door/counters.test.ts`). The repairs of F1 and F2 keep counts in the memory of the process (`inProcess` in counters.ts), one row for every address that is asked for a sum and one for every /48 at a site: rows a stranger makes at will. counters.ts says "at most `MAX_REMEMBERED`", and nothing held it; the older memory beside it (`overLimit`) has its case. Without the bound the repair of F1 would trade the thread pool for memory without end (P7). Added "from many senders keeps at most 10,000 counts of its own, the longest untouched goes first": two addresses use up their sums, then 9,999 networks of /48 are counted; the second address is still refused, the first, the longest untouched, was dropped and is asked again. Seen red with the dropping taken out and with a bound of 100 (a changed copy in the tree while the case ran, put back from `HEAD` afterwards); green on the code as it is. 1.5 s.
2. **NOTE, a recorded answer without a case** (`packages/server/test/sites/door/door.test.ts`). docs/DECISIONS.md (F6) says `ticketAnswer` throws `TypeError` for a site without ids when it makes a ticket; the case called `makeTicket`, `askAgain` and `openDoor` only. `ticketAnswer` is now the fourth call of the same case, for all seven holes.

## Each finding, as an attacker

Every probe of autobuild/reports/TWS18S05.md that the step repaired (F1, F2, F3, F5, F6, F7) was run as it stands there, in a file of its own that is removed again: 6 passed. The door and kws9.mjs as they were before the step, against the tests of now: 13 cases red (the step's cases for F1, F2 twice, F3, F5, F6, F7, F4 twice, F9, the two existing cases whose expectation the step changed, and my case of point 1); so each repair has a case that was red before it. The files were put back from `HEAD`; `git status` shows no product file.

- **F1, closed for an address.** `newChallenge` is called in one place, behind `maySolve`. A right proof is checked first. A real challenge of the door with a wrong solution, sent 600 times: 249 sums, then 351 `too_many`, and no derivation on the way (`proofShape` demands `keySignature`, so `verifySolution` takes its path of two HMACs). One address has one row for a rule and cannot push its own row out: a row is dropped only for 10,000 others touched after it. Not closed, and admitted in docs/DECISIONS.md: the count is by /64, so eight networks of one /56 with `max` 1 got 400 sums of 400 asked, and who holds a /48 has 65,536 such counts. Not changed: the only stricter count would refuse people in the same /56 or /48 as a robot, which TWS18S05 rules out for F2 ("never refused for it"), and the builder recorded the choice.
- **F2, closed.** 256 networks of one /56: 10 trusted of 512 (the probe allows 64); of one /48: 50. The /56 takes the place of the /64 in `trust-everywhere`, which can only be stricter, and the frozen case P5 does hold an IPv6 sender to five keys in the table, so the reason given for counting the /48 in memory is true. After 10,001 other senders pushed the row of a /48 out of memory, the /48 was still asked for a sum: `overLimit` remembers it until the window ends, and to empty both memories costs far more sendings than the 25 x `proofAfter` it would win. Worth knowing for TWS8, admitted as "neighbours of a robot": the 256 networks of a /56 share 5 x `proofAfter` trusted sendings over all sites whether a robot is among them or not; on a mobile network that gives each phone a /64, a person without script is then marked suspect. Nobody is refused by it.
- **F3, closed.** The buffer starts with 1 kB and doubles; the limit is still counted on what arrives, before any copy. No path writes past the buffer (`needed` is at most the limit when the buffer grows).
- **F4 and F9, closed.** The run against a door without lanes, with the loader of TWS18S05 and `--sendings 1000` (writes no reading): `missed: (c), the solving program; ... 100 of 100 stored (at most 40) ... 50 of 50 stored (at most 20) ... target missed`, exit 1. The addresses shrink with the sendings (kws9-plan.mjs), so the gate also bites in a small run. No group is smaller and no limit higher than before.
- **F5, closed.** Only the name `__proto__` has the setter a copy by assignment meets; it is refused before the door fields are taken out. The assertion on `Object.prototype` that left the old case with `__proto__` has nothing to hold now that the name is refused.
- **F6, closed.** The error names the missing part and no id.
- **F7, closed** for what can be told from an address; the port is taken off only behind four numbers with dots or behind brackets.
- **F8, noted** as TWS18S05 asks; the refusals are unchanged.

Nothing new found for P1 to P9: no change to a ticket or its signature, no new answer form (`too_many` and `bad_request` as before, through `refuse`), no key, id or address in a new error or key, nothing counted before a ticket holds. A stranger gets others refused only behind the stranger's own address, as before (now also by using up its sums: 50 x `perAddress.max` requests, where the lane already did it with `perAddress.max` solved ones).

## Done when, run by me

- `node autobuild/steps/tws18-checks.mjs repaired`, `... ticket`: `ok` both.
- `pnpm test packages/server/test/sites/door`: 7 files, 118 passed before my change; counters.test.ts and door.test.ts after it: 36 passed. `pnpm test packages/server/test/isolation/sites-door.test.ts`: 6 passed. `pnpm test tools/kpi/test/kws9.test.ts`: 42 passed.
- `KL_STEP=TWS18S05b node tools/kpi/sites.mjs --only KWS9 --gate`: exit 0, `(c) ... 500 of 1000 stored (at most 500) ... 200 of 500 stored (at most 200) ... target met` (the measurement added its row to docs/KPI_LOG.md and wrote autobuild/kpi.json).
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: `verify: ok` each, after my change.
- The full verify: the line at the top; autobuild/reports/TWS18S05b.verify.json is of that run.

Frozen contract files changed by the step: none. `packages/server/test/sites/door/review.test.ts` is unchanged. Nothing was copied from elsewhere, so THIRD_PARTY.md needs no row. No server, browser or measuring process of mine is running.
