STATUS: DONE

# TADT2S01: Cases first

316 cases: 70 `order`, 154 `attacks`, 92 `errors`. A pair runs, so no `save` was made and the line about the full run is left to the orchestrator.

## Done when

- **`cases.test.ts`**: `node autobuild/steps/tadt2-checks.mjs tests packages/server/test/advertising/platforms/tiktok/cases.test.ts` -> `Tests 94 passed (94)`, exit 0. It proves:
  - every file has the right form, and ids are unique;
  - every row of the table of contract section 6 has a case, and every step of every case is a row of that table (operation, `after`, `raises`, kinds of ids);
  - a raise stands last, except further `end_day:…` steps;
  - an attack without `control` has `sent` 0 and `stored` false;
  - the five planted broken files are refused with file and id, and six more planted faults as well (an answer to no step, an unknown member, a failure without a code, three attacks that let something out, an unknown class).
- **Every step has a case**: checked in the same test. 06: 63, 07: 11, 09: 75, 10: 18, 11a: 22, 11b: 7, 12: 19, 13: 22, 14: 50, 15: 19, 16: 10.
- **`cases --complete`, `free`, `types`, `contract`**: each exit 0 (`cases: 316`; `types: 0 errors in our files`; `contract: 3 copies`).
- **`node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`**: exit 0 each. `scope TADT2S01`: exit 0.
- **`save`**: not run, because a pair runs (contract section 3).

One check beyond the brief: the 63 door cases were run in a scratch folder, not in the repository, through `checkAccount` and `staysInAccount` of the branch `claude/final-build-tadh`, with the changes of Q41.1579 made by hand: the role `manager`, `call_to_action_id` as an object, the one opening for the ad create, and `/identity/get/` closed for managed rows. 60 gave exactly the expected refusal. The other three, attack-54 to attack-56 (our Business Center at a connected row and through discovery), passed the door. That is the check TADT2S06 has to build where the merged door lacks it.

Rule 14: nothing generic is built here (JSON files and a reader for our own form), so nothing was searched; `node:fs` and `vitest` only, no new package.

Size: 522 + 450 lines (`cases.ts`, `cases.test.ts`); about 12,800 lines of JSON do not count.

Deviations:
- `answers` may be a list (one answer for each time asked) and has `times` and `untilMinutes`. A case may have `readBack` (what a look after a lost or good answer shows), and a step `ids` and `sent`. Without them "running 60 times", "lost twice" and "two reads 15 minutes apart" could not be written as data.
- Order cases have `pausesCampaign`: whether the core pauses the campaign because of this end.
- Attack cases may have `request`, `objects`, `operation`, `inAnswer`, `asked`, `given`. Every door case has its finished request; its body is the text itself, because a member can stand in it twice.
- `sent` 0 for every attack cannot hold for a swap in TikTok's answer, because the honest request has left by then. `asked` counts that one; `sent` counts what leaves with something foreign in it or after it was seen.
- TikTok has no code of class `billing`. Its case is the balance of an account with a shared payment portfolio (`manager.readBalance`).
- `sendResults` names no account in its request, so the swapped account cannot be seen there. Its case is: without `objects` it does not leave.
- `listAccounts` runs in discovery, which names no account; its case is the account of T2 in the list.
- The test reads `packages/ads-wire-tiktok/src/errors.ts` as text, to hold the class of each code against it. Nothing of it is imported.
- For the names of refusals and the members of a change I also looked at the branches of TADH, TADK, TADM and TADS (read only), because the files the brief names do not have them.

Also changed: docs/DECISIONS.md (two lines under the new heading "Final build, track TADT2").

Provides: `packages/server/test/advertising/platforms/tiktok/cases.ts`:
- `orderCases(): readonly OrderCase[]`, `attackCases(): readonly AttackCase[]`, `errorCases(): readonly ErrorCase[]`
- `tiktokCase(id)`: the type follows from the id (`order-…`, `attack-…`, `error-…`); throws for an unknown id
- `parseCases(folder, file, text, ids?)`, `CASE_FILES`, `OBJECT_KINDS`
- types `OrderCase`, `ExpectedStep`, `StepAnswer`, `ReadBack`, `ObjectKind`, `AttackCase`, `ErrorCase`, `ErrorExpect`, `TiktokCase`, `Folder`, `Json`, `JsonObject`

Doubts: the places where two answers stood, and the one taken:
- `<n>` in a key counts from 1, in `ad.videos` for videos and in `ad.images` for covers. The contract says only "position in the media list".
- A mirror without a budget or an end day fails the check before a start (the brief of TADT2S09 says so, the spec does not).
- A start or a raised budget that did not take effect: every check is asked again before the request is sent again.
- "Not made" needs two complete reads 15 minutes apart for campaigns and ad groups too, though they have a `request_id`.
- A budget that never reads back as asked ends `gave_up` after five tries (order-59). The spec names no pause for this, so `pausesCampaign` is false there.
- `budget_raises_itself` pauses the campaign only when the kernel takes the change for lowering. For a raise nothing is sent and nothing is paused.
- `set_bid`: the lowest id among the ad groups that are not removed.
- 40118 at a pause: only "not counted toward lost access". No hold and no task come from it; the alarm `pause_failed` tells staff.
- The first list of a TikTok account that belongs to B and that nobody holds: the first tenant keeps it (Q41.1578, 3), so the case tests the second one.
- Door reasons: `checkAccount` comes before `staysInAccount`, which gives `wrong_account`. For our Business Center at `/identity/get/` of a connected row or in discovery I wrote `other_manager`; no merged code names a reason yet.
- An ended identity proof (`waiting`), a managed account that asks for a list (`not_available`), and in transfers `above_largest`, `too_early`, `no_second_transfer`, `counted_once` and `in_doubt` are my words: no spec gives a code. What binds there is `sent` and `stored`.
- `unseen_spending` is shown for managed accounts too, because the spec makes no exception.

Skipped: none

Verify: exit 0 in 1692 s (1602 test files, 62392 tests)
