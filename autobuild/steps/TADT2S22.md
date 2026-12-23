# TADT2S22 · Documents

- Mark: after TADM, TADR. They must be in `origin/main`, and `main` merged into this branch, before this step starts (`needs`). Read "TADT2: names
  that differ from the specs" in `docs/DECISIONS.md` first: names below are "as merged".
- Requirements: Q41.1518, Q41.1577, Q41.1580, Q41.1581, Q41.1584, Q41.1585. Print them in full: `node autobuild/steps/tadt2-checks.mjs req Q41.1518
  Q41.1577 Q41.1580 Q41.1581 Q41.1584 Q41.1585`.

## Outcome

Somebody who was not here can say in what order requests go to TikTok, what protects the money, what is not confirmed, what staff do when TikTok
refuses, and what is still to be done by whom.

## Read

- `node autobuild/steps/tadt2-checks.mjs part 1 4 7` (the contract file: short names, gate, rules, what the plan settled)
- The reports of this track, `autobuild/reports/TADT2S*.md`, `Provides:`, `Readings:`, `Not confirmed:`;
  `packages/server/src/advertising/platforms/tiktok/`; "Screens for later", "Not verified" and "Lines of `docs/HUMAN_TODO.md`" at the end of
  `autobuild/SPEC.md`
- how TADR and the wire tracks wrote their parts: `grep -n 'Wire: TikTok\|Binding' docs/ARCHITECTURE.md docs/RUNBOOK.md docs/BUILD_REPORT.md
  docs/THREAT_MODEL.md`

## Owns

- `docs/{ARCHITECTURE,HOWTO,RUNBOOK,THREAT_MODEL,BUILD_REPORT,HUMAN_TODO,KPI_LOG}.md`, `docs/DECISIONS.md`
- `autobuild/UI_DEFERRED.md`

## Do not change

- What other tracks wrote; code; `docs/HUMAN_TODO.md` lines TADT-1 to TADT-5 and TADT2-5 (they stand)
- `autobuild/` but for your report, `FINDINGS.md` and `UI_DEFERRED.md`; `docs/design/`, `docs/plan/`; what "Owns" does not name, unless it had to
  change and the report says so (`Also changed:`).

## Interfaces and what is settled

- `docs/ARCHITECTURE.md`, "Binding: TikTok": the table of contract section 6 as built, what is unconfirmed, what protects the money (checks before a
  start, the pause after a failed one, the bound, the end days, the balance, the second lock), the door's one opening. `docs/THREAT_MODEL.md`: added
  lines, among them: a GMV Max campaign shows in no figure and is seen by nobody; our Business Center's list names every tenant's TikTok account and
  stays shut.
- `docs/RUNBOOK.md`: TikTok refuses (40118: staff ask TikTok, the change waits; pauses may stop too: how to stop a campaign in TikTok's own pages);
  more tenants than the pace carries, with the **measured** numbers of KAD30 and the number of lead forms from which the notification is needed; the
  need `budget_unknown` and `unseen_spending`; the version ends; a transfer whose file is open.
- `docs/HUMAN_TODO.md`: TADT2-1 to TADT2-4 and TADT2-6, word for word from the spec, under the TikTok lines. `docs/BUILD_REPORT.md` and
  `docs/KPI_LOG.md`: the readings with seed and date. `docs/HOWTO.md` only what TADR's section lacks for TikTok.
- `autobuild/UI_DEFERRED.md`: the row of "Screens for later". Simple words, short sentences, added lines only. Nothing is called proven that was only
  run against the speaker: "against a simulated TikTok".

## Done when

- each place above has its lines, and the report lists them under `Places:`; every command named in them was run once with `--help` or without
  `--send`
- numbers in the documents equal those in `autobuild/kpi.json` and the reports
- these pass: `node autobuild/steps/tadt2-checks.mjs needs tads tadh tadk tadm tadr`, `node autobuild/steps/tadt2-checks.mjs contract`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tadt2-checks.mjs scope TADT2S22` exit 0; no full
  run in this step (it changes documents only; TADT2S23 runs it); the report has the line `Places:`

## Out of scope

- The capacity row, the acceptance (23).

## Review

By an agent that did not see the work, on Opus at high effort. Follow the runbook as staff who know nothing of this track. Strike every sentence the
code does not keep. A reviewer does not run the full `pnpm verify` (contract section 1).
