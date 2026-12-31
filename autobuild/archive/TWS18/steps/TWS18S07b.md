# TWS18S07b · Acceptance, second run

## Outcome

The acceptance of TWS18S07 is carried to its end. That step was red only because this clone was shallow, so `frozen.mjs --reviewed` could not see old merge commits; the full history has been fetched since (`git rev-parse --is-shallow-repository` prints `false`) and the unchanged check passes. The gate runs K1, K2, KWS9 and the browser suite.

## Read

- autobuild/steps/TWS18S07.md (what its report must hold)

## Interfaces

1. Copy TWS18S07.md and TWS18S07.verify.json from /tmp/claude-0/s/133005106824/scratchpad/ to autobuild/reports/, unchanged. The record belongs to the content of the tree, not to a time: run `node autobuild/steps/tws18-checks.mjs verified TWS18S07`. When it is red, or the two files are gone, run the full verify again as autobuild/steps/TWS18-verify.md says, for TWS18S07, and write that report as TWS18S07's brief says.
2. Run `node tools/checks/frozen.mjs --reviewed`, `node tools/checks/e2e-gate.mjs --reviewed` and the modes `scope`, `docs` and `says TWS18S07 'Deploy:' 'Deleted files:' 'For the chain session:'` of autobuild/steps/tws18-checks.mjs. Do not run `pnpm test:e2e` or the KPIs.
3. Your own report autobuild/reports/TWS18S07b.md: what was run with its result, and the `Verify:` line of the record, naming it as TWS18S07's run. K1, K2, KWS9 and the browser suite are the gate's: do not claim them.
4. Red in point 2, or a red suite of the gate in a second attempt: `STATUS: BLOCKED` with the command and its last output. A mere fault in the form of a report you repair.

## Done when

- every command of points 1 and 2 exits 0.

## Out of scope

Code, documents, merging `main`, the pull request.
