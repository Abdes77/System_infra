# TADT2S05 · Check what was merged

- Mark: after TADM, TADR. They must be in `origin/main`, and `main` merged into this branch, before this step starts (`needs`). The merged code wins
  over this brief for names; the report says where they differ.
- Requirements: Q41.1503, Q41.1519. Print them in full: `node autobuild/steps/tadt2-checks.mjs req Q41.1503 Q41.1519`.

## Outcome

Everyone after this step knows the real names. What the specs promised is held against the merged code line by line, the briefs that wait are
corrected where a name differs, and whatever is missing is known before a line is built on it.

## Read

- `node autobuild/steps/tadt2-checks.mjs part 1 2 4 5 6 7` (the contract file: short names, gate, rules, what the plan settled)
- **`autobuild/steps/TADT2S05.names.md`**: the table of names, made just before you by another agent (contract section 8). Trust its "same"; look up
  its question marks yourself
- `autobuild/archive/TADS/PLAN_REVIEW.md`, "Bindings, TADO, TADC, TADK asks", and in the same archive `steps/TADS-part-a.md` and section 7 of
  `steps/TADS-contract.md`: which step of TADS built what
- **`autobuild/steps/TADT2S06.door.md`**: what the door in `main` holds for TikTok, tried on 24 December 2026 at `60cd040ec`. What it shows to be there
  is not looked up again, only what changed in `transport/` since then
- `Plan changes needed:` in `autobuild/reports/TADT2S04.md`
- A1 of `autobuild/SPEC.md` (lines from "### A1. Where the track starts" to "### A2."), and B1
- `packages/server/src/advertising/{binding,index}.ts`, `packages/server/src/advertising/core/{steps,facts,assets,send,apply,outcome,owned}.ts`,
  `packages/server/src/advertising/changes/{claim,record,read-back}.ts`, `packages/server/src/advertising/sync/{structure,figures}.ts`,
  `packages/server/src/advertising/watch/`, `packages/server/src/advertising/limits/guard-input.ts`,
  `packages/server/src/advertising/managed/{extras,door}.ts`, `packages/server/src/advertising/transport/{accounts,reach,fake}.ts`,
  `packages/server/src/advertising/platforms/` (all as merged)
- `packages/server/test/advertising/platforms/shared/`, `packages/server/test/advertising/sim/`, `tools/kpi/ads-bindings.mjs`,
  `tools/ads/live/run.mjs`
- the briefs `autobuild/steps/TADT2S*.md` of the steps after this one
- The steps' own files in `packages/server/test/advertising/platforms/tiktok/`

## Owns

- `packages/server/package.json`, `pnpm-lock.yaml`, `.dependency-cruiser.cjs` (the two dependency lines of A1)
- `packages/server/test/advertising/platforms/tiktok/`
- `docs/DECISIONS.md`

## Do not change

- `autobuild/steps/**` and `autobuild/plan.json`: corrections of the briefs stand in your report, one block per step under `Plan changes needed:`; the
  orchestrator writes them in and runs `replan`
- Every product file: this step builds nothing. `autobuild/steps/TADT2S05.names.md`: a wrong line is named in the report
- `autobuild/` but for your report and `FINDINGS.md`; `docs/design/`, `docs/plan/`; what "Owns" does not name, unless it had to change and the report
  says so (`Also changed:`).

## Interfaces and what is settled

- **Names**: from the table, only those that differ, one line each in `docs/DECISIONS.md` under a line `- TADT2S05: names that differ from the
  specs:`; and where the entry type of `platforms/index.ts` lets the readiness of a platform learn `transfersPassed` (TADT2S08 needs it; when there is
  no place, say so under `For the chain session:`).
