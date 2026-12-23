# TWS11S04z · The early readers together

## Outcome

The tree that holds TWS11S01a, S01, S01b, S02, S03 and S04, with their reviewers' repairs, passes the full verify, and what the parallel steps could only write into their reports stands in its place. This step closes milestone M1: after its gate the run stops, and TWS5 and TWS18 are merged before TWS11S05a.

1. **The full `pnpm verify`** once to its end, by the recipe of the common file. A failure one of the six steps caused is repaired here, in that step's files, with a case where a rule was wrong.
2. **Collected lines**: `Decisions:` of the six reports and reviews at the end of `docs/DECISIONS.md` (`- TWS11S<nn>:` each, no double), `Findings:` as rows of `autobuild/FINDINGS.md`. Nothing collected is left out: count them in your report. No decision in any of them: one line `- TWS11S04z:` says so.
3. **They fit each other** (a throw-away file, or a small test in `packages/knowledge/test/profile/together.test.ts`): the outputs of `contactFrom`, `hoursFrom`, `socialFrom` and `brandFrom` for one page make a `PageFound` without a cast, and `mergeProfile({}, [page])` gives each field back. Do not add exports to `index.ts` (S05b).
4. A step of the five that ended `blocked`: say what is missing under `Plan changes needed`; the rest goes on.

## Read

- `autobuild/steps/TWS11-common.md`; `autobuild/reports/TWS11S0*.md` (the lists named, not the whole); the headers of `packages/knowledge/src/profile/*.ts`; the last 30 lines of `docs/DECISIONS.md`; the head of `autobuild/FINDINGS.md`

## Owns

- the collected lines, `together.test.ts`, repairs in the six steps' files that the verify or item 3 asks for

## Do not change

- `index.ts`, the package's `exports`, `html.ts`; the lines others wrote in the two lists

## Done when

- `Verify: exit 0` (common file) is in the report
- `pnpm test packages/knowledge` passes, `together.test.ts` included
- `node tools/checks/findings.mjs --schema` exits 0
- the report has a section `Plan changes needed` (or "none") and the numbers of collected lines

## For the reviewer

Read the six modules side by side: two steps that read the same thing in two ways (a business in JSON-LD, a hidden element), a rule in one that the other breaks. Compare the collected lines with the reports. Code of a step was reviewed already: look at the joints.

## Out of scope

- The type of TWS5, the server, better reading.
