# TSI1S12a: independent review of the guard "a content is checked once"

Verdict: **approve**. No MUST. Two SHOULD, both in files the step owns; neither can be reached with the definitions and rows that exist today.

Reviewed as the tree is at 2a3b07aa6: `packages/automations/src/content.ts`, `choose.ts`, `packages/server/src/automations/memory.ts`, and `with-version.ts` where it uses them. The four files are unchanged since dfb879ba2 (the merges of main did not touch them). No product file was changed by this review.

## Findings

1. **SHOULD. `packages/automations/src/content.ts:134-150`, read at `:94` and `:191-192`.** Class: a remembered verdict that rests on rules the definition does not hold itself. "Fixed" is proven for the own members `parts` and `toolNames` only. A rule that is read from a member the definition or a part does not own (answered by a trap, or inherited) is not covered, and a definition with no own `parts` counts as fixed (`:141-143`, `member === undefined`). A verdict given under such a rule is remembered after the rule is gone. The earlier review lists it under "Known and left" and says it cannot be repaired in this file; it can.
   Repair, tried in a scratch worktree: `hasFixedRules` asks for `parts` as an own list, keeps a copy of the rules made from the own members only (parts without a prototype, `toolNames` or an empty list), and `checkContent` judges by that copy when the definition is fixed. All 956 tests of `packages/automations/test` pass with it, and the two ways tried are closed. Add one test for each: a rule answered by a trap, and a rule that is inherited.
   Reach today: none. Every registered definition comes from `defineAutomation`, which answers a plain frozen copy, and whoever can build such a definition already runs code in the process. No tenant or permission border is crossed, so it is not a MUST.
2. **SHOULD (small). `packages/server/src/automations/memory.ts:223-234`.** Class: concurrent first asks. Runs that begin together each fetch and each judge the same content: 30 runs gave 30 fetches and 30 judgings. Nothing wrong reaches a run (each object is judged by the same definition, the last one is kept, later runs share one object). Only the cost of a cold start grows. Repair: keep the running fetch per key, number and hash, and let the others wait for it within their own time limit.

## Noted, outside this step

- `packages/server/src/automations/with-version.ts:269`: the limits of the staff are handed in as a known, empty list, so a limit with a staff value is passed over (class: a `most` or `output` limit that does not refuse). That is what `autobuild/steps/TSI1S06.md` rule 5 orders until TSI2 reads the list of part 43; design 5.6 ("without any known list the act is refused") holds only from then. `never` limits have fixed values and are not concerned.
- `memory.ts:226`: the hash that binds a content to its row is the column's, not computed from the content. Unchanged by this step (brief rule 3). Now that a content is judged when it arrives, comparing `contentSha256` there would cost one hash per arrival; a matter for a later step of the track.
- A refused content stays in the memory without a time limit and is not asked for again while it is among the 200. Right as long as a row with the same hash never changes, which the platform function promises.

## What was attacked, and what held

- **Not judged, or judged as something else:** a copy, a spread, a proxy around a judged object, a proxy that answers another value for one part, an object that inherits from a judged one, a row whose `content` is a getter (judged first, unjudged second). Each is judged anew or refused.
- **Another automation, definition or format:** a second definition with the same key and stricter rules; two automations with the same number and hash; a judged content whose head now says another format, `returned` or `refused`; the switch `base`. The format and `isOut` are asked before the memory in every pick; the memory compares the definition object.
- **Changed after it was judged:** assigning, defining, deleting, changing the prototype, every change of a list throw. The list handed in is copied, so changing it afterwards changes nothing. A run cannot change what the next one gets.
- **A verdict that outlives what it depended on:** deployment (the memory dies with the process; "code and its text stay together" is asked in every pick); the definition (identity; only when its rules cannot change, see finding 1); a format upgrade (`register.ts` writes a new number); limits (`checkContent` reads none; `limitsRev` is compared in every pick).
- **Key collisions:** `key number` and `key tenant` cannot collide: keys of `defineAutomation` hold no space, the number is a whole number checked by `isHead`, the tenant id is cast to `uuid` by the platform before anything is remembered, and states and contents are two maps.
- **Growth:** `WeakMap` and `WeakSet` in the kernel; 200 contents and 10,000 states on the server, the oldest dropped (number 1 of 250 was asked again, the newest was not).
- **A row written anew:** another hash is fetched and judged anew; an old answer that arrives late replaces the new one in the memory, and the next run fetches again (cost only).
- **Error as pass, pass as error:** `checkContent` answers `ok` only with its own object; a fetch that fails keeps nothing; a content that is `null`, half or of the wrong kind is refused in every run.
- **State cannot be read:** the version in use of the remembered state up to 5 minutes (4 min: version 2; 5 min and 1 ms: the base); another tenant that never read: the base; a half state and a number that is no whole number: the base. The log line holds a code, never the text of the error.
- **Hard limits in `with-version.ts`:** a `never`, an `output` or a `most` with a fixed value, a missing fact and an unknown act are refused and the answer goes to the automation; nothing of this step touches it.
- **Honest tests:** five faults planted in the worktree kernel each fail tests of `judged.test.ts`: any frozen object is trusted (7), trusted by key (1), every definition counts as fixed (3), the content read twice (1), the format asked after the memory (3). No existing test was changed by the step.

## Commands

| Command | Result |
| --- | --- |
| `pnpm exec vitest run packages/automations/test/{judged,content,choose,surface}.test.ts` | 40 passed |
| `flock /tmp/tsi1-tests.lock pnpm exec vitest run packages/server/test/automations/{judged,unreadable,with-version}.test.ts` | 78 passed |
| attack script on the kernel (`node`, 14 cases) and on `withVersion` with a stand-in platform (`tsx`, 10 groups, no database) | as written above |
| scratch worktree: five planted faults, then the repair of finding 1 with all tests of `packages/automations/test` | each plant fails; repair: 956 passed |

Not run: `pnpm verify`, the two KSI gates, K1, K2, browser suites. The worktree is removed. Frozen contract files changed: none. No copied file.

## Second look, 117376d33

Verdict: **finding 1 is closed; nothing was opened; the tests are honest.** Checked only `packages/automations/src/content.ts`, its tests, and the optional `failureCodes` of `define.ts` and `contract.ts`.
- `fixedRules` asks for `parts` as an own list and judges a fixed definition by `ownCopy`: the own data only, objects without a prototype, lists as real lists. `def.parts` and `def.toolNames` are no longer read for such a definition, so neither a trap nor an inherited member is a rule. It also closes a way I had not named: a list in a part that answers `includes` itself.
- Tried again: my two ways (a rule answered by a trap, a rule inherited) and three more (tools, a member of a part, how a list is asked) are judged true and remembered by the kernel of 2a3b07aa6, and refused by this one. The other cases of the first kernel script answer as before.
- The two new cases of `judged.test.ts` fail with the old `content.ts` put back (worktree, removed) and pass now. No test was loosened: `shape.test.ts` only allows the new optional member.
- `failureCodes`: optional, a list of different codes of small letters and `_`, at most 40 long, frozen with the rest; `checkContent` does not read it, so no verdict depends on it. Five bad forms are refused by `define.test.ts`.
- Commands: `pnpm exec vitest run packages/automations/test` (959 passed); `flock /tmp/tsi1-tests.lock pnpm exec vitest run packages/server/test/automations/{judged,unreadable}.test.ts` (38 passed); the kernel attack script on both kernels. Finding 2 (concurrent first asks) is not part of this commit and stands as a SHOULD.
