# TIMPVNS10 · Documents

## Gate note

Only documents change, so no full `pnpm verify`; `node tools/verify.mjs --only check` must pass, and the live test must still stop at the terms (`node tools/db/ensure.mjs` first). Sections are added at the end of a file, or after the last line of the list named; no line of another track is changed or removed (the gate compares with the last commit of TIMPVNS09). Nothing is added to autobuild/UI_DEFERRED.md or
docs/OPEN_QUESTIONS.md.

**Reviewer.** Read each sentence against the code, and the terms line against the words quoted below (the vendor's address gives a script shell to a plain request; that is no reason to call them unread). The line must be plain for someone who is no lawyer and must not promise that the use is allowed. Rerun only the check, and only if you changed something.

## Outcome

Someone who did not build this can switch it on, knows what was never tried against Notion, and meets the question of the terms first.

## Read

- autobuild/SPEC.md; autobuild/PLAN_REVIEW.md, the parts of 25 December (what the later readings left open belongs into TIMPVN-4); autobuild/reports/TIMPVNS02b.md and TIMPVNS06b.md; autobuild/reports/TIMPVNS01.md "Not stated" and "Terms", TIMPVNS08.md and TIMPVNS09.md whole, of the others the review reports; docs/DECISIONS.md section "Final build, track TIMPVN"
- packages/server/src/connectors/types/notion.ts, packages/server/src/intake/sources/notion.ts, notion-lists.ts, notion-window.ts, notion-cells.ts, notion-ids.ts: the code wins over a report
- docs/HUMAN_TODO.md section "Connected platforms: Pipedrive (track TIMPV1)" and item 12.TIMP-1; docs/ARCHITECTURE.md section "Reading from a connected platform (track TIMPV1)"; the last section of docs/BUILD_REPORT.md; docs/design/part-40-vendors/notion.md section 6

## Owns

docs/ARCHITECTURE.md, docs/BUILD_REPORT.md, docs/HOWTO.md (one row), docs/HUMAN_TODO.md; `- TIMPVNS10:` lines in docs/DECISIONS.md, one of them: the words of the clauses, which TIMPVNS01 could not compare, were read by the planner in the page as a browser shows it (`notion.notion.site`, the same page id), on 24 December 2026

## Do not change

Everything else. The head of connectors/types/notion.ts names the terms already; if it is wrong, say so in the report.

## Interfaces

**HUMAN_TODO**, a section `## Connected platforms: Notion (track TIMPVN)` after the one of Pipedrive's group. Each item starts at the line's beginning with `- [ ]` and has a `Confirm:` line. The first item begins exactly `- [ ] **TIMPVN-1 (owner, first): the terms.**` (a space behind the id): the live test looks for that line. Inside an item no line starts with `- [`.
1. **TIMPVN-1 (owner, first): the terms.** Say in plain words, with the address `https://www.notion.so/Developer-Terms-ba4131408d0844e08330da2cbb225c20`, "last updated 2 April 2026" and "read in a browser on 24 December 2026". Quote the clauses word for word ("You may not: …") and explain each in a sentence:
   - **3.1(l)** "solicit or receive End User tokens, credentials, or Bot tokens from End User": a customer pasting a token into our app is just that
   - **3.1(c)** "access or use the API in order to replicate or compete with the Services"
   - **3.1(h)** "use the API to develop an Integration that competes with or substantially replicates Notion’s Services"
   - for the same person to look at: **3.1(g)** "use any scraping, data harvesting, web crawlers, or other data extraction methods to extract data from the API", since an import copies a customer's data out

   On that text the entry with a pasted token **must not be switched on** without a decision of the owner or a lawyer. A sign-in (TIMPVO) would answer 3.1(l) but not (c), (h) and (g). Until the line is ticked: no account, no app, no token, no live check, `intake.notion` stays off for everyone. **Importing Notion's
   export file does not depend on this.** Refer to 12.TIMP-1. `Confirm:` a yes or no as an `OWNER:` line of docs/DECISIONS.md; then write `Answer: yes` or `Answer: no` into the item (it stands there as `Answer:` with nothing behind it, **on a line of its own, indented by two spaces inside the item**, or the live test stays locked; it wants both the tick and the yes); tick the line only on a yes; on a no the key stays off for good
2. **TIMPVN-2** (only after a yes to 1): a test workspace with the test data of section 6 of the note, and an internal integration with **read content** and **user information with e-mail** only, no write, no comments; its token
3. **TIMPVN-3** (after 2): `INTAKE_NOTION_TOKEN` set outside the repository, `pnpm db:setup`, `pnpm test:live intake-notion`; it reads and prints counts; revoke the token afterwards
4. **TIMPVN-4** (Claude, with 3): the facts no page states, copied from "Not stated" in short; each is then ticked in the head of the file it concerns, or the code corrected
5. **TIMPVN-5** (only after 1, 3 and 4, and after TIMPVH is in main): grant `connectors.core` and `intake.notion` to one test workspace, then to customers. Tell a customer to share the parent page **and every related table** with the integration

**ARCHITECTURE** `## Reading from Notion (track TIMPVN)`; point to "Reading from a connected platform (track TIMPV1)" and do not repeat it: the connector and its fixed requests, how tables are found and why the list may lack one, columns and cells with our keys, the window rule and why no row is lost or repeated, groups of columns, values cut at 25, changes, every
notice with what it means to a person, every code, the known limits of TIMPVNS08 and of its review (a single row of more than 100,000 texts ends the read of its table with `too_large`). For TIMPVW: **a row deleted in Notion does not come in a read of changes**, so deletions need a full read now and then and a comparison of ids; `list_may_be_short` and why a person can miss a table; it paces the lists itself (`Paged` has no `waitMs`), `not_allowed` of `users` does not stop an import, and `computed_columns` means "changes may be missing".

**HOWTO**, table "Commands": one row `pnpm test:live intake-notion` after the one of `intake-pipedrive`, with its locks.

**BUILD_REPORT** `## Final build, track TIMPVN`: the twelve steps with results, TIMPVNS02b and TIMPVNS06b among them, and which full run covers which step; KIMP20, KIMP21, KIMP22 and K6 with readings; the commands that prove it; `Not verified` (nothing was checked against Notion, the open facts); the terms in one sentence with 3.1(l); `Deploy: nothing to migrate, one optional variable`; `Frozen clauses changed: none`.

**Screens owed**, a heading `## Screens owed` in your report autobuild/reports/TIMPVNS10.md with at least four rows `| TIMPVN | TIMPVNS10 | <screen> | <what it needs> |`: Notion in the picker; its token form or sign-in, with the words on what to share; the list of tables with what was left out; the words for each notice and code. No screen exists before TIMPVW, so none is built here.

## Done when

- the sections exist, TIMPVN-1 is the first item of its section and unticked, and quotes the clauses with address, date and the day they were read, the token entry that must not be switched on, and the file import
- `INTAKE_NOTION_TOKEN=none pnpm test:live intake-notion` still says that the terms are not answered
- every sentence agrees with the code, and no fact is given as checked against Notion
- no line of another track is removed; the track's commits touch no file outside its own
- `node tools/verify.mjs --only check` exits 0

## Out of scope

Code, tests, docs/THREAT_MODEL.md (what belongs there is named in the report for the orchestrator).
