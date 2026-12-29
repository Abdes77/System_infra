# TADQS09 · The planner's source

> Neither TADS nor TADA is in `main` when this is written. TADQS07 corrects this brief, and splits it when TADA is there (last section).

- Requirements: Q41.1543, Q41.2304 point 2, Q41.2307. Needs TADQS07. Whole only with TADA.

## Outcome

The planner gets what the profile says and fills only what is empty with it. Nothing of a profile is ever an instruction, a proof, or older than 28 days, in the planner's tables either.

## Read

- `autobuild/steps/TADQ-common.md`, sections 1 to 3; `autobuild/SPEC.md`, Q41.1543, Q41.2304, Q41.2307; the report of TADQS07
- `P/copies.ts`, `P/store.ts`; when TADA is there: its `brief.ts`, `knowledge.ts`, the prompt's builder, `state.ts`, `runs.ts` in `packages/server/src/advertising/planner/`

## Owns

- `packages/server/src/advertising/business-profile/{source,copies,store}.ts`
- `packages/server/src/advertising/planner/{brief-source,brief}.ts`
- `packages/server/src/connectors/uses.ts`, `packages/server-admin/src/lifecycle/export.ts`, `packages/server-admin/test/export-delete/export-delete.test.ts`
- `packages/server/test/advertising/business-profile/{source,planner,planner-copies,copies,day-29}.test.ts`
- `packages/server-admin/test/tenants/close-business-profile.test.ts`

## Do not change

- `packages/server/test/advertising/business-profile/cases/**`

## Interfaces and what is settled

- `source.ts`: `profileSource(db, now)` with the answer of the spec's `BriefSource`: null when the key is off, the state is not `ready`, the connection is missing or disabled, or `readFresh` gives no facts. It is built and
  tested without TADA too; then its types stand in `source.ts` and the port does not exist.
- Facts: services with their text, areas and hours, `byPerson: false`, id `gbp:<kind>:<first 16 hex characters of the SHA-256 of the text>` (`service`, `area`, `hours`), the same text once.
- **A place outside the United States is handed over like any other**: the address with its country, each area as a fact. When TADA's reading of places does not know one, that is seen as TADA shows an unknown place; it is
  never left out here. A test has the Canadian profile and the area in Mexico. What a managed plan may target the bindings decide.
- Order of belief and point 3 of Q41.1543 as written: staff, what the tenant told TADM, knowledge base and organization, profile, guess. Where TADA has `factsFor(db)`, the port goes behind it. `website` counts only when its
  host is one of the domains `savePlan` accepts: use that function. `registerBriefSource` throws at a second registration; the registration stands where TADQS07 says TADS registers at start-up.
- **The profile proves nothing**: no `gbp:` fact enters `proven`, so none can reach `tenant.ads_plan_versions.facts` or a claim of an ad. A test has a profile that calls itself licensed, cheapest and guaranteed.
- The model sees facts only through TADA's Q41.1416 (markers, `neutral`); nothing of a profile is put into the system prompt or a page's address.
- **Copies: both planner tables**, two entries of `PROFILE_COPIES` (their lines leave `COPY_EXCEPTIONS`, which `copies.test.ts` asks for as soon as `brief-source.ts` exists): `tenant.ads_briefs` (`brief`, `work`) and `tenant.ads_planner_state` (`last`, `claims`). Each empties every value whose source is `business_profile`, every
  fact whose id begins with `gbp:`, and the words that stand beside such an id, 28 days after the **profile** was read. In a brief that time is `profileReadAt`. **`last` and `claims` have none: the port
  writes it beside them** (in the jsonb, no migration) wherever TADA writes a `gbp:` id there. A `gbp:` value without a time is emptied at once; a test shows that a fresh one survives the clean job, since `last` is what the planner compares with, and an emptied one would look like
  a change every day (point 5). Other sources' values and the row's shape stay: TADA's own
  readers still read it. The database finds the rows, so that a table without such an id is not written. A run that is open goes on, or ends as TADA says for an emptied `work`.
- An entry of `PROFILE_COPIES` has a third member `holds`: the rows its `forget` would change, as a query (`$1` the tenant, `$2` the time or null). `day-29.test.ts` is red for a new entry until a text is planted in its table, and on day 27 it allows texts only in the tables of the list.
- The export is kept 7 days: the two tables join `DERIVED_TABLES` too, unless TADA left them out already.

**No TADA in `main`** (`packages/server/src/advertising/planner/brief.ts` missing): build `source.ts` with its test; `planner.test.ts` prints `planner: waits for TADA` and passes. The report has the line
`planner: waits for TADA` and, on a line `For TADA:`, what the track that merges second must add: the port (points 1 to 5), **the two entries of `PROFILE_COPIES` for `ads_briefs` and `ads_planner_state`**, both in the 28 days,
in a tenant's closing and in the test of day 29, and the cases with `needs: "tada"`. That line goes into the "ready" message.

## Done when

- the cases of step `TADQS09` run with their ids (those with `needs: "tada"` only when TADA is there); with TADA: a brief with a gap that the profile fills, and `day-29.test.ts` and the closing test cover both planner tables
  with a text that stands in `brief`, `work`, `last` and `claims`
- `node autobuild/steps/tadq-checks.mjs planner TADQS09` exits 0
- `node autobuild/steps/tadq-checks.mjs tests TADQS09 packages/server/test/advertising` and `... tests - packages/server-admin/test/tenants packages/server-admin/test/export-delete` exit 0
- `node autobuild/steps/tadq-checks.mjs scope TADQS09` exits 0; the report has `Rule 14:`, `Provides:`, `For TADA:` ("nothing" when it is there)
- typecheck, lint and check pass; the full run ends with exit 0 and its line is in the report

## Out of scope

- Starting a planning because a profile changed; asking for a fresh read more than once (point 5: the planner asks and never waits); reading a CRM.

## When TADA is in `main`: two steps

First TADQS09a "The planner's copies" (the two entries, 28 days, closing, the hourly part, day 29, export; tests write `gbp:` values into the tables themselves), then TADQS09b "The source and the port" (`source.ts`, `brief-source.ts`, `brief.ts`, the read time beside `last` and `claims`, order of
belief, untrusted, proves nothing), both Opus, high, reviewed by Opus, high. In this order words can never flow before something deletes them.
