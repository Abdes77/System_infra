STATUS: DONE

# TADL2S01: cases first

1,104 cases in seven files, a reader and a test of the data. No product code.

## Done when

1. **`cases.test.ts` proves the data.** `pnpm test packages/server/test/advertising/platforms/linkedin`: `Tests 29 passed (29)`. It proves:
   ids unique and in the form `<file>-<n>`; every member filled; `step` by the pattern `TADL2S\d\d[a-z]?` and after S01; every operation is one of
   `wire.operations`, `manager.<name>` or `EXTRAS` (read from the real wire); every action kind of Q41.1587; all 90 pairs of words, for a group and
   for a LinkedIn campaign alone; every goal with every bid of Q41.1592; each of the 30 operations in `attacks.json` with the account swapped in the
   input, the request and the answer; `raises: true` only on the last step. Beyond the brief: each line of the exception is broken by a path its base
   case has, and every answer of `errors.json` is read by the real wire as the class, code and outcome the case names.
   Five faults planted in the data (a raising step too early, a missing pair, a missing attack, a missing bid row, a wrong class) were each found by one failing test.
2. **Each required step has a case, and the seven files are there.** `node autobuild/steps/tadl2-checks.mjs casefiles`: `tadl2-checks casefiles: ok`.
3. **The step's tests pass.** Command and result as under 1.
4. **`TADL2-4` stands in docs/HUMAN_TODO.md**, after `TADF-2`.
5. **Cases per file**

   | File | Cases | Steps that run them |
   | --- | --- | --- |
   | order.json | 70 | S10, S11, S15 |
   | start.json | 350 | S06a, S07, S08 (S11 runs the file too) |
   | killed.json | 81 | S07, S11, S14 |
   | end-days.json | 101 | S06a, S10, S11 |
   | bids.json | 60 | S06a |
   | errors.json | 110 | S06a, S08, S10, S11, S14, S15 |
   | attacks.json | 332 | S09, S10, S11, S12, S15, S16, S17 |

6. **Gate.** `tadl2-checks.mjs free` and `scope`: ok. `pnpm install --frozen-lockfile`: exit 0. `node tools/verify.mjs --only typecheck`: ok in 56.6 s;
   `--only lint`: ok in 10.3 s; `--only check`: ok in 110.2 s. The full run:

Verify: exit 0 in 1480 s

62,279 tests passed, 48 skipped, none failed. An earlier full run was killed after 294 s when the container restarted (SIGTERM, no failed test seen); it counts for nothing and was run again from the start.

The types of the tests were checked once with a config below `.tmp/` that extends `packages/server/tsconfig.json`: exit 0. The config was removed.

Rule 14: no search was made; the step is data of this platform, a reader of 50 lines and a test. The one dependency added is our own package `@erp/ads-wire-linkedin`.

Provides: in `packages/server/test/advertising/platforms/linkedin/cases.ts`: `type Case = Readonly<{ id: string; step: string; from: string; title: string; given: Readonly<Record<string, unknown>>; expect: Readonly<Record<string, unknown>> }>`; `casesFor(step: string): Case[]`; `casesOf(file: string): Case[]`; `EXTRAS` (seven names, `as const`). Also the dependency lines of `packages/server` on `@erp/ads-wire-linkedin`. What each member of `given` and `expect` means stands in `about` of each file.

Left out: seven things the spec does not settle, or that no case can hold; each is for the step named.
- A plan without a daily budget, an end day or a place: it must be refused before anything is sent (Q41.1508, 4), but no code is named (S10).
- `set_budget` and `set_end_day` with no LinkedIn campaign at all in our mirror: only "two or more" is settled (S11).
- `set_status` `removed` when the read of the word itself says that the object is gone (S11).
- An end day under a group that is gone, as a question to `groupRefusal` alone; as a whole change the empty `under` refuses it (S06a).
- The wait for a picture exactly at 30,000 and at 600,000 ms (S10).
- A lowering end day refused with one of the two codes of Q41.1590, 4: the bold sentence covers it, the text speaks of budgets only (S08).
- An answer of LinkedIn of class `policy`: the wire gives that class to no answer, so its two cases have none.

Deviations:
- The JSON was written by throwaway scripts outside the repository, from tables typed by hand (the start tables line by line). No expected value was taken from code of the wire or a binding.
- The roles of `objectIds` have `ad`, and those of the attacks `lead`, beside the six of the brief: `setStatus` and `deleteDraft` name an ad, `sendResults` a lead.
- `order.json` has `expect.inputs` as well: the table says `paused` and `active`, and the steps alone would not hold that.
- A few cases have no list of steps: the waits of a picture, and the calls for results, which are no change.
- After a stop, `expect.end` is `ended`: whether the core writes `refused` or `cancelled` is TADS's affair.
- My first tests and `--only` phases overlapped with the full run of TADL2S02 in its own tree. My own full run was alone behind the lock.

For the reviewer and TADL2S05: six choices stand in docs/DECISIONS.md under TADL2S01. Two of them could turn out otherwise in the merged code.
- `start` answered with `billing` leaves the change `waiting`, counted and not paused.
- An upload to the address of another picture is refused by the door. Nobody has checked that the door does this; TADL2S09 would have to build it.

Skipped: none; the step has no live check.

Size: 0 + 489