- **Behaviours**, each looked at in the code and answered with file and line, in the report under `Behaviours:`:
  1. The door (Q41.1579, contract 4 and 5.7). In `main` already, by `TADT2S06.door.md`: the role of `identity_authorized_bc_id`, the opening for an ad
     with several videos, `call_to_action_id`, `/identity/get/` with our Business Center refused at every tenant's door. Run the recorded requests of
     the wire and the cases of `attacks/door.json` through `checkAccount` and `staysInAccount` once more on the merged code, and name each answer that
     differs from that file. Then answer:
     - Every path of our binding, the three of the button and `readFixedBudget` among them, against the closed list `TIKTOK_CALLS` in `reach.ts`. Known
       to be missing: `creative/cta/recommend/`, `creative/portfolio/create/` and the member `asset_ids`. TADT2S06 adds them, not you.
     - Is TADM's row of `sendManager` for `/identity/get/` there, and did TADMS07b close that path for managed rows with every `identity_type`?
     - Does the core hand over `objects` with **every** request of a managed account, an empty list too?
     - **The lead file**: settled on 24 December 2026, in the brief of TADT2S16: `[form]` for the request that makes the task, `[form, task]` for the
       file, and `owned` says yes to a task only when the reader's own state holds it for the same tenant, account and form. TADI and TADS build it. Say
       whether it is in `main`, with file and line.
     - **`owned`** answers by kind and id for every platform (order 456): the shape in the code, and that a video's id is no answer for a form's.
     - **What TADS and TADM promised us on 25 December 2026** (their step ids; names may have moved): the kind of the account, managed or connected, in
       every fact (TADSS07b, 09b); the places of every ad group, also for a raise and a later end day (07b, 09b, 15d); the platform's own country of a
       place, `placeFound` (04b, 07b, 09b); `owned` by kind and id and `LeadTaskPort`, which says no until TADI fills it (10d); judged again after
       waits, bound 55 minutes (10c); a failed read is not "no budget" (10b, 14, 14b, 22b). TADM: the row and the closed path for `/identity/get/`
       (TADMS07b), `linkedIdentity(db, accountId)` (16a), no transfer while the wire takes a wrong pair of currency and digits (19b). TADR:
       the shapes of contract 5.30 and 5.31, one by one. Each: there, there under another name, or missing.
     - **From the board, order 545** (name each under `For the chain session:` when it is so): two account caps proposed on one day with the same
       `moreMinor` get the same change key (TikTok has no such cap, so our run does not meet it); and a fee or a tax is booked as our cost, never through
       `bookSpend` against the customer's prepaid money (contract 5.26: TADT2S13 proves it).
     - **For contract 5.28**: where `watchSpend` is asked again before a raise, and whether a raise that waited over 60 minutes is judged anew.
     What is missing stands under `For the chain session:` too.
  2. **The points 1 to 10 of Q41.1519**, and what contract 5.16 calls TADS's: the wait of `unknown_budget`, `budget_unknown`, `budget_unreadable`,
     `created_twice`, the pause of a create that came out different with nothing made under it, the stops read again, `pauseCampaign`,
     `pauseAfterFailedCheck`. Each: there, there under another name, or missing. **One of them missing: `STATUS: BLOCKED`, with the exact need.** A
     binding never builds it.
  3. How the guard's input and `budgetNeeds` see a person's campaign with budgets on its ad groups, and whether the end of one complete reading of ad
     groups can be told from the rows (contract 5.12).
  4. No job sends `setStatus` for a campaign that is not `ours` (contract 5.13).
  5. Whether a merged table has a place for the first reading of an unlisted difference (contract 5.14); else 4198 adds the column. 6. What
     `askManager` answers when `targetOf` is missing (Q41.1582, 2). 7. How a change that waits with a need of `onError` learns that TADM's task
     `smart_plus` ended (TADSS16b: "or when the need ends"). 8. Whether TADI and TADC are in `main`.
- `accountOf` of the wire answers null for `GET /bc/industry/get/` (TADM-F34, TADMS07c): by `wire.ts` that is right, the request names no account. TADM
  changes `account-of.ts` with its operation `listTrades`; look that nothing else of ours throws there where null is meant.
- **The two dependency lines**: `T('ads-wire-tiktok')` in the line `packages/server` of `.dependency-cruiser.cjs`, `"@erp/ads-wire-tiktok":
  "workspace:*"` in `packages/server/package.json`, then `pnpm install`. They were planned for the first free step and stand here, because TADS edits
  the same files. Our tests then import the package by name.
- **The local pieces give way**: `speaker-types.ts` becomes `export type * from '../shared/speaker.ts';` or goes; `fixture-check.ts` is replaced by
  TADR's `speaker-check.ts`. `unheard.json` is written from the `unheard` of the parts (contract 5.19). What TADR's check does not know (dotted names
  and names for one fixture in `unheard`, as `sendResults` has; twins; `cursor`; an answer that is CSV, where the header is compared and not JSON; the
  part of a recorded request that names a task, made with `SpeakerPart.recorded`) is adapted on our side; what cannot
  be adapted stays as a check of our own beside it, never as an exception in TADR's file.
- The keys marked `provisional` in `packages/server/test/advertising/platforms/tiktok/order/*.json` follow the merged `defaultStep` (the one change of
  expected results allowed, contract section 4), each named in the report; the mark goes.

## Done when

- `docs/DECISIONS.md` holds the names; the report answers every point under `Behaviours:` with file and line, and has `Plan changes needed:` with the
  correction for each later brief, or "none"
- TADR's speaker check runs over every operation we speak so far (27 with TADT2S02); nothing the local check found is no longer found (the broken
  speakers of TADT2S03a, S03b and S04 run against it)
- our tests import `@erp/ads-wire-tiktok` by name; `node tools/checks/imports.mjs` passes
- these pass: `node autobuild/steps/tadt2-checks.mjs needs tads tadh tadk tadm tadr`, `node autobuild/steps/tadt2-checks.mjs contract`, `node
  autobuild/steps/tadt2-checks.mjs types`, `node autobuild/steps/tadt2-checks.mjs tests packages/server/test/advertising/platforms/tiktok`, `pnpm
  install --frozen-lockfile`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tadt2-checks.mjs scope TADT2S05` exit 0; last,
  **builder only**, `node autobuild/steps/tadt2-checks.mjs save TADT2S05` ends with exit 0, and the report has its line `Verify: exit 0 in <s> s` and
  the lines `Rule 14:`, `Behaviours:`, `For the chain session:`, `Plan changes needed:`

## Out of scope

- Adding what is missing (06, 08, 10, 11 do); any judgement whether another track should have done it: the report says what is missing, the chain
  session decides.

## Review

By an agent that did not see the work, on Opus at high effort. Take five names of the table and every behaviour of point 2, and look them up yourself.
A behaviour called "there" that is not is the costliest mistake of this step. A reviewer does not run the full `pnpm verify` (contract section 1).
