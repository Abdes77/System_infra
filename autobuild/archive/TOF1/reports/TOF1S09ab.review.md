# TOF1S09ab · Independent review

Done on 1 January 2027 by an agent that did not see the work, at high effort, on `f7e0b69e2f`. Read: the commit, the brief with `seats.md`, the design (3.5, 4.4, 4.5, 7), the report, and the closing blocks of S07a, S07b and S09a. Single test files were run, two probes of its own (removed again) and seven planted faults. Further points went to the chain session by message, as the rules for a public repository ask.

Verdict: **accepted after the third look: no MUST, and every SHOULD is repaired or decided.** The release together with S09b stays a condition.

| | Finding | What was done |
|---|---|---|
| SHOULD 1 | `apps/client/test/shell-personal.test.tsx`, "shell kinds": the step from a text to none is tested only together with another stage, and the other stage alone already leads to the reading. With a shell that ignores "none", all 20 tests stay green. A company on an offer without an end that pays keeps the stage `ok`, so the case the step is for has no test. Repair: one step with `kindsKey` gone and the same stage | Repaired: a paid step in which nothing but the kinds changes. The planted fault fails now |
| SHOULD 2 | `apps/client/src/views/shell.tsx`, `useConfigFollows`: one reading is asked for at the moment `me` changes. Where `me.get` and `config.resolved` are answered by two processes, the second may still keep the kinds of before (`limits/offer-kinds.ts`, 30 s each). The page then holds the old configuration, and later answers of `me` carry the same text, so nothing reads it again until something else changes or the configuration is used anew. Within one process the kinds are right, but the plan's features have a memory of their own (`middleware/runtime.ts`) and may be older than the kinds in that one reading; the shell compares only `personal.*`. Display only: the server decides by its own. Repair: read once more when the 30 s are over, or let `config.resolved` say which kinds it was made with and compare the two. Otherwise say it in `docs/ARCHITECTURE.md` and in the report | Repaired: the shell reads the configuration once more 35 s after other kinds; the test answers the first reading with one of before |
| SHOULD 3 | `docs/design/part-42.md` 4.5 and 7 say that staff change one company on an offer by an override. In the code an offer's limit wins over the override and over the plan (`applyTrial`, `packages/server/src/middleware/allowance.ts`), and its switched-off features over a feature override. In a trial that ends with the trial; on an offer without an end it lasts until the company pays, so neither `overrides.setLimit` nor `overrides.setPlan` gives such a company more users or records. Built before this step, reachable from it on. Repair: decide which holds, then change the code in a step of its own or the two lines of the design, and tell staff on the page or in the runbook | Decided by the chain session: the code stays, and the design, the runbook and the staff page say what is built. The change is TOF1-F3 in `autobuild/FINDINGS.md` |
| SHOULD 4 | The report says "on an older page … until it is loaded anew" but not how long a page of today takes: `me` is asked every 30 s, with `changes.feed` every 5 minutes, and the feed does not carry the kinds. So a colleague's open page may follow a payment after about 5.5 minutes. `docs/ARCHITECTURE.md` lists what `useConfigFollows` follows, and the kinds are missing there. Repair: both texts | Repaired: `docs/ARCHITECTURE.md` and the report say about 2 minutes, with the change feed about 6.5 |
| NOTE 1 | `packages/server/src/api-keys/access.ts`, `withKeyAccess`, says that no access of a person is kept and clears each part, but not `kindsKey`. Nothing reads it there today. One line `kindsKey: undefined` keeps the sentence true | Repaired |
| NOTE 2 | A workspace without a configuration gets the empty access and still a `kindsKey`. The comment of `MemberAccess.kindsKey` is then not exact; it does no harm | Left |
| NOTE 3 | `plans.save` may lower the fewest seats of a plan below what a published offer with a card allows, and says nothing. The signup refuses fewer seats then, so nobody gets more than they pay for, but staff are not told. The query of 7.TOF1-3 finds such offers; it could be run again after such a change | Left |
| NOTE 4 | `docs/HUMAN_TODO.md` 7.TOF1-3 lets staff accept an offer as it is. Since this step every later change of what such an offer gives is refused until its number of users is lowered (`card_seats`), and so is offering an earlier version like it again. One sentence there, and one on `card_seats` in `docs/RUNBOOK.md`, "Make a trial offer" | Both texts added; one word of the first is not exact (second look) |
| NOTE 5 | `apps/admin/test/trials-versions.test.tsx` shows `card_seats` at the field of `records.count`, a pair the server never sends. The field of `seats` would be the true case | Left |

## Found right

