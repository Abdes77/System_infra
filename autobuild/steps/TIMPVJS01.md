# TIMPVJS01 · What exists already, the vendor's facts, the decisions

## Gate note

`pg_ctlcluster 16 main start` first, then `node tools/db/ensure.mjs`. The gate runs these, and so do you before you report:
- `node autobuild/steps/timpvj-checks.mjs facts`
- `(node tools/verify.mjs --only typecheck & a=$!; node tools/verify.mjs --only lint; b=$?; wait $a && test $b = 0)`, then `node tools/verify.mjs --only check`

`tests` wants a passing test in every describe named under "Done when", in the file it belongs to and named exactly so, and none failed, skipped or todo.
autobuild/steps/timpvj-checks.mjs is the orchestrator's: a check in it that is wrong is reported, not changed.
No full `pnpm verify` here: the run of TIMPVJS07 covers this step. No code is written, so there is no test.

**Reviewer** (an agent that did not see the work). Compare each row with the line it is taken from, and each correction under "Plan changes needed" with the brief it is for. Rerun `facts` only.

**Orchestrator.** Put every correction into every brief it names, and `replan`, **before** TIMPVJS02 is issued: a brief edited after its step was opened costs an attempt.

## Outcome

Your report says which code or package already does each thing this track needs, and gives Jobber's facts, each with its origin. Every later step takes its values from here.

## Read

- autobuild/RULES.md; autobuild/SPEC.md (all); docs/HOWTO.md sections "Add a connector with OAuth" and "Add a source to read from"
- autobuild/JOBBER_FACTS.md (all); docs/design/part-40-vendors/jobber.md sections "How facts are marked", 3, 4 and 6; docs/design/part-40-sources.md sections 4 and 7
- autobuild/steps/TIMPVJS02.md to TIMPVJS09.md: what they rest on is what you check
- packages/server/src/connectors/oauth/flow.ts, refresh.ts and store.ts (one refresh at a time, the new token stored before it is used, 429 and 5xx of the token address mean "again")

## Owns

- autobuild/reports/TIMPVJS01.md; a new section `## Final build, track TIMPVJ` at the end of docs/DECISIONS.md

## Do not change

Everything else. Under docs/ only what "Owns" names. docs/HUMAN_TODO.md and docs/THREAT_MODEL.md are protected, whatever a house rule says: what belongs there goes into your report, for TIMPVJS10.

## Interfaces

**Origins**, at the start of the cell: `vendor page` (with the year and the address), `note` (jobber.md, with its tag), `third party` (with its tag), `memory`, `not confirmed`. The marks of JOBBER_FACTS.md become:
VENDOR, OLD: `vendor page 2023`. EXCERPT and NOT CONFIRMED: `not confirmed`. THIRD PARTY: `third party`. JOBBER_FACTS.md comes before the note; where they differ, write both values. Look nothing up
yourself, make no request to Jobber or anyone else. No sentence may say that Jobber was asked.

**The report**, with these headings word for word:

