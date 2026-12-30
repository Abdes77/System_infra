# TADYS17 review: documents of the advertising money

Five small problems, all in text, all repaired. No wrong statement about an amount of money was found.

## Found and changed

1. **Medium, BUILD_REPORT.** The section "Final build, track TADY" had no `Deploy:` line and no `Frozen clauses changed:`
   line, unlike the sections of the other tracks. The only Deploy list was in `autobuild/reports/TADYS16.md`, written before
   the merge (it names neither 4172 nor 4173). Added both: the seven migrations, no new variable, online step or start-up
   check, the two schedules, and what comes before the key is switched on (TADY-1, 2, 6).
2. **Medium, RUNBOOK.** The added sentence said that without the advertising events "no money is lost: the daily job reads
   every open invoice and every refund itself". The job does not read every one: unfinished invoices every 15 minutes, paid
   ones daily only while younger than 150 days (longer after a refund of ours or a dispute), as the BUILD_REPORT's own
   "Not verified" list says. Corrected. The step had also changed an existing line of the RUNBOOK; that line is as it was
   before, and the addition is a paragraph of its own under the table.
3. **Low, ARCHITECTURE.** "An invoice without money" ends collection only for a first charge or a renewal, not for a raise
   (`endWithoutMoney` in `sync.ts`). Said so, with the 30 days.
4. **Low, HUMAN_TODO TADY-3.** The sentence suggested for the terms said the money "is shown in their balance". The
   customer has no page that shows it (that is TADS's). It now says it is counted in their balance again, and that staff
   send it again or pay by hand.
5. **Low, BUILD_REPORT.** "After a deletion no ledger is left" now adds that its rows are kept in the ops store, where
   nothing books.

## Checked, no change

- Against the code: the deletion (`READ_DAYS`, phase `check`), the closing job in a closed workspace, `mayCharge` and
  `isAccountOpen`, the alarms (`tellStaff`, `startFundsPort`), `lastDayOfStop` and the 7 and 35 days, lead finding's share
  (2 and 35 days), the renewal's `need`, the refund lanes, the events and their payloads, the reading windows of the job,
  the port, and names of the new sections in ARCHITECTURE and HOWTO (more than ten, among them page labels, mock routes and
  the KPI tool's options).
- TADY-2 has the twelve events; what it calls new against items 5.3 and 43-2 is right.
- Nothing says that a customer can owe us money.
- The step changes no frozen file and copies no file, so `THIRD_PARTY.md` needs no row. No mistake in the code was seen.
- `git diff --numstat b1c1880bad` of ARCHITECTURE, HOWTO, BUILD_REPORT, HUMAN_TODO, DECISIONS and RUNBOOK: no removed line.

## Run

`node tools/checks/report.mjs --extras`, `owner-docs.mjs`, `findings.mjs --report`: exit 0 each. No test, build, database
command or `pnpm verify`, as ordered (a full verify runs beside this review); `node tools/verify.mjs --only check` is left
to the gate.
