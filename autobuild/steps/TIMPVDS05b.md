# TIMPVDS05b · Documents

## Gate note

The gate reads the documents and runs `node tools/verify.mjs --only check`. Documents only: no test and no full verify; the run of TIMPVDS05a stands.
**Reviewer.** Read each sentence against the code and the reports, not against the brief; look up at least ten names, numbers and codes and list them; check each quotation of the terms against autobuild/VENDOR_TERMS.md. After a change: `node tools/verify.mjs --only check`.

## Outcome

Someone who did not build this can switch it on, knows what the owner must answer first, and knows what was never tried against monday.com. **No request to `api.monday.com`** (its schema file included), no account, no key: the vendor's terms wait for a lawyer (autobuild/VENDOR_TERMS.md). Its public documentation may be read.

## Read

- the reports of TIMPVDS01a to 05a, their `Known limits:` and findings; docs/DECISIONS.md section "Final build, track TIMPVD"; autobuild/handoff/TIMPVD/NOTICES.md
- packages/server/src/connectors/types/monday.ts and packages/server/src/intake/sources/monday.ts, monday-long.ts, monday-subitems.ts: the code wins over a report
- autobuild/VENDOR_TERMS.md: "Ready-made entry" at its end, entries 1, 2 and 15
- docs/HUMAN_TODO.md section "Connected platforms: Pipedrive (track TIMPV1)" and item 12.TIMP-1; docs/ARCHITECTURE.md section "Reading from a connected platform (track TIMPV1)"; docs/BUILD_REPORT.md section "Final build, track TIMPV1"

## Owns

- added lines in docs/ARCHITECTURE.md, docs/BUILD_REPORT.md, docs/HUMAN_TODO.md, docs/HOWTO.md (one row), `- TIMPVDS05b:` in docs/DECISIONS.md

## Do not change

Any code, any test, any line of another track. **autobuild/UI_DEFERRED.md gets no row**, although autobuild/SPEC.md says so: no new row goes there since 23 December 2026 (autobuild/RULES.md, builder rule 16).

## Interfaces

- ARCHITECTURE `## Reading from monday.com (track TIMPVD)`: point to the section of TIMPV1 and do not repeat it. The closed set of documents, the operations, what the connector judges and what the source judges, how a board, its subitems and a multi-level board become objects, how a list the vendor cut is finished by ids, the cursor and its 60 minutes, long boards by groups and the refusal, how lists by page number are guarded,
  why changes are `full`, each notice and code, the calls a read takes (the first page of 100 with its reason), the known limits, among them archived boards and items, and two for TIMPVW from autobuild/reports/TIMPVDS03b.review.md "For later steps" (nothing is deleted on `not_found` alone; a list may end `cursor_expired` again); the open points F8 and F9 of TIMPVDS04 as points of other tracks
- HOWTO, table "Commands": one row after `pnpm test:live intake-pipedrive`
- HUMAN_TODO `## Connected platforms: monday.com (track TIMPVD)`, each item with a `Confirm:` line of its own (the gate looks under each); each item starts at the beginning of its line as in the ready-made entry, `12.TIMPVD-2 (…) **…**`: the number not bold, no `- [ ]`, a space after it:
  - 12.TIMPVD-1 (owner, first): the ready-made entry of autobuild/VENDOR_TERMS.md as it stands, and one line more under it: the clause's address https://monday.com/l/legal/tos/ and the day it was read, 24 December 2026, and that 12.TIMP-1 asks the same for eight vendors. Give no legal opinion
  - 12.TIMPVD-2 (after a yes) a test account with the data of section 6 of the vendor note, and one in the EU, since one address for every region is to be shown
  - 12.TIMPVD-3 the live check, `pnpm test:live intake-monday` with `INTAKE_MONDAY_TOKEN`, never in the repository; the token can write, so regenerate it afterwards, which ends the old one
  - 12.TIMPVD-4 every point of "Not confirmed" of TIMPVDS01a; whether an item's `updated_at` moves when it is dragged to another group or place, on which the notice `rows_moved` stands; the three unknowns of TIMPVDS04 and its review: whether `items_count` counts archived items, whether it is given for small boards, whether the vendor leaves out empty values (each would put a notice on boards that lost nothing); and `support.monday.com`, which answered 403
  - 12.TIMPVD-5 before the key is granted to a customer: TIMPVH is in `main` (without it a workflow step can call an `import_*` operation), TIMPVG's change of call.ts is in `main` (without it a token sent back in JSON `\u` escapes reaches a page), and the `API-Version` constant is one the vendor still serves (`2026-10` leaves "current" on 15 January 2027). Look in `main` and write for each of the two tracks whether it is there today
  - 12.TIMPVD-6 the end of the pasted token: from API version `2027-04` the vendor's API "accepts only OAuth 2.1 tokens", and no page says whether personal tokens still work then. Before the pinned version ends, the sign-in of TIMPVO must be there, or the vendor asked
- BUILD_REPORT `## Final build, track TIMPVD`: the steps and their results, the four readings (K6 with the line `Shell against main:` of 05a's report and that SPEC asks for "not worse than at the start": a difference, not "met", when it is over 0), the commands of 05a, `Not verified` (nothing was checked against monday.com), `Screens owed` (for TIMPVW, with the reason in docs/DECISIONS.md: the platform in the picker; the field for its token with where to find it; its list of boards with counts, calls and what is left out; reading progress, the reason for a wait and "read again from the start"),
  `Deploy: nothing`, `Frozen clauses changed: none`

## Done when

- the four documents have their sections; every sentence agrees with the code; no line of another track is changed; nothing is given as checked against monday.com
- 12.TIMPVD-1 is the first item of its section
- the report has `## Screens owed` with the same list

## Out of scope

A live call; code; docs/THREAT_MODEL.md; any screen.
