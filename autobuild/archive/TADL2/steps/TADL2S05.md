# TADL2S05 · [after TADM, TADR] Check what was merged

- **[after TADM, TADR]** Starts only when TADM (with TADS, TADK and TADH) and TADR are in `origin/main` and merged in
  here.
- Requirements, in full: `node autobuild/steps/tadl2-checks.mjs req Q41.1503 Q41.1504 Q41.1519 Q41.1588`

## Outcome

It is known, name by name, what TADS, TADK, TADH, TADM and TADR gave; the later briefs' corrections are written down;
the speaker runs in TADR's frame.

## Read

- autobuild/steps/TADL2-contract.md (all of it: gate, rules, folders, reviews)
- autobuild/SPEC.md: "A1", "Lines this track adds to lists another track keeps", "Asked, and what happens without it"
- all briefs TADL2S06 to TADL2S21 of autobuild/steps/
- the exports and comments of
  `packages/server/src/advertising/{binding,core/*,changes/*,limits/guard-input,accounts/*,managed/*,platforms/*,capacity/*}.ts`
  and `transport/{index,reach,request,accounts}.ts`;
  `packages/server/test/advertising/{sim,managed/sim,platforms/shared}/`; `tools/kpi/ads-bindings.mjs`,
  `tools/ads/live/run.mjs`
- docs/DECISIONS.md: `grep -n "names that differ" docs/DECISIONS.md`; the reports of TADS, TADH, TADM and TADR in
  autobuild/archive, lines `Provides:`

## Owns

- docs/DECISIONS.md: "TADL2: names that differ from the specs", one line per difference
- packages/server/test/advertising/platforms/linkedin/speaker-types.ts (removed), speaker.ts and speaker/*.ts (their
  import), fixture-check.ts, hear.test.ts, say.test.ts

## Do not change

- briefs and plan (name the change; the session replans); TADR's files; any product code
- what contract section 3 lists; under autobuild/ only your report and FINDINGS.md

## Interfaces and what is settled

- **Q41.1519 part by part**: each member of `AdsBinding`, `ApplyStep`, `ApplyFacts`, `ErrorVerdict`, `refuse`, points 1
  to 10: there, there under another name, or missing (with a one-line test in `.tmp/` that shows it).
  `facts.conversions` and `tieConversion` in `callWire`: there or not; without them S10 makes no `tie:` step. Whether
  `fineWhen` is asked for a `transient` error (outcome unknown): if not, ask TADS for it here.
- **At `c4575f279` TADS's briefs named none of Q41.1519** (`open_group`, `readBack`, `carry`, `onError`, `namedAs`,
  `facts.conversions`): the comparison is made on the merged code, and the full list goes to the chain session.
- Does the core's rule for `DATE_TOO_EARLY` (a new `start_day`, `again`) keep to creates? A `start` refused so must not
  come again for ever.
- `live.json` through TADR's `readLive`; `raising.ts` assigned to TADR's types.
- **The exception of Q41.1588** in TADS's `core/steps.ts`: compare its lines with the spec, one by one; each line broken
  alone must throw. Missing or wider than the spec: `STATUS: BLOCKED`.
- **What S07, S08 and S09 are to build**: for each line of the spec's list say "there, only check" or "missing".
  `partial` before `open_group` and `settlePartial`; the empty group; the pause refused with `invalid`; the two codes;
  the door's three entries, `DELETE` of an account included.
- What TADS took for every platform is there: `created_twice`, the pause of a create that came out different, stops read
  again before each raising step, the mirror from `keep().object`.
- **The speaker**: `speaker-types.ts` goes, its import is `../shared/speaker.ts`; `fixture-check.ts` gives way to TADR's
  `speaker-check.ts` when that finds everything ours finds; what it lacks (`SAME_REQUEST`, `unheard.json` with paths,
  `changed.json`, `alike.json`, `lost.json`) stays ours and is run beside it, and is named for the chain session.
- The verdict of `errors.ts` and the bid types of S06a fit TADS's types: assign them once in a file below `.tmp/` and
  run `tsc` over it (the server's `tsconfig` covers `src` only).
- The commands of the later steps in `autobuild/plan.json` exist with these arguments: list each that does not.
- The corrections of cases that the free steps left for now (`docs/DECISIONS.md`, track TADL2): make them, one line
  each.
- Run the whole free half once in the merged tree.

From the review of S09 (isolation): the door compares ids without their kind. Check that the core's `owned` answers by kind and id, as the lines "for `TADL2S05`" in
docs/DECISIONS.md, track TADL2, say; if it does not, that goes to the chain session, and no `tie:` step is built before it does.

Read TADK's "Ready message" (`autobuild/archive/TADK/reports/TADKS19.md`, 25 points for callers) and say for each point that concerns a binding where the merged code keeps it:
before a raise is sent `watchSpend` is asked once more with the raise in `inFlight`; a refused cut becomes a pause; a change leaves within 60 minutes of its verdict; the 10 %
margin of the rates. Settle where the proof of a US place (S10) comes from in the merged code: LinkedIn's answer, never the plan's label.

Reserve for surcharges abroad (chain session, 25 December 2026, board orders 534 and 545; money): at LinkedIn TADS must hold back the dearest rate of its table, whatever places the
plan names, because a member with an American profile is served abroad too. If the merged TADS holds back nothing, say so to the chain session; S13 then ends `BLOCKED`.

TADS's plan (15614b35d on `claude/final-build-tads-e`, `PLAN_REVIEW.md`, "Asked by the bindings and the screens") names what it takes for LinkedIn: the exception in
`core/order-of-steps.ts` (TADSS09c), the settling of a half-done start (TADSS15d; then TADL2S07 only checks it), `owned` by kind and id (10d), `facts.foundPlaces` with the
platform's own label, `readBack` also for `after: 'repeat'`, `DATE_TOO_EARLY` again for creates only (16), "lowers" as `spendEffect` in `facts.effect` (null is strict), LinkedIn's
row `reserveOnly` of 5 % (07c, 13b), seen by a binding only in `facts.account.shareLeftMinor`. Compare each with the merged code.

## Done when

- the report has `Names:`, `Q41.1519:` (member by member), `Exception:`, `Plan changes needed:` (step, old sentence, new
  sentence; or "none") and `For the chain session:`
- docs/DECISIONS.md has a line per difference
- the speaker runs with the types of TADR's frame; every test of S04a and S04b still passes
- `pnpm test packages/server/test/advertising/platforms/linkedin` and `pnpm test packages/ads-wire-linkedin` pass
- the gate's `scope`, `report` (`Names:`, `Q41.1519:`, `Exception:`, `Plan changes needed:`, `For the chain session:`)
  and the three `--only` phases pass; last, builder only, the full `pnpm verify` ends with exit 0 and the report has its
  line `Verify: exit 0 in <s> s`

## Out of scope

- Building what is missing (S06 to S12).

## Review

By an agent that did not see the work, Opus, high. Check ten names yourself, all that are marked "differs", and the
exception line by line.
