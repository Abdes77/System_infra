# TADSS33 · Documents

- Mark: needs TADK and TADH. Exactly: everything before it. Read what TADSS01 wrote in docs/DECISIONS.md ("TADS: names that differ
  from the specs") first; the merged code wins over this brief.
- Requirements: Q41.1199. Print them in full: `node autobuild/steps/tads-checks.mjs req Q41.1199`

## Outcome

Who works on the next tracks, runs the system or must decide something finds it written down.

## Read

- autobuild/steps/TADS-contract.md (gate, database, rules of the track: all of it)
- autobuild/SPEC.md: Q41.1199, "Screens for later"
- the lines `Provides:`, `Deviations:`, `Open points:` of the reports (one `grep`); docs/ARCHITECTURE.md, the section of this track
- docs/HUMAN_TODO.md lines 1061 to 1100; docs/RUNBOOK.md (form of an entry); autobuild/UI_DEFERRED.md (form)

## Owns

- docs/{ARCHITECTURE,HOWTO,RUNBOOK,THREAT_MODEL,DECISIONS,BUILD_REPORT,HUMAN_TODO}.md, autobuild/UI_DEFERRED.md: added sections and
  lines

## Do not change

- What other tracks wrote; code.
- What section 3 of the contract file lists; every file of another track; autobuild/ but for your report.

## Interfaces and what is settled

- All of Q41.1199. HOWTO: "Add a binding", "Add a safety cause", "Switching advertising off": stop first, settle, then take the key;
  when the key goes first, the watch stops the tenant within 3 hours, and its last days are still read and booked (contract section
  8). RUNBOOK: a pause fails; the breaker opens; stop or seal a platform (`pnpm ads:switch`); after a database is brought back (stop
  everything, read structure, compare, go on); more tenants than measured; "waits for the month to turn".
- ARCHITECTURE says what protects the money and what does not (design 4.10).
- HUMAN_TODO lines `41-TADS-1` on: the lawyer and `ADVERTISING_TERMS_READY` (points to 41-11): **when the lawyer has checked the
  terms, the first paragraph ("Draft: …") is removed and `TERMS_NUMBER` raised in the same change that sets the variable**, else
  customers would read a text that calls itself a draft; the exposure ceiling, the number for 41-15.
- For TADI: LinkedIn's lead ids are reused, so its receipt key needs the submission's own instant. For TADM:
  `registerManagedAccount(db, actor, input)`.
- BUILD_REPORT without the KPI readings, which TADSS32 adds.
- `autobuild/UI_DEFERRED.md` gets, with the lines of the reports, the terms screen of TADSS07a's report: every paragraph of
  `termsText(feeBp)` in order, before `advertising.start`; the same screen for newer terms while it runs (TADSS19d).
- RUNBOOK also: a stop for everything needs the worker, how long it takes (TADSS30), and that repeating it wakes the tenants again;
  `budget_unreadable` and `change_stuck`: what staff do.
- RUNBOOK: "A workspace lost advertising": it stops, reads and books its last days by itself. Only when the alarm says that a read
  was refused: give the key back by an override, wait for the figures, take it again. Also: `trial_readonly_days` of 0 closes a
  workspace at once; advertising stops 48 hours before.

**From the finished steps (23 December 2026, chain C):**

- (on line 15 and 32) The section "Advertising: the server core (track TADS)" and the runbook entry "Stop, seal or start advertising" exist: add to them. For TADM: after registerManagedAccount, openLimit in a commit under lockSettings, then budgetShareChanged. (Review of TADSS00.)

## Done when

- every item of Q41.1199 has its place (a list in the report)
- `node tools/verify.mjs --only check` passes
- `node autobuild/steps/tads-checks.mjs clean` passes
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tads-checks.mjs scope` exit 0;
  the report has the lines `Places:`
