# TIMPVJS10 · Documents

## Gate note

Only documents change, so no full `pnpm verify`. The gate runs, and so do you: `node autobuild/steps/timpvj-checks.mjs documents`, `node autobuild/steps/timpvj-checks.mjs outside`, `node tools/verify.mjs --only check`.
Sections are added at the end of a file, or after the last line of the list named; no line of another track is changed or removed. The gate compares with the last commit of TIMPVJS09, so a sentence written in this step may still be corrected.
Write the report first, then run the commands that read it (`documents`), and correct the report if one fails. This is the named exception to builder rule 13; after them change nothing.
**Reviewer** (an agent that did not see the work). Read each sentence against the code and correct it. Rerun only the three commands, and only if you changed something.

## Outcome

Someone who did not build this can run it, switch it on, and knows what is left out and what was never tried against Jobber.

## Read

- autobuild/SPEC.md; autobuild/reports/TIMPVJS01.md to TIMPVJS09.md and the `.review.md` of each; docs/DECISIONS.md section "Final build, track TIMPVJ"
- connectors/types/jobber.ts, intake/sources/jobber-fields.ts and jobber.ts under packages/server/src: the code wins over a report
- docs/HUMAN_TODO.md section "Part 40: switching in (imports)"; docs/THREAT_MODEL.md section "Data from a connected platform (track TIMPV1)"; docs/design/part-40-vendors/jobber.md section 6; the section on TIMPV1 in docs/ARCHITECTURE.md (point to it, do not repeat it); autobuild/specs/TIMPVW/SPEC.md

## Owns

docs/ARCHITECTURE.md, docs/BUILD_REPORT.md, docs/HUMAN_TODO.md and docs/THREAT_MODEL.md (added lines), one row in docs/HOWTO.md "Commands", `- TIMPVJS10:` lines in docs/DECISIONS.md
- added lines at the end of autobuild/FINDINGS.md. **This is a named exception to builder rule 11**

## Do not change

Everything else, autobuild/UI_DEFERRED.md too (CHAIN_D.md, difference 5: no new rows).

## Interfaces

