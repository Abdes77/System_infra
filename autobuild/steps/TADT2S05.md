# TADT2S05 · Check what was merged

- Mark: after TADM, TADR. They must be in `origin/main`, and `main` merged into this branch, before this step starts (`needs`). The merged code wins
  over this brief for names; the report says where they differ.
- Requirements: Q41.1503, Q41.1519. Print them in full: `node autobuild/steps/tadt2-checks.mjs req Q41.1503 Q41.1519`.

## Outcome

Everyone after this step knows the real names. What the specs promised is held against the merged code line by line, the briefs that wait are
corrected where a name differs, and whatever is missing is known before a line is built on it.

## Read

- `node autobuild/steps/tadt2-checks.mjs part 1 2 4 5 6 7` (the contract file: short names, gate, rules, what the plan settled)
- A1 of `autobuild/SPEC.md` (lines from "### A1. Where the track starts" to "### A2."), and B1
- `packages/server/src/advertising/{binding,index}.ts`, `packages/server/src/advertising/core/{steps,facts,assets,send,apply,outcome,owned}.ts`,
  `packages/server/src/advertising/changes/{claim,record,read-back}.ts`, `packages/server/src/advertising/sync/{structure,figures}.ts`,
  `packages/server/src/advertising/watch/`, `packages/server/src/advertising/limits/guard-input.ts`,
  `packages/server/src/advertising/managed/{extras,door}.ts`, `packages/server/src/advertising/transport/{accounts,reach,fake}.ts`,
  `packages/server/src/advertising/platforms/` (all as merged)
- `packages/server/test/advertising/platforms/shared/`, `packages/server/test/advertising/sim/`, `tools/kpi/ads-bindings.mjs`,
  `tools/ads/live/run.mjs`
- `git show origin/claude/final-build-tads:autobuild/PLAN_REVIEW.md`, "Asks of other tracks"; the briefs `autobuild/steps/TADT2S*.md` of the steps
  after this one
- The steps' own files in `packages/server/test/advertising/platforms/tiktok/`

## Owns

- `packages/server/package.json`, `pnpm-lock.yaml`, `.dependency-cruiser.cjs` (the two dependency lines of A1)
- `packages/server/test/advertising/platforms/tiktok/`
- `docs/DECISIONS.md`

## Do not change

- `autobuild/steps/**` and `autobuild/plan.json`: corrections of the briefs stand in your report, one block per step under `Plan changes needed:`; the
  orchestrator writes them in and runs `replan`
- Every product file: this step builds nothing
- `autobuild/` but for your report and `FINDINGS.md`; `docs/design/`, `docs/plan/`; what "Owns" does not name, unless it had to change and the report
  says so (`Also changed:`).

## Interfaces and what is settled

- **Names**, one line each in `docs/DECISIONS.md` under a line `- TADT2S05: names that differ from the specs:`: every row of A1, every member of
  `AdsBinding`, `ApplyStep`, `ApplyFacts` (Q41.1519), `refuse`, `isRaising`, `assertOrder`, `namedAs`, `identityRefusal`, `onError`,
  `markerSettleMinutes`, `perObjectRate`, `registerNeeds`, `askManager`, `registerManagedExtras`, the task `smart_plus` and how its end is seen,
  `runWith`, `run.ts`, the KPI file form, the frame of the live check, `startWorld`, the traits of TADS's simulated TikTok. "Same" is an answer too.
- **Behaviours**, each looked at in the code and answered with file and line, in the report under `Behaviours:`:
  1. Which entries of Q41.1579 the door holds: the role of `identity_authorized_bc_id`; the opening in `reach.ts`; `call_to_action_id`;
     `/identity/get/` for a managed row (contract 4, isolation). **If `/identity/get/` with our Business Center passes the tenant's door: `STATUS:
     BLOCKED`, a finding for the chain session.**
  2. The points 1 to 10 of Q41.1519, each: there, there under another name, missing. 3. `unknown_budget` waits in `claim.ts`; the need
     `budget_unknown` in `sync/structure.ts` (Q41.1576, 4). 4. TADSS17: the pause of a create that came out different, for every platform, and whether
     nothing is made under it meanwhile. 5. The pause after a failed check before a start: there or not (contract 5.16). 6. Contract 5.12 (campaign
     without a budget of its own), 5.13 (nobody else's campaign is paused), 5.14.
  7. What `askManager` answers when `targetOf` is missing (Q41.1582, 2). 8. Whether TADI and TADC are in `main`.
- **The two dependency lines**: `T('ads-wire-tiktok')` in the line `packages/server` of `.dependency-cruiser.cjs`, `"@erp/ads-wire-tiktok":
  "workspace:*"` in `packages/server/package.json`, then `pnpm install`. They were planned for the first free step and stand here, because TADS edits
  the same files. Our tests then import the package by name.
- **The local pieces give way**: `speaker-types.ts` becomes `export type * from '../shared/speaker.ts';` or goes; `fixture-check.ts` is replaced by
  TADR's `speaker-check.ts`. What TADR's check does not know (dotted names in `unheard.json`, twins, `cursor`) is adapted on our side; what cannot be
  adapted stays as a check of our own beside it, never as an exception in TADR's file.
- The keys in `packages/server/test/advertising/platforms/tiktok/order/*.json` follow the merged `defaultStep` (the one change of expected results
  allowed, contract section 4), each named in the report.

## Done when

- `docs/DECISIONS.md` holds the names; the report answers every point under `Behaviours:` with file and line, and has `Plan changes needed:` with the
  correction for each later brief, or "none"
- TADR's speaker check runs over every operation we speak so far (26 with TADT2S02); nothing the local check found is no longer found (the broken
  speakers of TADT2S03 and S04 run against it)
- our tests import `@erp/ads-wire-tiktok` by name; `node tools/checks/imports.mjs` passes
- these pass: `node autobuild/steps/tadt2-checks.mjs needs tads tadh tadk tadm tadr`, `node autobuild/steps/tadt2-checks.mjs contract`, `node
  autobuild/steps/tadt2-checks.mjs types`, `node autobuild/steps/tadt2-checks.mjs tests packages/server/test/advertising/platforms/tiktok`, `pnpm
  install --frozen-lockfile`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tadt2-checks.mjs scope TADT2S05` exit 0; last,
  **builder only**, `node autobuild/steps/tadt2-checks.mjs save TADT2S05` ends with exit 0, and the report has its line `Verify: exit 0 in <s> s` and
  the lines `Rule 14:`, `Behaviours:`, `Plan changes needed:`

## Out of scope

- Adding what is missing (06, 08, 10, 11 do); any judgement whether another track should have done it: the report says what is missing, the chain
  session decides.

## Review

By an agent that did not see the work, on Opus at high effort. Take ten names and five behaviours at random and look them up yourself. A behaviour
called "there" that is not is the costliest mistake of this step. A reviewer does not run the full `pnpm verify` (contract section 1).
