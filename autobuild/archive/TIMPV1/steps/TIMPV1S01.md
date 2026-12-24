# TIMPV1S01 · The facts and what exists; one list in registry.test.ts

## Gate note

This step changes one test file and no product code, so **no full `pnpm verify` is asked for**: write
`No full verify:` with that reason in the report. The gate runs that test file, compares it with `main`, reads
the report's headings and runs `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check`.

## Outcome

The later steps can rely on written facts: what the code offers today, which existing code or package
each need of the track uses, and what is known, unsure or unknown about Pipedrive's API. And
`registry.test.ts` is arranged so that a new connector adds a line to a list instead of editing
assertions.

The spec (`autobuild/SPEC.md`) and design section 4 are extended by the lines V1 to V11 of
`docs/design/part-40-sources-review.md`, section 1. Where they differ, the V line wins. Your report has
a table with one row per V line this step carries: `| V1 | where it is, and the test that proves it |`.

## Read

- autobuild/SPEC.md; docs/design/part-40-sources.md sections 2, 4, 7 (row Pipedrive) and 7.1;
  docs/design/part-40-sources-review.md section 1; docs/design/part-40.md sections 13.1 and 13.2
- the vendor notes: `git show origin/claude/part-40-vendors-crm-a:docs/design/part-40-vendors/pipedrive.md`
  (run `git fetch origin claude/part-40-vendors-crm-a` first if the branch is unknown)
- packages/server/src/connectors/call.ts, registry.ts, types/calendly.ts, oauth/refresh.ts
- packages/server/test/connectors/registry.test.ts

## Owns

- packages/server/test/connectors/registry.test.ts
- docs/DECISIONS.md: a new last section `## Final build, track TIMPV1` with `- TIMPV1S01:` lines
- your report, which steps S02 to S10 read. `docs/design/**` is not edited: the facts live in the report,
  and S05 and S06 copy the "Not confirmed" marks into their files.

## Do not change

Everything else (protected). No product code in this step.

## Part 1: the report, with these headings

**`## Design section 2`**: each row of that table confirmed or corrected, with file and line. The planner
already found these differences; check them and list them under `Differences:` with your own:

- An operation has no static timeout. Only `build(...)` returns `policy.timeoutMs`, so
  `defineIntakeSource` cannot read "the slowest operation's timeout"; S02 adds `pace.timeoutMs`.
- `docs/HOWTO.md`, "Add a connector": point 4 names a catalog that holds only server texts; labels are
  in `packages/i18n/locales/en.json` and the generated `ar-XB.json`. Point 5 names
  `@erp/server/testing`; `startTestServer` is in `@erp/egress/testing`. S10 repairs both.
- `startTestServer` can cut a transfer: headers `content-length` above the body's length and
  `connection: close` gave the planner `connect_failed` in 7 ms; without `connection: close` it is a `timeout`.
  Confirm it with one small try, because S03's case `cut-off` uses it.
- `packages/server/tsconfig.json` covers `src` only: test files are not type-checked.
- `callConnector` refreshes a token before the call, outside the operation's timeout.

**`## What exists already`**: a table `need | existing code or package | where`, one row for each: calling
the vendor; hosts and size limits; secrets and their cleaning; OAuth refresh; call records and audit;
a fake vendor server; a fake vendor with sign-in; looking for planted secrets
(`packages/server/test/connectors/needles.ts`); seeding a tenant and a connection; time and JSON helpers;
labels and the test language; CSV or cell helpers (`parseCsv`, `neutralise` of
`packages/server/src/procedures/csv.ts`: say whether they fit); a package for shortest decimals (none
needed: say how JavaScript already does it). Name what must be written because nothing exists.

**`## Pipedrive facts`**: a table `fact | notes | npm package | documentation | verdict`. Cover: hosts and
base paths of v1 and v2; the header `x-api-token`; each list with version, paging, largest `limit`,
`updated_since`: organizations, persons, deals, `/deals/archived`, leads, `/leads/archived`, activities,
notes, products, `/deals/products` with `deal_ids`, files, users, `/users/me`, pipelines, stages; the field
lists, with `/activityFields` and `/leadFields` from version 1; `/leadLabels`; the shapes of custom fields,
options, money, addresses, emails and phones; both forms of the version 1 paging values; the headers
`x-ratelimit-limit`, `x-ratelimit-remaining`, `x-ratelimit-reset`; that no header shows what is left of the
daily budget; 429 and 403 for overuse; whether a changed line of a deal moves the deal's update time. And `sort` for each
list read by offset (leads, archived leads, notes, files): which fields the npm package names, and one
constant order for each in which new rows come last and a changed row does not move (for example the time
of creation or a growing number, never the update time).

How to look, each source once:

1. The notes (command above).
2. The npm package, read only, never installed in the workspace: in an empty folder outside the
   repository, `npm pack pipedrive@43.0.2`, then unpack it. Useful: `dist/versions/v1/api/*-api.js` and
   `v2/api/*-api.js` (paths, query names, scopes), `v1/models` and `v2/models`, and `configuration.js` of
   both. Its v1 files name two base paths, `/v1` (`base.js`) and `/api/v1` (`configuration.js`).
3. The vendor's documentation, one request. This machine normally reaches only the npm registry and
   GitHub's REST API. When it is refused, write "not reachable" in that column. Never retry in another
   way, and never fill the column from memory.

End with `Not confirmed:`, one line per fact that only one weak source or nobody supports, each with
the safe choice for the build. Never invent a path, a name or a limit.

**`Rule 14:`**: the package `pipedrive` (MIT) is read for shapes; it cannot make the calls, because every
call goes through the gate. Nothing is copied.

## Part 2: registry.test.ts (Q40.209, V10)

- One constant at the top, `const KEYS = [` with one key per line, used in the four places (lines 42, 62,
  97, 179). Start it with a comment line inside the brackets ("one key per line: a track adds its
  own"); without it the formatter joins the lines.
- Lines 65 to 73 (V10): split into connectors with and without `oauth`. Keep the title of the existing
  test for the ones without. To loosen nothing, a second constant `KEYS_WITH_OAUTH` (empty now) says which
  keys may have `oauth`; every other key must have none, exactly as today. A new test covers the ones
  with it: not usable without `connectors.oauth`, usable with it and the connector's own feature. So that
  it proves something today, it also runs on a definition made in the test. The check of
  `OAUTH_SECRET_NAMES` stays for all.
- Lines 134 to 137 (V10): a map of sample settings by key (`http` keeps its value), `{}` for the rest.
- No title that exists is changed, no assertion is dropped.

## Done when

- `pnpm test packages/server/test/connectors/registry.test.ts` passes; the gate's comparison with `main`
  finds every old title, no fewer assertions, and `KEYS` in the four places
- V10: the two further places are split as above, with a row in the report
- the report has the three sections and `Differences:`, `Not confirmed:`, `Rule 14:`
- docs/DECISIONS.md has the section, with a line for each safe choice made
- the three `--only` phases exit 0; the report has `No full verify:`

## Out of scope

Types and code of the source (S02 on); the texts of docs/HOWTO.md (S10).
