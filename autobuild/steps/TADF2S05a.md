# TADF2S05a · [after TADR] Compare with what was merged, and correct the plan

First step after the pause: `origin/main` holds TADS, TADM, TADH, TADK and TADR and is merged into this branch. Documents only.

## Outcome

Everything the later steps rely on was looked up in the merged code, each difference is written down, and each later brief that no longer fits is named with its correction. The chain session corrects the briefs and the frozen cases named here and replans before TADF2S05b starts.

## Read

- `autobuild/steps/TADF2-common.md`; of the reports only the labels `For TADR:` (`autobuild/reports/TADF2S04b.md`) and `Free half:` (`autobuild/reports/TADF2S04d.md`)
- `autobuild/PLAN_NOTES.md`, "Does not fit", "Departs from the spec" and "Asks of other tracks"
- `node autobuild/steps/tadf2-checks.mjs req Q41.1519 Q41.1545 Q41.1546.3 Q41.1548`; the spec's table "Lines this track adds to lists another track keeps"
- `docs/DECISIONS.md`: only the sections "names that differ from the specs" of TADS, TADM and TADR (`grep -n`)
- below `packages/server/src/advertising/` the exported signatures and head comments (`grep -n "^export"`), not whole files, of: `binding.ts`, `core/{steps,facts,send,apply,outcome,owned,objects}.ts`, `changes/{claim,order,record,read-back,outside}.ts`, `plans/{launch,end-days}.ts`,
  `limits/*.ts`, `sync/{structure,figures}.ts`, `managed/settings.ts`, `platforms/*.ts`; and `packages/server/test/advertising/{sim/meta.ts,platforms/shared/*.ts}`

## Owns

- `docs/DECISIONS.md`

## What to settle

1. **Q41.1519 part by part**: each member of the three interfaces and each of the 11 points: built, under which name, or missing. What a refusal looks like for `onError`.
2. **Money facts.** `facts.account.spentMinor`: **from the figures at the level of the account?** A sum of campaigns loses one that was deleted at Meta, and the first limit then fails every day. `shareLeftMinor` filled when the change is sent; the campaign's end day from its ad sets; `ourLegalName`; `perObjectRate`.
3. **The step in doubt.** How does the read-back find the step again: does it ask `nextStep` with today's `now`? Then a reading older than 60 seconds would give `cap_before:2` or `dsa_read:2` in place of the `cap` or `dsa_set` that is in doubt.
4. **What counts as a person's change** in `changes/outside.ts`: a budget rounded in TWD, CRC, BHD, JOD; the address `https://fb.me/` that a lead ad reads back (Q41.1550, 4).
5. **The bid now**: how the last applied bid of a campaign is read from the journal (`create_campaign`, `set_bid`), and how a change by a person would show.
6. **The simulated Meta** (`sim/meta.ts`): does its limit stop spending, refuse an amount below what is spent, start its count anew (at the first limit, late, on the 1st), show an old reading after a change, count 10 changes a day, refuse prepaid accounts? What is missing is `PT/run/cap-world.ts` of S10.
7. **The frame of TADR**: `HEARD_AS`, names for one fixture, `look`, `refusalOf` before the simulated platform acts, lists without a marker; planted faults per platform; the names of the readings in `autobuild/kpi.json`.
8. **`order.json` against the core**: each member of `facts`, each step with `from: 'core'` and each `after`. A case that is wrong is not changed here: it is listed, with the clause.
9. **Where S07 works**: the place that ends a start after a failed check, the place that cancels old changes, `shareLeft`, `pauseCampaign` and the causes it takes, the table in `watch/resume.ts` that says what ends a pause, and which of the spec's lines `main` holds already. Where a note of a change for staff is written (Q41.1550, 5; Q41.1546, 6).

## Done when

- `docs/DECISIONS.md` has the heading "TADF2: names that differ from the specs" with one line for each difference, or the line that there is none
- `node autobuild/steps/tadf2-checks.mjs needs`, `untouched`, `scope TADF2S05a` and `T` pass
- the report has `Checked:` (points 1 to 9, each with file and line), `Missing behaviour:` ("none", or what, whose, and which steps wait) and **ends with `Plan changes needed:`**: the cases to correct, then every step from TADF2S05b on by its id, with "as written" or the exact correction of its brief, owned files, commands and size

`STATUS: BLOCKED`, after all other points are done, when one of these is missing: a behaviour of Q41.1519, `shareLeftMinor` when the change is sent, `spentMinor` from the account's own figures, the end day from the ad sets. They are TADS's to build.

## Out of scope

- Any code (S05b), and repairing or adding anything in the core.

## Review

By an agent that did not see the work: look up six of the names and all of points 2 and 3 yourself.
