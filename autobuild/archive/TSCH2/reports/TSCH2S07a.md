STATUS: DONE

Verify: exit 0 in 1367 s

1,512 test files passed, 28 skipped; 57,862 tests passed, 50 skipped. Nothing ran beside it. After it no code or test changed: only the line in `autobuild/FINDINGS.md` and this report were written. (An earlier full run of the step ended with exit 0 in 1,384 s; it was made again because the attack file changed after it.)

New test time: 13.7 s

(From the JSON report of that run: the 16 added cases of `isolation/schedule.test.ts` and the two new files. The first version took 17.2 s; two cases now run the job's handler directly instead of emptying the tenant's whole queue first.)

## Done when

- **Full verify:** the line above. `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check` each ended `verify: ok` on the final code.
- **`pnpm test packages/server/test/isolation/schedule.test.ts packages/server/test/schedule packages/server/test/procedures/schedule-calendars.test.ts packages/scheduling/test/text-invisible.test.ts`:** 22 files, 376 tests passed. Both new files exist. The gate's count of distinct `it('TSCH2 attack <n>:` titles is 14.
- **`pnpm kpi:k1 --gate`:** `K1: 0 leaks (2549 cases, 0 failed; tenant tables covered 98 of 98; tenant procedures covered 229 of 229; tenant jobs covered 50 of 50)`, exit 0.
- **`pnpm kpi:k2 --gate`:** `K2: 100% (13003 of 13003 matrix cases pass, 0 fail ...)`, exit 0.
- **`node tools/checks/findings.mjs --schema`:** `findings ok: ...`. **`pnpm check:selftest`:** `selftest ok: 203 fixtures of 37 checks`.
- **New test time:** the line above, within the budget of about 15 s.

## What was built

- **Attack cases 1 to 14** in `packages/server/test/isolation/schedule.test.ts`, 16 cases (13 is three). They use the existing world, calendar fake, Calendly fake and scripted model steps. TSCH's 12 cases are unchanged.
- **`inertLine`** removes U+200B to U+200F, U+202A to U+202E and U+2066 to U+2069 before the text is cut and links are broken. `plainLine` is unchanged.
- **`prompt_leak`** also measures the prompt parts of the turn; `generate.ts` passes `provided.parts`. TINB3's guard tests pass unchanged.
- **One row** at the end of the boundary table of `docs/THREAT_MODEL.md`.

The cases found no hole in the booking tools, the calendar job or the procedures. The only repairs are the two the brief names. No open finding, no `docs/HUMAN_TODO.md` item.

## Do the cases fail without their guard

I broke 22 guarded lines, one at a time, ran the case, and restored the line. Every one made its case fail:

| Case | What was broken |
| --- | --- |
| 1 | the tool takes the tenant from the model's input |
| 2, 3 | the offer check always says yes; the offer's key is not compared |
| 4 | the caller's key is not compared in `callerBookings` |
| 5 | the tool takes the lead from the model's input |
| 6 | the limit of one booking per caller |
| 7 | the refusal's code is not stored |
| 8 | `choose` takes any calendar; `connect` skips the "no such connection" refusal |
| 9 | the sign-in URL goes into the audit row |
| 10 | a third key in the cached spans |
| 11 | no `inertLine`; the location is sent; invisible characters stay |
| 13 | the feature check, the binding check, the draft rule, the take-back, the naming of the booking, the job's feature |
| 14 | the cache counts only while the sync works; no calendar check in `bookSlot` |

What this does not show, for the reviewer:

- **Case 12 was not tried this way.** Its guards are the grant and the feature in the contract.
- **Case 7, "A's connection is never called for B"** rests on the fake receiving no request. I broke only the stored code, not the tenant's own read of the connection.
- **Where a tenant filter has row-level security beneath it** (cases 1, 2, 7) I did not remove the two layers one by one.
- **Cases 1, 4 and 5** failed at an earlier assertion than the one their title is about, because the broken line already stopped a booking.
- **After these runs** cases 3, 5, 6, 7, 10 and 14 were edited (later time slots, so a half hour passing during a run cannot make them fail; the handler run directly). I repeated the breaks for 7 and 10, and the first of the two for 14; not the others.

## Deviations

Deviations:

- **`prompt_leak` ignores the dash of a list item, for the core prompt too.** Almost the whole booking part is a list, so a reply that quoted its sentences without the dash passed the old measure. It is still one measure for both and only stricter. A `docs/DECISIONS.md` line says so.
- **Case 11:** a record's text field refuses `\n` and `\r`, so the hostile name uses U+2028, a vertical tab and a bell instead.
- **Case 13** needs a cancel that fails, so the file wraps `book.ts` with a switch, as `calendars-flow.test.ts` does.
- **Small helpers for a scripted turn** are written again in the attack file, because those of `ai-tools.test.ts` and `calendars-flow.test.ts` are not exported and both files are protected.

`inertLine` removes exactly the brief's characters. Other invisible ones (U+2060, U+00AD, U+061C) stay in the text.

Reuse: nothing generic was needed, so no package search.

Skipped: none.

UI deferred: none.

For the chain session: nothing broken was found outside this track. `autobuild/FINDINGS.md` has the time of the full run (TSCH2-07a-1).
