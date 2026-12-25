# Plan review of track TADB (Microsoft wire)

22 December 2026. Three read-only critics (Opus at high; the completeness critic runs in place of
Fable, a line for `autobuild/FABLE_OWED.md`, written by TADBS15). One round. The findings use the
step numbers of the first plan; the plan now has 17 steps, TADBS01a to TADBS15.

Rulings that decided conflicts: `CLAUDE.md` (a full `pnpm verify` before every report on code or tests),
`autobuild/CHAIN_E.md` differences 9 (contract file), 10 (`pins.mjs`) and 11 (`maxResults` measured).

## Completeness and architecture

1. MUST `setIntent` has no source for its id: applied (`readTargets` gives the intent with its id; a test feeds it on).
2. MUST intent in the same request: applied (Microsoft's guide checked: its default is added in any case). Order set, read, set intent, read; open point in TADBS01b, with what TADBS08 changes if it finds otherwise.
3. MUST `TimeZone` missing: applied (page checked: deprecated, yet "Add: Required").
4. MUST language mapping has no owner: applied (TADBS04, `languages.ts`; the list from TADBS01a; an empty list is `All`).
5. MUST answer of a successful change undefined: applied (`changeResult` in TADBS04, open point, fixtures).
6. SHOULD lifetime budgets, ad types: applied (TADBS05, TADBS07, fixtures).
7. SHOULD `maxResults`: applied by CHAIN_E difference 11: measured at the longest accepted values, non-ASCII goal names included. Every accepted entry then fits, so `request_full` is gone; more entries than `maxResults` are refused.
8. SHOULD duplicates, null value, `gclid`, same `ctx`: applied (TADBS11, TADBS09).
9. SHOULD auto-tagging: applied (open point, note, out of scope for TADB2, hand-over).
10. SHOULD `createAccount` members, aggregator role: applied (now in TADBS05).
11. SHOULD `leads` column: applied (`ConversionsQualified`, `Conversions` where a level lacks it, live check).
12. SHOULD token in a download address: applied (`downloadRequest`, `throws` fixtures, hardening).
13. SHOULD `WireNote` undefined: applied (TADBS02, `src/note.ts`).
14. SHOULD housing, employment, credit: applied (notes, DECISIONS, for TADK and TADA).

## Step design

1. MUST `pins.mjs`: applied (one line without a comment, as difference 10 asks, so that TADT's line is the same).
2. MUST `WireNote`: applied, as above.
3. MUST TADBS11 needs TADBS04: applied.
4. MUST test counts per file: applied (`tests file:n`; a total only in the last three code steps).
5. MUST loader unguarded: applied (compare functions proved in TADBS03a; `changed` watches `fixtures.ts`).
6. MUST tests not typechecked: applied (`include` has `test`).
7. SHOULD gates open during a review: applied (checksum of the gate script in every step's first check; `scope` compares what judges the track, and the frozen tests, with HEAD, not with the init commit, so that a committed replan or merge of `main` passes).
8. SHOULD TADBS03 in three steps: applied as two (TADBS03a, TADBS03b), because every step costs a full verify run.
9. SHOULD `csv-parse` entry: applied (`browser/esm/sync` fixed, test without `Buffer`).
10. SHOULD accepted cases of the import test: applied.
11. SHOULD fault in earlier code: applied (a rule in every building brief; fixture corrections under "Owns").
12. SHOULD acceptance failure loses the documents: applied (documents need TADBS13 only; replan, not block).
13. SHOULD wall-clock tests: applied (bytes are counted).
14. SHOULD weak gates: applied (`surface` checks the module's exports; K6 states the limits the gate proves, and the shell size is compared in the build report).
15. SHOULD spec, acceptance split, archive: applied (SPEC outline, the older `verify` entry named, `autobuild/checks/` to the archive, no gate script in the HOWTO).

## Model, effort and cost

1. MUST TADBS01 too big: applied (two steps, `curl` and the REST part only).
2. MUST TADBS03 too big: applied (two steps, small `ctx`).
3. MUST exact comparison of our own texts: applied (own messages stay out of fixtures).
4. MUST no full verify in fixture steps and acceptance: not applied, because `CLAUDE.md` asks for `pnpm verify` before any step is reported; the chain session confirmed it for every step that changes code or tests.
5. MUST reviewer of the purity guard: applied (opus, medium, with its one task).
6. SHOULD no full verify in the build steps: not applied, for the same reason.
7. SHOULD waiting for verify: applied for the way of waiting. Not applied: a second form of the report line (it is written only for a run that exited 0), and two runs in place of three (a known fault of `main` can cost one).
8. SHOULD sonnet for 07 and 12: applied for TADBS07. TADBS12 is joined with TADBS05, which stays on opus because its other half decides what the spending guard sees.
9. SHOULD package read four times: applied (no review of the joining step; attack 9 in TADBS13).
10. SHOULD places file in the wrong step: applied (TADBS10).
11. SHOULD page comparison by risk: applied (reviewers of TADBS01a and TADBS01b).
12. SHOULD acceptance on haiku: applied.
13. SHOULD documents at medium: applied.
14. SHOULD commands for large files: applied.

## Validator

One warning: "TADBS04: brief is over 140 lines". Answer: it is one step, six small files that every
operation shares, with their interfaces written out; about 60 of its lines are the rules and the verify
instructions that every brief repeats. A split would cost another full verify run and separate what has
to agree (request, account check, errors).

The replan below adds four more of the same warning (TADBS05, TADBS06, TADBS08, TADBS11). Same answer: more than 60
lines of each are the repeated rules and verify instructions; the added lines settle shapes, not more work.

## Replan of 22 December 2026, after TADBS01b

Before TADBS02 was built. No step, order, check, model or review changed; the briefs, `autobuild/SPEC.md` and the
research document were made to agree. New source: Microsoft's MIT client `msads` 13.0.31, read as text.

- Settled by it: the bare fault body, 200 with partial errors, the `Type` names of bid strategies and of the setting for Microsoft's
  own texts, the separator `, `, a radius as text, `null` for a refused telephone extension.
- Still open, with the careful reading built: the answer of a change (`{}` is `unknown`), lists that are `null` (unreadable), the
  day of a report row, an old `TargetCpa`, `ConversionsQualified` in an account without it, `findAccounts` without a marker.
- Briefs changed: TADBS03a to TADBS13 and TADBS15. TADBS02 and TADBS14 already agreed.
- Interfaces changed in the briefs of both sides: `changeResult(response, member, count)`, `toVendorZone(iana, use)`,
  `setTargets` with `hasPlace`, `readTargets` with `inForce`.

## Correction of 22 December 2026 (after TADBS06)

TADBS06 was blocked by a fault of the plan's scope check, not by its code (docs/DECISIONS.md, "TADB
orchestrator"). The check accepts files identical to what the chain session's branch delivered. The
blocked step and the five that were skipped with it have new ids ending in `b`; contents, checks,
models and reviews are unchanged.