- **`kindsKey` and the policy:** one value, read once in `accessFor`, makes both, in a preview and a preview as roles too. `me.get` and `device.open` are the only answers with it, both through the request path. A support session goes the same way. An API key cannot call `me.get`, and the portal has its own access without it. A lazy or repeated access is built from the context before it, so no old text stays. A reading that fails gives the kept answer to both. The order, doubles and "all" are right.
- **The shell:** no loop; several changes in one answer are one reading; another user's first `me` leads to none; an older server that never sends the value changes nothing; a locked workspace asks for nothing.
- **`card_seats`:** new, as a draft, published, as a version and offered again; the card switched on while the stored number of users stays; no number of users, zero, and no card. It agrees with what the signup asks (`offer_seats`). The plan's row is locked at a save. At `reoffer` it is not, which can only give the result of the two acts one after the other. The start values have no offer with a card.
- **`not_yet`** is in no code, test or text of the offers any more. `no_export`, `required` and `out_of_range` stay and are tested.
- **Existing tests:** the cases of `small-plan.test.ts` are in `small-plan.ts` with the same steps and the same expectations; only names changed. The seats of one case in `versions.test.ts` went from 2 to 1, as `seats.md` asks. None is weaker.
- **Documents:** the three lines of `docs/DECISIONS.md` and 7.TOF1-2 are true. No offer is named in code, the texts come from the catalogue, no left or right.

## Planted faults

| Fault | Result |
|---|---|
| The shell does not compare `kindsKey` | 1 of 20 fails |
| The shell ignores a text that becomes none | **all 20 pass** (SHOULD 1) |
| The kinds are not sorted | 1 of 9 fails |
| `me.get` leaves `kindsKey` out | 1 of 9 fails |
| `reoffer` does not ask for `card_seats` | 1 of 21 fails |
| `card_seats` also refuses the same number | 2 of 21 fail |
| `card_seats` also for an offer without a card | 4 of 21 fail |

## Not checked

- No browser suite, no whole package, no `pnpm verify`; the numbers under "Runs" of the report were not repeated.
- SHOULD 2 and SHOULD 3 are read from the code, not shown by a test with two processes or with a company that has an override.
- The sign-up, the meter and migration 5998 (reviewed with S09a); S09b and S09c.

## Second look

At the repairs, uncommitted on `f7e0b69e2f`. Run: `shell-personal.test.tsx` (22 pass), `trials/versions.test.ts` (22 pass), six planted faults and one probe, all taken out again. No MUST.

**Right:**

- **The second reading.** No process can hold the kinds or the features of before when it is made: both are kept 30 s, and `me` told the new ones after the change. It ends with the shell, and another user gets none from it. A text that changes twice starts the time anew, so there is one later reading, after the last change. A locked workspace asks for nothing. A change of the stage alone still has one reading only, as before this step.
- **What a plan allows an offer** (`planIssues`) is asked again by the plan as it is now, when an earlier version is offered again and when an ended offer is made active. At a save nothing is asked less than before.
- **Locks.** `reoffer` takes the plan's row `for share` (8), then the family (10) and its rows (11), which is the order in the header of `4201_offers.sql`. `plans.save` and `plans.setFeature` lock that row `for update`, so they and `reoffer` wait for each other and never cross. Read from the code; no test holds it.
- **Texts.** ARCHITECTURE, DECISIONS, RUNBOOK and the report say what the code does. The times are right as upper bounds.

| | Finding | What was done |
|---|---|---|
| SHOULD 6 | One more case in which an ended offer is made active is to be asked by the plan as it is now. It went to the chain session by message | Repaired, with a case in `trials/versions.test.ts` |
| NOTE 6 | `docs/HUMAN_TODO.md` 7.TOF1-3: "its dates changed; any other change … asks for at most `seat_min` users". The number of uses can be changed too. Better: "can still be ended, and its last day and number of uses changed; any change of what it gives …" | Repaired |
| NOTE 7 | No test holds that the later reading is given up when the kinds change again within 35 s. Without it there would be one reading more, nothing worse | Left |

| Fault | Result |
|---|---|
| The shell ignores a text that becomes none | 1 of 22 fails |
| No second reading | 2 of 22 fail |
| The second reading also for another user | 1 of 22 fails |
| The time is not given up at the next change | all 22 pass (NOTE 7) |
| `reoffer` does not ask for the export | 1 of 22 fails |
| An ended offer is made active without being asked | 1 of 22 fails |

## Third look

Read only, at what changed since the second look; nothing was run. No MUST, no SHOULD.

**Right:**

- **SHOULD 6.** An ended offer is made active only by the version that new visitors get (`CONFLICT`, `stale`), before anything is written, and that version is asked by the plan as it is now. Ending an offer, changing its numbers and making a version are not touched. The staff page shows an ended offer without a save, so nobody meets the new refusal there. The case of the test also compares the rows before and after.
- **SHOULD 3.** Part 42 (4.5 and 7), the runbook, the sentence on the staff page and TOF1-F3 agree with `applyTrial`: what the offer names wins over the plan and over an override, and what it does not name stays as the two say. A prospect offer made before the signup is a way that exists.
- **NOTE 6** and the closing of TOF1-F1 are true.

| | Finding | What was done |
|---|---|---|
| NOTE 8 | The sentence on the staff page (`planTab.delay`) names the override only. On the same tab staff change the plan, and the offer's limits win over that too; the runbook and the design say so | Done: "win over the plan and an override" |
| NOTE 9 | `autobuild/handoff/TOF1/HANDOVER.md`, line 36, still says that the part of S09ab on offers with a card is not built | Done |
