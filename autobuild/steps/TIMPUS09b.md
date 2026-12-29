# TIMPUS09b · What is built, written down

## Outcome

What is built is documented as it is. The branch can be merged after this step, before TIMPUR and TIMPS are in main.

## Read

- autobuild/steps/TIMPU-common.md; autobuild/CORRECTIONS.md (all); autobuild/SPEC.md Q40.481; the reports of TIMPUS01a to TIMPUS09; for the readings of K1, K2 and what the track adds to verify the gate's log of TIMPUS09 (`autobuild/logs/`)
- docs/ARCHITECTURE.md "Intake core (track TIMPS1)", docs/HOWTO.md "Read a file of a new format in intake", one section of docs/RUNBOOK.md as a pattern; docs/design/part-40-documents.md section 8; docs/design/part-40.md 15.9
- The code for every sentence that names something: a name, code or number that is not in the code does not go in

## Owns

- docs/{ARCHITECTURE,RUNBOOK,HOWTO,HUMAN_TODO,DECISIONS,KPI_LOG,BUILD_REPORT}.md (this track's sections and rows only)

## Do not change

- Code and tests; sections of other tracks

## Interfaces

- ARCHITECTURE: `## Documents in the import (track TIMPU)`: the port and who fills it, tables, procedures, job, endings with their codes, what is untrusted, what the two settings let out.
- RUNBOOK: `## Imports: a document that is not read` (no reader, too little time on a server without a worker, a reading that is stuck, a stopped one). HOWTO: what goes into the port and what it must keep to.
- HUMAN_TODO: the lines of design section 8 that are not there yet (compare 12.TIMP-4, 12.TIMP-8, 12.TIMP-11, 12.TIMP-12 first; no owner work twice). DECISIONS: a line for each correction that decides something and has none. KPI_LOG: a row with KIMP36, K1 and K2 of TIMPUS09.
- BUILD_REPORT: `## Final build, track TIMPU`, saying that documents are off for everybody and that no document was read outside a test. No claim beyond part-40.md 15.9.

## Done when

- The three headings stand, and `docs/KPI_LOG.md` has a row with TIMPU and KIMP36
- `node autobuild/steps/timpu-gate.mjs fences`, `deleted` and `phases` exit 0 (`check` reads the documents); no whole `pnpm verify`: no code changes here
- The report holds `Screens owed:`, `For the chain session:` (that the branch may go to main now, and what waits for TIMPUR, for TIMPS and for TIMPU3), `Deploy:`, `Frozen:`

## Out of scope

- What TIMPUS10 to TIMPUS12 add (TIMPUS13).
