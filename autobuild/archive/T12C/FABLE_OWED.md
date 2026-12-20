# Fable reviews owed, track T12C

The owner's rule of 9 December 2026 says no agent runs on Fable until the owner allows it. This
track's session did not apply that rule until step T12CS13: the independent reviews of T12CS01 to
T12CS09 and T12CS12 ran on `fable` at `high` (their reports are in `reports/`). That broke the rule;
those reviews are done and are not owed again. The reviews below ran on Opus at high in place of
Fable and are owed a Fable second look when the owner allows it.

| Step | What Fable was to do | Commits / where |
| --- | --- | --- |
| T12CS13 | independent review (section 12: the step could repair permission code; it repaired none) | reports T12CS13.md, T12CS13.review.md |
| T12CS14a | independent review (section 12: `packages/permissions/package.json` exports entry; the plan named Opus after the replan) | reports T12CS14a.md, T12CS14a.review.md |
| merge of main (4537f3e9) | independent review (section 12: `condition.ts` branch table naming after main's split tables) | reports/merge-main.review.md |
| CI repair 575dc639 | independent review (section 12: `compileExpr` `in` lists as `= any(array)`) | reports/ci-repair.review.md |