1. `## What exists`: `| Need | What does it | Where |`: call and gate, OAuth with refresh, reading an answer, cells, runner, kit, OAuth stand-in, GraphQL in tests.
2. `## Jobber facts`: `| F1 | Fact | Value we build | Origin | Used in |`, one row each:
   - F1 the three addresses; F2 the version header, `2026-09-25`, and where the answer names the version it used; F3 client in the form body, PKCE; F4 that no scope is sent, and the names of the read scopes to tick; F5 life and rotation of the tokens;
     F6 503 at the token address; F7 a revoke address
   - F8 members of paging, `totalCount` too; F9 the largest `first`, and that more is cut to 100 without a word; F10 **is the cursor an offset** (a row deleted before it then moves the rest); F11 **the order of each list without `sort`, and for each list a sort by
     creation or id, if one is known**; F12 **whether a list without a filter holds archived rows and leads**; F13 the states of a user, and that a filter needs `status`
   - F14 the filter on `updatedAt` per object, its form and the type of its variable; F15 whether `after` takes the very moment; F16 the sort of jobs; F17 which objects have no `updatedAt`
   - F18 the rule of the cost; F19 its members, the pool, the refill; F20 the throttled answer; F21 a document dearer than the pool; F22 429; F23 401 and the code `UNAUTHENTICATED`; F24 the two texts of a hidden object; F25 an empty `assignedUsers` for a missing scope;
     F26 codes that mean a fault of the server; F27 the answer to a used cursor no longer taken; F28 asking one row by id, and an unknown id; F29 form and length of ids and cursors, types of variables
   - F30 the kinds of custom values with their members; F31 the list of definitions, and **which member of a value names its definition** (if only the label, two of one name lose both); F32 whether a `User` has custom values (definitions exist for `TEAM`);
     F33 the values of every status and kind; F34 `notes` and `lineItems` with `totalCount` on requests, quotes, jobs, invoices, visits
3. `## Fields built`: `| Object | Vendor's field | Origin | Type |` for the ten objects of TIMPVJS04. One wrong name makes Jobber refuse the whole document, so a name is built only with one source that is Jobber's own or runs live and none against it; the others are listed as left out,
   and so is what may need a scope nobody could name (tax rates, products).
4. `## Not confirmed`: what the live check has to settle, each with what our code does if it is wrong.
5. `## Plan changes needed`: what in TIMPVJS02 to TIMPVJS10 contradicts a fact, with file, line and the words to put in, or `none`.

And the line `K6 at the start: shell <x> kB, navigation p95 <y> ms`, out of the last K6 row in docs/KPI_LOG.md (the planner read 321.44 kB and 60.8 ms).

**Lines for docs/DECISIONS.md** (`- TIMPVJ plan: ...`), one for each, with its reason:
- ten steps, not five: facts, documents and fake are apart, the source has a pure part and two halves, acceptance and documents are two
- one full `pnpm verify` at TIMPVJS07 covers TIMPVJS01 to TIMPVJS07, in the spirit of board order 159: the steps run one after another, some repair files of earlier ones, and the run sees the state all of them leave; TIMPVJS08 and TIMPVJS09 have their own
- the owner's own repository with a Jobber connector (builder rule 15) could not be looked at: this build has access to one repository only
- `graphql` 16 (MIT) as a development dependency of packages/server, for the fake only: it checks our documents against a schema (CHAIN_D.md difference 2; docs/HOWTO.md names the lines a package needs)
- nested lists that are followed need the id of their parent, so variables are cursor, page size, time **and one checked id** (Q40.236 names the first three)
- `quote_lines` is `full`: that a changed line moves its quote's `updatedAt` is not confirmed
- Q40.237 is narrowed: notes are read on clients only, as `client_notes`; those on requests, quotes, jobs, invoices and visits are a union whose type names nobody gave, so they are counted, page by page (`notes_not_read`). The same for lines of jobs, invoices and visits (`lines_not_read`)
- custom values whose form is not confirmed (LINK) get their column, stay empty and are counted (`custom_value_not_read`)
- custom fields of team members: counted by their definitions (`custom_fields_not_read`), unless F32 finds the member
- the test of a connection is `current_account`, not an `import_*`: TIMPVH will allow those to an import only
- `intake.jobber` is granted to no workspace before TIMPVH and TIMPVGS10a are in main; no app, no live check before the terms are answered
- screens owed go to the closing report, not to autobuild/UI_DEFERRED.md (CHAIN_D.md, difference 5)

## Done when

- the five headings are there, F1 to F34 each with one of the five origins, the line on K6, the twelve lines in docs/DECISIONS.md
- every fact in the briefs TIMPVJS02 to TIMPVJS09 was compared; what differs stands under `## Plan changes needed`
- `node tools/verify.mjs --only check` passes

## Out of scope

Documents, schema, costs (TIMPVJS02); any code; a live call.
