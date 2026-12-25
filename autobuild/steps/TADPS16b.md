# TADPS16b · [after TADS] Documents and what the owner must know
Mark: after TADS. It needs the whole track on TADS's merged code.

Requirements: Q41.1328, Q41.1329, Q41.1331. Print them: `node autobuild/steps/tadp-checks.mjs req Q41.1328 Q41.1329 Q41.1331`

## Outcome

Somebody who never saw this build can add a rule, go back to an older rule set and switch the rules off, and the owner knows what
to do when the question about Meta's data rule is answered.

## Read

- autobuild/steps/TADP-contract.md, all of it (gate, free and waiting steps, rules of the track)
- autobuild/SPEC.md: "TADPS16" in the outline, "Screens for later", "What changes for people using the app"; with `req`: Q41.1312,
  Q41.1328, Q41.1329
- autobuild/reports/TADPS*.md: the lines `Provides:` and `Deviations:`
- docs/ARCHITECTURE.md, the section of TADS; docs/HOWTO.md "Change a formula or a default of the advertising signals";
  docs/HUMAN_TODO.md 41-6

## Owns

- docs/{ARCHITECTURE,HOWTO,RUNBOOK,BUILD_REPORT,HUMAN_TODO,DECISIONS}.md: added sections and lines
- docs/DECISIONS.md: lines at the end (contract section 4)

## Do not change

- What other tracks wrote; code.
- packages/server/test/advertising/policies/cases/** — the specification
- What contract section 3 lists; files of another track; autobuild/ but for your report and FINDINGS.md.

## Interfaces and what is settled

- ARCHITECTURE: the way from figures to a sent change, the three rules of pace and where they are enforced, the tables, what the
  track does not protect against. HOWTO: "Add a rule", "Go back to an older rule set", and the sentence of Q41.1309 about the two
  lists. RUNBOOK: "Switch the rules off", for one tenant and for all, and how staff see that it worked.
- HUMAN_TODO 41-TADP-1: what to do when 41-6 is answered (`policies.clearPlatformRule`, then the rule for one tenant).
  Nothing goes into UI_DEFERRED.md (out of date since 23 December 2026): the report has a section "For the screens" for track TADU4.
- Plain sentences; every command was run by you, and every name exists in the code.

## Done when

- a list in the report: every item above with its file and heading (`Places:`)
- `node tools/verify.mjs --only check` passes
- `node autobuild/steps/tadp-checks.mjs clean` pass
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tadp-checks.mjs scope`, `needs
  files`, `frozen` exit 0; the report has the lines `Rule 14:`, `Provides:`, `Places:`

## Out of scope

- The archive and the message to the chain session.

## Review

By an agent that did not see the work, on Opus at high effort: follow "Add a rule" and "Switch the rules off" step by step against
the code. A reviewer does not run the full `pnpm verify` (contract section 1).
