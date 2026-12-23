# TADF2S05 · [after TADR] Check what was merged, and correct the plan

First step after the pause: `origin/main` holds TADS, TADM, TADH, TADK and TADR and is merged into this branch.

## Outcome

Everything the later steps rely on was looked up in the merged code, each difference is written down, and each later brief that no longer fits is named with its correction. The chain
session corrects the briefs and replans from this report before TADF2S06 starts.

## Read

- `autobuild/steps/TADF2-common.md`; the report `autobuild/reports/TADF2S04b.md` ("For TADR:") and `autobuild/reports/TADF2S04d.md` ("Free half:")
- `autobuild/PLAN_NOTES.md`, "Does not fit" and "Asks of other tracks" (for this step only)
- `node autobuild/steps/tadf2-checks.mjs req Q41.1503 Q41.1519 Q41.1545 Q41.1546 Q41.1548 Q41.1552`; the spec's table "Lines this track adds to lists another track keeps"
- `packages/server/src/advertising/`: `binding.ts`, `core/{steps,facts,send,apply,outcome,owned}.ts`, `changes/{claim,order,read-back,outside}.ts`, `plans/{launch,end-days}.ts`, `limits/guard-input.ts`,
  `sync/{structure,figures}.ts`, `managed/settings.ts`, `platforms/*.ts`, `transport/{accounts,reach,page}.ts`; `packages/server/test/advertising/platforms/shared/*.ts`
- `docs/DECISIONS.md`: only the headings "names that differ from the specs" of TADS, TADM and TADR (`grep -n`)

## Owns

- `docs/DECISIONS.md`
- `PT/speaker/types.ts`, `PT/speaker.ts`, `PT/speaker/*.ts`, `PT/speaker-check.ts`, `PT/speaker*.test.ts`, `PT/unheard.json`
- `PT/merged.test.ts`

## What to settle

1. **Q41.1519 part by part**: each member of the three interfaces and each of the 11 points: built, under which name, or missing. `refuse` and what its error looks like for `onError`.
2. **The money facts**: `facts.account.spentMinor` (from the account's own figures or a sum of campaigns: deleted campaigns are then missing) and `shareLeftMinor`; the campaign's end day from its ad sets (latest, null when one has none) in
   guard, `outside.ts` and `facts.campaignRow`; `ourLegalName`; `perObjectRate`.
3. **Rounded budgets**: TWD and CRC have two digits with us and none at Meta, BHD and JOD three and two. Does the read-back, and does `outside.ts`, take the rounded budget for ours?
4. **The former bid** of a campaign: does any fact say whether it has a cap now (`bid_no_way_back`)?
5. **The door**: `PT/merged.test.ts` runs `checkAccount` and `staysInAccount` over every build fixture of the 27, the four and the two of `metaAds`, managed and connected, as Q41.1552, 3 says; the path of the hidden Instagram account is refused.
6. **The speaker**: `PT/speaker/types.ts` becomes an import of TADR's types; TADR's `speaker-check` replaces the local one where it can do as much. What it cannot (`HEARD_AS`, names for one fixture, `look`, `refusalOf` before the simulated platform)
   stays local and is named.
7. **Which lines** of the spec's table `main` holds already (the cap with a launch, the start that waits, only the newest cap, the read before the daily comparison, `100/1504018`, the needs).

## Done when

- `docs/DECISIONS.md` has the heading "TADF2: names that differ from the specs" with one line for each difference, or the line that there is none
- `node autobuild/steps/tadf2-checks.mjs needs`, `untouched`, `types`, `scope TADF2S05` pass; `node autobuild/steps/tadf2-checks.mjs tests packages/server/test/advertising/platforms/meta/merged.test.ts` and `T` pass
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0; the full `pnpm verify` ended with exit 0
- the report has `Verify: exit 0`, `Checked:` (points 1 to 7, each with file and line), `Missing behaviour:` ("none", or what, whose, and which steps wait for it) and **ends with `Plan changes needed:`**: every step from TADF2S06 on
  by its id, with "as written" or the exact correction of its brief, owned files, commands and size

A missing behaviour of Q41.1519, `shareLeftMinor` or the end day from the ad sets is `STATUS: BLOCKED` after all other points are done: it is TADS's or TADM's to build.

## Out of scope

- Repairing or adding anything in the core.

## Review

By an agent that did not see the work: look up six of the names and all of point 2 yourself.
