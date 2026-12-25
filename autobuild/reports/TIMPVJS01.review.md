# Review of TIMPVJS01

Every row of `## Jobber facts` and `## Fields built` was compared with its line in `autobuild/JOBBER_FACTS.md` and `docs/design/part-40-vendors/jobber.md`, every correction with the brief line it names, `## What exists` with the code, the K6 line with `docs/KPI_LOG.md`, and the briefs TIMPVJS02 to TIMPVJS10 with the facts. No request was made to Jobber or anyone else.

No high finding: no built name lacks a source other than `label` (3), and the seven corrections fit their briefs. All repairs are in `autobuild/reports/TIMPVJS01.md`, and one line in `docs/DECISIONS.md`.

| # | Severity | Problem | Repair |
| --- | --- | --- | --- |
| 1 | medium | F4 named the scope labels nobody found, but left out **properties**, and did not say that properties and notes are both read by this track. An app ticked by that list could lack them, and because five other objects count their notes, a missing scope for notes would stop those too | F4, a row in `## Not confirmed`, new correction 9 (TIMPVJS10 line 36) |
| 2 | medium | F7 and correction 6 said the note reports a **mutation** `appDisconnect`. The note only says the refresh token dies on it. Correction 6 would have put that into the threat model as a fact | Both reworded: a mutation from memory only |
| 3 | medium | F30 gave `label` inside every fragment as sourced. The sources show it for `CustomFieldText` only | F30 says so. It is still built: without it no value finds its field. `## Not confirmed` says what happens if it is wrong |
| 4 | low | F30 gave the value of LINK as `vendor page 2023`; JOBBER_FACTS.md has two forms and "not confirmed" | Both forms written |
| 5 | low | `salesperson` and `sortOrder` are left out, but nothing would ever settle them; "not shown to run live" said more than the sources do | Reason corrected (report and DECISIONS.md), new correction 8 (TIMPVJS09 line 61, introspection) |
| 6 | low | Missing facts: `sentAt` deprecated in 2023; the actual cost is what is taken off the pool; a version that ran out is served by an older one silently; the answer to a missing version header is unknown; invoices sort by `UPDATED_AT` | Added to F2, F11, F19, the quotes row and `## Not confirmed` |
| 7 | low | Wrong or missing origins: products in F17 (third party), `assignedUsers` (in JOBBER_FACTS.md), `needs_approval` (excerpt), `lineItems` as a connection (our reading), no address on several `vendor page 2023` cells | Corrected; one sentence above the table gives the address |

**Left as it is.** The table header reads `F`, not `F1`: the check would read the header as row F1. The registry query for `graphql` is disclosed under Deviations; I did not repeat it, TIMPVJS02 installs the package.

**For the orchestrator.** There are now nine corrections; all go into the briefs before TIMPVJS02 is issued.

**Commands.** `node autobuild/steps/timpvj-checks.mjs facts`: ok, run again after the last edit. `node tools/verify.mjs --only check`: exit 0, run after the edits except a line number in correction 9. Typecheck, lint and the full `pnpm verify` were not run: only two Markdown files changed, and the brief asks for `facts` only (TIMPVJS07 has the full run).

Frozen contract files changed: none. Files copied from elsewhere: none. Protected paths changed: none.
