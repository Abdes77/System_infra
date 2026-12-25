No changes needed.

I changed no code, test or document, so, as `autobuild/steps/TSCH2-common.md` says for that case, I did not run the full `pnpm verify` again. The builder's line (`Verify: exit 0 in 1367 s`) is the builder's; I did not reproduce it. My own runs are below.

**Order of reading:** I did not keep the brief's first rule. My first command printed the builder's report together with the brief, before I had findings of my own. So this review is not blind to it. I chose the lines to break myself and ran every one below.

## What I checked

- The whole diff, and the code it guards: `booking-callers.ts`, `offers.ts`, `holds.ts`, `book.ts`, the calendars' `busy.ts`, `sync.ts`, `link.ts` and `provider.ts`, the tools, the guard, `generate.ts`, `meeting.ts`.
- Each of the 14 titles against its assertions. The cases run on the real test database, through the real procedures, job handlers and outgoing gate. Faked are the calendar vendors, Calendly and the model; `book.ts` is wrapped only to make a cancel fail in case 13.
- TSCH's cases are unchanged (the diff removes only import lines). No second world or vendor fake was made. No frozen file changed.
- `inertLine`: the characters go before the cut and before links are broken; `plainLine` is unchanged.
- `prompt_leak`: one measure for the core prompt and the parts. Without the dash an item is two characters shorter against the limit of 60; I compared all sentences of both texts, and none that was measured before is lost.
- The threat model row, the two `docs/DECISIONS.md` lines and the ids.

## Guards broken, one at a time, and restored

Each made its case fail:

| Case | What I broke |
| --- | --- |
| 3 | the offer's key is the lead instead of the conversation |
| 4 | `cancelBookings` takes every confirmed booking of the tenant (fails at the assertion of the title) |
| 5 | `cancel_meeting` takes `lead_id` from the model (fails at the assertion of the title) |
| 6 | the limit of one booking per caller |
| 7 | B's run reads the connection through A: the vendor was called, and the case saw it |
| 8 | `connect` and `choose` read the connection through A |
| 9 | the access token in the path of the call record |
| 12 | the grant `customize`; separately, the feature `schedule.calendars` |
| 13 | the take-back after a refused reply |
| 14 | no calendar check in `bookSlot` |
| `guard-booking.test.ts` | `generate.ts` does not pass `provided.parts` |

This covers two gaps the builder's report names: case 12, and "A's connection is never called for B" in case 7. It also reaches the title's own assertion in cases 4 and 5. I broke nothing for cases 1, 2, 10 and 11; for those I read the code and the assertions only.

## Runs, on the unchanged code

- The brief's test command, with all of `packages/scheduling` and TINB3's `guard.test.ts` added: 28 files, 501 tests passed.
- `node tools/verify.mjs --only typecheck` (from the cache), `--only lint`, `--only check`: ok.
- `node tools/checks/findings.mjs --schema`, `pnpm check:selftest`: ok.
- `pnpm kpi:k1 --gate`: 0 leaks, 2549 cases. `pnpm kpi:k2 --gate`: 100 %, 13003 of 13003.

## Noted, not changed

- **Low:** `inertLine` removes exactly the ranges the brief names. Other invisible characters (U+00AD, U+2060, U+061C) stay, so a host name split by one of them is not broken. Whether a calendar would still make a link of it I did not test. The brief fixes the list, so widening it is a decision for a later step.
