# TUI04S01d: independent review of the repair for default formulas (Fable)

Independent review (docs/REQUIREMENTS.md section 12); I wrote none of it and did not see the work.
Subject: the uncommitted change of 31 December 2026: `shownBy` in `upgrade-check.ts` of
`packages/server-admin` follows what a default's formula reads; its two tests; clause 10.7 of
docs/contracts/configuration.md and its record line in `docs/DECISIONS.md`.

Verify: not run (I was told to run no full verify; the tests of the area are below). In one
sentence: the repair is right and complete, clause 10.7 is true against the code, both tests turn
red on their fault; two small things are wanted before it is recorded as reviewed.

## Judgement of the clause (docs/contracts/configuration.md 10.7)

- The four widened places are true: (a) and (c) for a run as the triggering user, the condition of
  a service role, and the notices. Tried on pairs of stacks, at depth (a default over a computed
  field over two references, a default on the far type, a number pattern dated by a field with a
  default, a computed field over a default), for an unchanged workflow, a changed one, a watched
  trigger field, and one of staff's alone under a default the tenant gave.
- The run as a role and the conditions were true before and stay so: they go through
  `effectivePolicy`, which knew defaults already. `reaches` of a notice was empty for a field with
  a default before the repair and now names the hidden field, as the clause says.
- All three kinds of `docs/contracts/permissions.md` 3.10 are followed. A default reaches no
  further than its own record: its purpose allows no path, rollup or record variable
  (`PURPOSE_RULES`, `packages/records/src/formula/plans.ts`); such a formula has no plan (six
  tried), so a default's plan has no `needs` and `deps` is all it reads.
- Nothing is refused that should pass: a fixed default, one that reads less, one that was there
  before, a source the workflow reads already. A default that reads another field or system name
  than before is refused for that one, as a computed field is.

## Findings
1. **Medium, open: the record line names a review that does not exist under that name.**
   `docs/DECISIONS.md` line 19844 has `review: autobuild/reports/TUI04default.review.md`, and
   `node tools/checks/frozen.mjs --reviewed` fails on it; the check allows no dot in the name, so
   it cannot name this file. Wanted: this report also as
   `autobuild/archive/TUI04/reports/TUI04default.review.md`. The sha256 of the line is right.
2. **Test gap, low, open: no test holds `reaches` for a field with a default.** With the repair
   line out, `role-condition-notices.test.ts` stays green (15 of 15) while the notice loses what
   it reaches. Wanted: one case there, a condition on a field that gets a default over the hidden
   field, and the same through a computed field over it.
3. **Low: texts that still name two kinds.** `upgrade-check.ts` lines 16, 285, 516, 618 and 747,
   the head of `role-condition-notices.test.ts` and `docs/THREAT_MODEL.md` line 191 say "a computed
   or numbered field": not false, but short of the code. Line 168 there is 123 characters long.

## Planted faults and commands
- The default line out: 1 of 149 red (the new default test). The line that reports each reference
  walked out: 1 of 149 red (the two-references case). Files put back, sha256 equal to my copies.
- `pnpm exec vitest run packages/server-admin/test/upgrades`: 149 passed. About 30 scratch pairs
  of stacks in a test file, deleted. No full verify, browser suite or commit.

VERDICT: change the name the record line needs (finding 1) and add the notice test (finding 2); the code and clause 10.7 stand

## Afterwards (the track session, 31 December 2026)

All three findings are done: this file has the name of the record line, the notice test stands in
`role-condition-notices.test.ts` (red without the repair), and the texts name the third kind.
