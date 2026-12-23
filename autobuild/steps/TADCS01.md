# TADCS01 · What was merged, and the later briefs

- Mark: **after TADI** (with TADS, TADK, TADH) in `main`, merged here. **Written before that merge**: first run `node
  autobuild/steps/tadc-checks.mjs names`: it prints what TADCS01 found to differ; the merged code wins over this brief. A
  behaviour that is missing: `STATUS: BLOCKED` with the exact text, never a stand-in.
- Requirements: Q41.1721, Q41.1702. Print them: `node autobuild/steps/tadc-checks.mjs req Q41.1721 Q41.1702`

## Outcome

It is known, name by name and behaviour by behaviour, what TADK, TADH, TADS and TADI really gave, and every later brief that
says something else has its corrected sentence, ready for the track session to put in.

## Read

- the rules and types this step needs: `node autobuild/steps/tadc-checks.mjs part 1 2 3 4 5 6` (of
  `autobuild/steps/TADC-common.md`; "section" and "default" below mean its sections and the points of its section 4)
- autobuild/SPEC.md: "Where the track starts" whole
- `packages/server/src/advertising/{index,binding,jobs,wire}.ts`, `core/{send,clock,alarm,assets,objects,owned}.ts`,
  `accounts/routes.ts`, `report/`, `leads/binding.ts`, `transport/index.ts` (exports and comments);
  `packages/server/src/origins/`
- the platform migrations 4100 to 4159 and the tenant ones 4110 to 4159; `packages/db/src/ads-lists.ts`;
  `packages/jobs/src/{registry,schedules}.ts`; `tools/ads/platform-switch.mjs`
- of docs/DECISIONS.md (2.4 MB: never open it whole) only the lines `grep -nE "^- TAD[SI]S" docs/DECISIONS.md` finds;
  autobuild/specs/part-41/NOTES.md section 8, what came after 23 December 2026
- every brief `autobuild/steps/TADCS*.md` after this one: "Owns" and "Interfaces"

## Owns

- `docs/DECISIONS.md`
- `packages/server/test/advertising/results/*.test.ts`
- `packages/server/src/advertising/results/*.ts`

## Do not change

- `packages/server/test/advertising/results/attacks/`: frozen, written before the code; the specification of every later step
- `packages/server/test/advertising/results/oracle.ts`, `oracle/`, `planted.json`: frozen, the second opinion
- what "Never edited" in section 3 lists, unless "Owns" names it; in `autobuild/` only your report, `FINDINGS.md` and what
  "Owns" names

## Interfaces and what is settled

- A small script in `.tmp/`, deleted afterwards, imports each module and prints which names of the spec's table are missing; its
  output stands under `Names:`.
- **To be checked in the merged code, one line each under `Behaviours:`**:
  1. **The event `origin.consent.changed { typeId, recordId }`** is sent by TADI itself (its step TADIS05a), in the transaction
     of the change, when a consent is `denied` (also through `recordOrigin`) and at every `setOriginConsent`. The gate looks for
     it. Missing, sent after the commit, or not in one of these cases: **`STATUS: BLOCKED`** with what is missing. This track
     adds nothing to `origins/`.
  2. `originsForResults(tx, typeId, recordId)`: which columns; does it work in a write transaction; are `country`, `consent`,
     `landed_at`, `click_ids`, `platform_lead_id` there.
  3. Who calls `noteRate`: `callWire` itself or its caller; if itself, how Google's "too new" (class `rate`, 6 hours) is kept
     away from it.
  4. `callWire`: its four answers, the reasons of `not_sent`, its closed list (`sendResults`, `createConversion`,
     **`tieConversion` from an optional member of the binding**), what it answers when the binding lacks one, and how a target's
     id passes `owned` (`noteAsset` kind `dataset`; Microsoft's name as id). `tieConversion` missing: no blocker here, but the
     first line under `For the chain session:` (TADCS10b cannot be built without it).
  5. Routes: the kind `target` (TADS's `4119`); the arguments of `ads_route_put` and `ads_route_remove` with the claim id;
     `ads_route_since`; whether `held_since` stays when an account is closed and connected again; that TADI's `matchRoutes` and
     TADS's `tidyRoutes` leave `target` alone.
  6. `noteConversion` beside `noteAsset` (TADSS10a): its arguments; that a structure read neither removes nor overwrites its
     row. `facts.conversions` (asked by TADL2): that it reads `ads_assets` of kind `dataset` with a key `results:…`, and what it
     makes of a target that is gone.
  7. `registerOutcomeFigures(provider, { gives })`, several providers added up, and that TADI registers with `gives: ['leads']`.
  8. `ADS_DUE_KINDS` and `ADS_ALARM_CODES` with their newest migration (numbers and all values: TADCS07 extends them);
     `our_mistake` and `billing` among the codes; who limits an alarm to once a day.
  9. Where the countries a campaign ran in stand (plan or mirror), for `campaignCountries`; none found: null, which means
     protected.
  10. `readLeadTarget`: type and the fields for e-mail and phone; the options of the tool that switches platforms; the function
      for the billing stage; `dueLimit`; the mark that tells a managed from a connected account (default 32); how an origin
      shows an ad group that is not among our objects yet (default 33).
- `main` may have changed what the free half stands on: its tests run here again; a seam is mended in our own files.
- `Plan changes needed:` names brief, wrong sentence, right sentence, also where a step grows or shrinks. **Do not edit briefs
  or the plan.** Another name that is missing while nothing does the same: `STATUS: BLOCKED` with the exact text, never a
  stand-in.

## Done when

- the ten points answered, each with file and line
- one DECISIONS line per name or behaviour that differs, under the heading `### TADC: names that differ from the spec` at the
  end of docs/DECISIONS.md: later builders read only this section (`tadc-checks.mjs names` prints it), so it has to stand alone
- the tests of the free half pass on the merged `main`; both `db:migrate` commands run with 4160 after theirs
- these pass: `node autobuild/steps/tadc-checks.mjs needs tadk tadh tads tadi consent-event`, `node
  autobuild/steps/tadc-checks.mjs tests packages/server/test/advertising/results`, `node autobuild/steps/tadc-checks.mjs scope
  TADCS01`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0; the report has `Rule 14:`, `Provides:`,
  `Deviations:`, `Names:`, `Behaviours:`, `Plan changes needed:`, `For the chain session:`, and no line `Verify:`: **the full
  `pnpm verify` is made after you by the track session (section 1), never by you**

## Out of scope

- Any new code; mending another track's file.

## Review

By an agent that did not see the work, on Opus at high effort. Take points 1, 3, 4 and 5 and answer them yourself from the code
before you read the report. Then look for a brief whose names no longer exist and that the report does not mention. Do not run
the full `pnpm verify` (section 1).
