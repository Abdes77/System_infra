# TADIS20 · Documents

- Mark: after TADS. Requirements: Q41.1668. Print them whole: `node autobuild/steps/tadi-checks.mjs req Q41.1668`

## Outcome

Whoever runs, extends or reviews the track finds what is built, what to do when leads wait or are said to be missing, and what
only the owner can do.

## Read

- autobuild/SPEC.md: Q41.1608, Q41.1668, "Screens for later", "What changes for people using the app"
- the reports: `grep -nE -A4 "^[-* ]*(Provides|Deviations|Skipped):" autobuild/reports/TADIS*.md`
- `ls packages/server/src/advertising/leads packages/server/src/origins` and head comments
- docs/ARCHITECTURE.md, docs/HOWTO.md, docs/RUNBOOK.md, docs/THREAT_MODEL.md, docs/BUILD_REPORT.md: the sections of this track
  and TADS's, for the form

## Owns

- `docs/ARCHITECTURE.md`
- `docs/HOWTO.md`
- `docs/RUNBOOK.md`
- `docs/THREAT_MODEL.md`
- `docs/DECISIONS.md`
- `docs/BUILD_REPORT.md`
- `docs/HUMAN_TODO.md`
- `docs/KPI_LOG.md`
- `.env.example`

## Do not change

- `packages/server/test/advertising/leads/attacks/`: the frozen attack cases of TADIS02a are the specification. A case this step
  cannot run yet: a line `Moved case: <id> to <later step>: <why>` in the report. A case that is wrong: `STATUS: BLOCKED` with
  the reason.
- `autobuild/` but for your report and a line in `autobuild/FINDINGS.md`; `docs/design/`, `docs/plan/`; `packages/ads*`,
  `advertising/transport/`, `inbox/`, `packages/records/`, `connectors/`, `templates/crm/objects/`, `tools/checks/`; an applied
  migration of another track.

## Interfaces: what it gives and what is settled

- ARCHITECTURE: receipt before record, the proof of Q41.1622 and of a Page, the bell. HOWTO: "Record where a record came from"
  as built, "Add a platform with lead notifications". RUNBOOK: leads wait; leads are behind; all leads off; a lead is said to
  be missing (which row says why). THREAT_MODEL: the open route. BUILD_REPORT: the track's section with KPI readings. Added
  sections and lines only, but for the last paragraph "Not connected yet" of the track's section in ARCHITECTURE ("Leads in,
  and where a record came from (track TADI)", which exists): it is brought up to date.
- HUMAN_TODO lines `41-TADI-1` (Meta: the callback address and `ADS_META_HOOK_TOKEN` for `leadgen` in the app of
  `OAUTH_META_ADS_ID`, which is not the inbox's app), `41-TADI-2` (Google's lead-form terms: points to TADG's line), `41-TADI-3`
  (LinkedIn's right to leads: points to 41-9 and 41-TADL-2). First look whether docs/ACCOUNTS.md has it already.
- `Screens for later:` in the report holds the three rows of the spec as they shall stand in `autobuild/UI_DEFERRED.md`; a
  builder does not edit that file, the track session copies them at closing.
- What was not proven is said: no platform was ever called; managed Pages are read only when TADM is connected. The `Deploy:`
  line of the spec.

## Rules that bind this step

- It needs TADS in `main` and `main` merged here. **This brief was written before that**: read docs/DECISIONS.md, "TADI: names
  that differ from the specs", first; TADIS01 corrects names in these briefs, and the merged code wins over both. A behaviour
  that is missing: `STATUS: BLOCKED` with the exact text, never a stand-in. `now` comes from `adsNow()` only.
- Tenant data through `getTenantDb`, writes through `commitChange` (it wants an audit row and at least one event: ids, codes and
  counts only), records through the record store, ids from `newId()`. An id from outside is looked up in this tenant's rows;
  another tenant's reads as not found. **No value of a lead in any log line, error, event, audit row, alarm or job payload.**
- No call to a platform, no real credential, no deploy, no screen, no browser test, no feature switched on. Use what the
  repository has (builder rule 14): this brief names it; the report line `Rule 14:` says what was used or looked for.
- A choice of yours: one line `- TADIS20: …` at the end of docs/DECISIONS.md under "## Final build, track TADI" (add the heading
  once), appended in one command. About 770 lines without tests are the aim; much more with a clean cut: report the cut, never
  drop a rule.

## Done when

- `node tools/verify.mjs --only check` passes
- every file, command and function named in the texts exists (try each)
- `node autobuild/steps/tadi-checks.mjs needs tads`, `node autobuild/steps/tadi-checks.mjs scope TADIS20` pass
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0
- no full `pnpm verify` in this step, whatever builder rule 7 says: the full run of the next step covers it
- the report (`autobuild/reports/TADIS20.md`) also has `Rule 14:`, `Provides:`, `Screens for later:`, `For the chain session:`,
  each at the start of a line with its text on that line or below it (`Provides:` = exported names with signatures), and under
  `Deviations:` every changed file that "Owns" does not name; see that `node autobuild/steps/tadi-checks.mjs report TADIS20
  --no-verify 'Rule 14:' 'Provides:' 'Screens for later:' 'For the chain session:'` finds nothing missing

## Out of scope

- Code.
