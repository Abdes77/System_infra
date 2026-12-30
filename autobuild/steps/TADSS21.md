# TADSS21 · Undo and approvals

- Mark: needs TADK and TADH. Exactly: the basis `undo` and the verdicts `needs_approval`, `suggested` of `@erp/ads`. Read what
  TADSS01 wrote in docs/DECISIONS.md ("TADS: names that differ from the specs") first; the merged code wins over this brief.
- Requirements: Q41.1159, Q41.1165. Print them in full: `node autobuild/steps/tads-checks.mjs req Q41.1159 Q41.1165`

## Outcome

Staff can approve, reject and undo changes, and nothing they do goes round the guard.

## Read

- autobuild/steps/TADS-contract.md (gate, database, rules of the track: all of it)
- packages/server/src/advertising/changes/{write,claim,journal,record}.ts

## Owns

- packages/server/src/advertising/changes/{decide,undo}.ts
- packages/server/test/advertising/changes/{decide,undo}.test.ts

## Do not change

- What section 3 of the contract file lists; every file of another track; autobuild/ but for your report and FINDINGS.md.

## Interfaces and what is settled

- `decideChanges`, `undoChange` as Q41.1159 and Q41.1165; `actor.staffId` is required, a tenant's user is refused.
- Approval never lifts `refused` or a stop. A proposal older than 14 days is cancelled by the sweep (TADSS24a), here a function;
  **and its approval is refused by its age** (`too_old`), also before the sweep has run (A3-24, docs/DECISIONS.md).
- Undoing an end day at Google can be refused by the guard: it is shown, nothing else is tried. An undone create is paused, never
  removed.
- `before` is what the journal stored at the claim; no `before`: `not_undoable`.

## Done when

- each action kind undone on a simulated platform, and undone again
- `changed_since`, `not_applied`, `not_undoable`; an undo that would pass a limit is refused
- approve and reject at once by two people; in mode `suggest`: `suggest_only`; ids of another tenant: not found
- `node autobuild/steps/tads-checks.mjs tests packages/server/test/advertising/changes/decide.test.ts
  packages/server/test/advertising/changes/undo.test.ts` passes, and so do the other commands of the plan for this step
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tads-checks.mjs scope`, `attacks
  --step TADSS21` exit 0; last, the full run of this step (contract section 1), which **the session** makes after the builder, ends with exit 0; the builder's report has the line `Full run: left to the session`, and the session's command puts `Verify: exit 0 in <s> s` in its place; the report has the lines `Rule 14:`,
  `Provides:`

## Out of scope

- Procedures (TADSS26a, TADSS26b).

## Review

By an agent that did not see the work, on Fable at high effort. Use an undo to spend more than a limit allows. A reviewer does not
run the full `pnpm verify` (contract section 1).

**On `fable`/`high`** (contract section 2). Look first at: undo and approvals (money path). The review report has the line `Review model:`. Only when it ran
on Opus, it adds this line at the end of autobuild/FABLE_OWED.md:

```
| TADS | TADSS21 | second look at undo and approvals (money path) (independent review done on Opus at high) | `git log --oneline --grep '^TADSS21'` |
```