- **ARCHITECTURE** `## Reading from Jobber (track TIMPVJ)`: the connector, its constant documents and its sign-in with rotating tokens; the ten objects; how long nested lists are followed; how changes are found; how the cost makes a read wait and how long 250,000 clients (the runner's limit for one object) would take, given as reckoned and not measured: 5,000 pages of 3,350 points at 500 a second, about 9.3 hours if Jobber charges what we reckon; other objects of the account and the job's own pauses come on top;
  errors inside a good answer; what is left out; known limits from TIMPVJS08 and points 2 and 3 of its `.review.md` (a definition that goes and one that joins in one gap of `fields`; `order_unsure` compares rows within one page only), among them what TIMPVW must do: ask `fields` anew at the start of every run, one of changes too, because a custom value names its field by the label only
- **THREAT_MODEL**, one paragraph in the section of TIMPV1, before "**The workflow gap, until TIMPVH.**", that begins `**Jobber (track TIMPVJ).**`: an OAuth sign-in with rotating tokens; the scopes are ticked at Jobber and may include writing, so reading only is held by our code (constant queries, one POST path); no revoke address is known (the vendor notes name an `appDisconnect`, from memory a mutation; that would be a request that writes, so this track does not send it), so
  removing a connection leaves the grant at Jobber until the customer disconnects the app there; the `\u` form of known limit 2 holds here too, medium, until TIMPVGS10a; restarts of a read are TIMPVW's to bound; the key is granted to nobody before TIMPVH and TIMPVGS10a are in main, and before every row that TIMPVJS08 names under `Open at high in shared code:` is repaired in main (name each by its id, `TIMPVJ-P1`)
- **HUMAN_TODO**, in the part 40 section, in its form (`12.TIMPVJ-1 (**owner, first**) **...**`), each with a `Confirm:` line. The number, who, and the words TIMPVH and TIMPVGS10a stand on the first line of an item:
  1. (owner, first) the terms, with 12.TIMP-1: a person reads https://www.getjobber.com/terms-of-service/ and the Developer Center's terms **in a browser**; the terms of service and the Developer Center's documentation (https://developer.getjobber.com/docs/) answered 403 to automated reading on 24 December 2026; the Developer Center's own terms were never asked for, because we know no address for them: look for them from that site. Under the first line the four answers of board order 507, each a line `   - ` with the words `not read at the source`
     and what the notes report (`## Terms` of TIMPVJS09): **a customer's own token pasted**: the notes name no such token; this track builds the vendor's own sign-in only, so there is no key for one. **A competing product**: the terms reportedly bar people of companies that offer such software; the clause was not found again.
     **An approval or written consent**: reportedly Jobber's written permission, and an app that is approved or reviewed. **Limits**: reportedly 5 paying accounts without a review and no scraping; the Developer Center's terms were never seen.
     Then: unclear means `intake.jobber` stays off and no screen offers it; the way that needs nobody's permission stays the export file the customer uploads. To tick: "terms read, use allowed". Until then no account, no app, no live check
  2. (Claude) `intake.jobber` is granted to no workspace, a test workspace included, before TIMPVH and TIMPVGS10a are in main, and before every row that TIMPVJS08 names under `Open at high in shared code:` is repaired in main (name each by its id, `TIMPVJ-P1`, on this first line)
  3. (owner, after 1) a Jobber developer app with **read scopes only** (the list by name; for properties and notes no label is known, so the owner looks for them among the scopes offered: five other objects count their notes and stop without it), refresh token rotation on, the redirect address of `.env.example`; without Jobber's review it stops at 5 paying accounts; one source says that only a customer on the **Plus** plan can allow such an app: ask Jobber
  4. `OAUTH_JOBBER_CLIENT_ID` and `OAUTH_JOBBER_CLIENT_SECRET` in the host's environment
  5. (owner, after 1) a test account with made-up data: what the note's section 6 lists, all six kinds of custom field, an archived client and a lead, a quote with over 20 lines, a client with over 10 notes
  6. (Claude, after 3 to 5) `pnpm test:live intake-jobber` with `INTAKE_JOBBER_ACCESS_TOKEN`, a token of the test account that lives an hour: open the authorize address with the app's client id, take the `code` from the address the browser is sent back to, exchange it with one POST at the token address within 10 minutes.
     This way was not tried. Never on an account connected for real. What it must settle is the list "Not confirmed"
  7. (Claude, after 6, after TIMPVH and TIMPVGS10a are in main, and after the same rows by id are repaired there) correct the names it shows, add what was left out, then grant `connectors.core`, `connectors.oauth` and `intake.jobber` to one test workspace, and to customers last
- **HOWTO**, table "Commands", under the row of `pnpm test:live intake-pipedrive`: `| `pnpm test:live intake-jobber` | ...` with its variable, "not before the terms are answered"
- **BUILD_REPORT** `## Final build, track TIMPVJ`: the steps with their results, KIMP20, KIMP21, KIMP22 and K6 with their readings, the commands that prove it, `Not verified` (nothing was checked against Jobber; the open facts), **Q40.237 narrowed**: notes are read on clients only, the others only counted, as an upper bound; `Deploy: nothing to migrate, two
  optional variables; intake.jobber is granted to no workspace before the terms are answered and TIMPVH and TIMPVGS10a are in main` (and the rows open at high, by id), `Frozen clauses changed: none`, tests red on main too if a step found any, the open list
- **FINDINGS**: for each row that says `proved` under `## Shared code` of TIMPVJS08 one line `- <date> (track TIMPVJ; TIMPVJ-P1, <severity>, open; for the owner of <file>): ...` with the row's id, what was tried, what came out and the proposal; none for a row that is refuted or was not tried
- **This step's report**, three lists whose lines start with `- `:
  - `## Screens owed`, at least 3: Jobber in the picker, its sign-in, its list of objects, the words for `not_allowed` (which scope is missing) and for a long wait; say which of them the spec of TIMPVW covers and which nobody does, and that none is offered before the terms allow it: the upload of an export file stays the first way (board order 507)
  - `## Notices`: every notice code of the source with an English sentence a person understands: TIMPVW puts them into the catalog (TIMPVG brings the namespace `connectors.importNotices`). `notes_not_read` is an upper bound: Jobber may show one note on several objects, client notes that were read included. Its sentence says "up to". `rows_moved` (the list moved while it was read, so a row may be missing until it is read again) and `rows_fewer` (rows were deleted during the read, or passed over) are signs, not proof: their sentences say "may", and that a new full read settles it
  - `## Left out`, each with the notice that counts it, or "not counted": the salesperson of a quote and the order of quote lines (not counted); objects TIMPVJS04 names; notes other than those of clients; lines of jobs, invoices and visits; form answers and the assessment of a request; contacts and tax rate of a property; payments of an invoice; further people of a client; the author of a note; custom fields of
    team members and values of kind LINK; tasks, events, products, tax rates, files; archived rows and leads, if the lists leave them out

## Done when

- the documents have their sections, THREAT_MODEL its paragraph and HOWTO its row; every sentence agrees with the code; no fact is given as checked against Jobber
- the terms line, with address, date and the four answers, is the first of this track in HUMAN_TODO; the report has its three lists
- no line of another track is removed; no file outside this track's differs from main
- the three commands of the gate note exit 0

## Out of scope

Code, tests.
