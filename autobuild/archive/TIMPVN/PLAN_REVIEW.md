# Plan review of track TIMPVN

Three read-only critics (completeness, step design, cost) read the plan and the eight briefs of 24 December 2026. Each finding was checked against the code before it was applied. The plan has ten steps after it; the old step numbers are in brackets where a finding used them. `validate`: valid, no errors, no warnings.

New numbers: S01 facts, S02 fake (protocol), S03 connector, S04 cells, S05 window rule (new, out of old S05), S06 fake (odd tables; new, out of old S02), S07 source (old S05), S08 harden (old S06), S09 acceptance (old S07), S10 documents (old S08).

## Completeness

| No. | Finding | Result |
| --- | --- | --- |
| 1 MUST | Wide tables rest on an order no page states | Applied: S02 has a switch for ties that differ per property list; S07 gives the place again and ends `refused` after ten tries, never a day of waiting; named in S01, S08, S09's live test |
| 2 MUST | A row edited between two groups can be half old | Applied: `last_edited_time` is compared; two edits within one minute are a known limit (S08) |
| 3 MUST | The source refuses its own cursor | Applied: 8,000 characters, test with three cursors of 2,048 |
| 4 MUST | H1 contradicts the known over-refusal | Applied: 9,999 anywhere and 10,000 in the last minute whole, else `refused` (S05, S08) |
| 5 | Deviations from the spec not recorded | Applied: SPEC "Changed by the plan", DECISIONS lines in S05 and S07 |
| 6 | Trashed rows are never reported | Applied: known limit in S08, text for TIMPVW in S10 |
| 7 | `Retry-After` can be read by `readError` | Applied: right, `callVendor` in run.ts drops `detail`. Named as a finding for the orchestrator (S03); run.ts is not changed |
| 8 | Alphabets of cursors and ids are unmarked guesses | Applied: cursors any printable ASCII without quotes, backslash, braces and brackets, and without `://` (the kit's `foreign-next` needs that one refused; brackets keep the gate's `[secret]` out); ids also `!'()*`, so our own keys now use `:`. In S01, the head, the live test |
| 9 | A 503 is never cured by a smaller page | Applied: asked once more at half the size in the same question. The runner allows it (up to four calls a question, the status is in the outcome) and the kit's case uses 500, not 503. The size stays in our cursor. A table that fails at 100 and at 50 rows on its very first page still waits |
| 10 | The list of tables throws away what it sees | Applied: the page search comes before the databases, adds unknown tables, notice `list_may_be_short` |
| 11 | Odd results have no place in the window rule | Applied in another form: every result, also a deleted one or one that is no page, needs a `created_time` and counts for the rule, so it is handed on once like a row; held rows give no notice and cost no call |
| 12 | The kit forbids a UUID check on row ids | Applied (S04, S07); confirmed in the case `bad-text` |
| 13 | A deleted column in a small table ends the read | Applied: `bad_answer` only when three or more other columns were asked for and none came; the small table is in H4 |
| 14 | `dollar` is not sure | Applied: the page lists the name only; `bitcoin` has no code either |
| 15 | Groups that do not fit in three | Applied: one `groupsOf` for connector, fields and source |

## Step design

| No. | Finding | Result |
| --- | --- | --- |
| 1 MUST | Side by side destroys work in one checkout | Applied: sentences removed, steps run in the listed order |
| 2 MUST | The cursor again | Applied, see completeness 3 |
| 3 | The live lock opens on the wrong line | Applied: anchored on the item's own id in the brief and both checks, with that case tested |
| 4 | The fake lacks what the kit asks of every table | Applied: two rows, `raw`, a `since` each, asserted in S02 |
| 5 | The fake's `notices` are specified wrongly | Applied: only those of `read`; the source sets `object` on every one; list notices apart as `listNotices` |
| 6 | Row ids | Applied, see completeness 12 |
| 7 | `rowOf` lacks `missing` | Applied; `rowOf` takes the parts of all groups |
| 8 | SPEC contradicts the briefs | Applied |
| 9 | S01 against RULES.md and its own gate | Applied: hosts named, full addresses, what to write when a page does not open |
| 10 | "No request" is not proved | Applied: the output is read in both locked ways, and a test `locked: no request` with a gate that throws |
| 11 | No browser test of the staff page | Applied: the existing `e2e/admin/connectors.spec.ts` in S09; no new browser test |
| 12 | The proof leaves out the source | Applied: `intake/sources/index.ts` and its `registry.test.ts` are shared files; a change of the track's other files after the run must be named in the report |

## Cost

| No. | Finding | Result |
| --- | --- | --- |
| 1 MUST | `fable` in `models` | Applied: `haiku`, `sonnet`, `opus`. This departs from CHAIN.md step 3 ("the four tiers"), because `ladder` and `reviewer` in `ab.mjs` would start it, and nothing here is on COORDINATION section 13's list for it |
| 2 MUST | Tests near vitest's 5 s limit | Applied: at least eight `it`s with a seed each, real sizes in memory, one second each |
| 3 | The full run of the hardening step is repeated | Applied: none in S08, S09's run covers it |
| 4 | The 950 s branch, the selftest run too often | Applied |
| 5 | The source step is too big | Applied: S05 is the window rule, sonnet/medium |
| 6 | The window test runs twice | Not needed any more: its describes are checked in S05 |
| 7 | The fake is too big for one sitting | Applied, both parts: filler rows come from a loop, and the step is split (Pipedrive's fake alone is about 1,630 lines), the odd tables after the cells they follow |
| 8 | Two copies of `isPropertyId` | Applied: `intake/sources/notion-ids.ts`, written by S03; the import direction is the one pipedrive.ts has already (`answer.ts`) |
| 9 | The hardening repeats the source's tests | Applied: cite, do not repeat; shorter reading list |
| 10 | Nobody runs the live test's body; its review could go | First half applied: a temporary copy runs against the fake. The review stays, by the coordinator's decision |
| 11 | `protect` lists are too long | Applied: at most 62 paths; the check for files outside the track now runs in every step from S02 on |
| 12 | SPEC outline | Applied |
| 13 | S01's report has no size limit | Applied: about 15 KB, and later steps name the headings they need |
| 14 | The full-run block is copied | Applied: `autobuild/steps/gate.mjs` (`full`, `proof`), protected in every step |

## After TIMPVNS01: a fourth critic on the changed briefs and gate.mjs

Read on 25 December 2026, while TIMPVNS02 was being built. Each finding was checked against kit.ts, run.ts and the fake as it then stood.

| No. | Finding | Result |
| --- | --- | --- |
| 1 MUST | The kit's `bad-text` and `row-without-id` change one answer only, so a wide table can never pass them | Applied: the wide table exists by option only (S06), S07 proves wide tables itself and checks each group before comparing. So KIMP20 to KIMP22 do not cover wide tables; `wide tables` in notion.test.ts does |
| 2 MUST | "No cell holds `http`" contradicts `page:url` | Applied (S04): the file's address in files columns, rollups of files and notices |
| 3 | `changes` compares cells, and fewer rows leave more calls | Applied (S06): `since.ids` names rows whose cells are the same in both reads |
| 4 | `__proto__` in a literal makes no member | Applied (S06): computed key, `Object.hasOwn`. The unfinished fake of S02 was tried with such a column in schema, query and `edit`: it reads it rightly, so nothing to repair |
| 5 | Which codes refuse a page while cut values are filled | Applied (S07): four codes refuse, every other one leaves the gap |
| 6 | The proof takes any `Verify: exit 0` line | Applied: `proof` compares the report with the run's own line, `full` removes the old one first, and the fake and the tests of the track must be named when changed after the run (S03, S07, S09 tell the reviewer) |
| 7 | `held` and `gone` are not said for every rule | Applied (S05): the whole `next` for rules 1, 3, 4 and 5 |

## After TIMPVNS03: the briefs against the built connector (25 December 2026)

One reading agent compared steps 4 to 10 with the connector and the fake as built. Applied: TIMPVNS06 (a new export `fullNotionFake` holds all tables, so the tests of TIMPVNS02 stay as they are; `incomplete` needs over 100 items), TIMPVNS07 (an answer with `empty`, `capped` or a single `item` leaves the gap; no usable property id is `refused`, never an empty table; the rollup test edits the answer), TIMPVNS08 (H2, H7 worded as the connector and TIMPVNS07 say), TIMPVNS09 (how the live test sees what the connector does not hand on). No requirement, test or check was removed.

## The read as a whole, simulated (25 December 2026)

One agent modelled `read` of TIMPVNS07 against a vendor that is wrong or moving: 220,000 seeded cases as written, 100,000 with the repairs of findings 1 to 7. No row was lost or misplaced beyond what the briefs state. Applied to TIMPVNS07: a 503 halves the size down to 1 and the size grows again (before, a table that failed above 30 rows was never read); one value that cannot be had, or a 400 on its list, costs one gap and not the table; a list that ends with fewer items than the row showed leaves the gap; a column missing in some rows is counted; one order of ids for `groupsOf`; which members the first check asks; what our cursor may hold. Named as known limits in TIMPVNS08: cursors that take turns, a list newer than its row, a row restored from the trash.

An independent second reading of TIMPVNS03 (security) found no MUST. Its SHOULD (a token given back in a JSON escape passes the shared cleaning) is repaired in TIMPVNS07 by `cleanSecrets`, and H9 of TIMPVNS08 attacks it.

## The fake against the vendor's pages (25 December 2026)

One agent compared the fake and the connector with developers.notion.com and its schema. The connector's requests hold but for one thing no page settles: how an encoded property id stands in `filter_properties` (the live check asks). The fake was kinder in places (pages always full; tables that cannot be read never listed; empty forms the vendor does not have) and one rule of notion-cells.ts missed a cut (more than 25 mentions left in place). A new step, **TIMPVNS02b**, repairs them before TIMPVNS06 and TIMPVNS07 build on them. To add to "Not stated" of TIMPVNS01: the Python and Go examples of the vendor encode the id a second time; what stands in place of the 26th mention; whether more than 100 pieces of a text are cut. Named, not repaired: the runner drops `Retry-After` and waits 30 s first, the vendor's budget can need longer than a minute; the cursor pattern would stop imports if the vendor changed its form.

## The lists, simulated (25 December 2026)

One agent modelled `objects`, `fields` and `users`: 5,610 lists and 22,005 lists of fields and users as written, about 31,000 with the repairs. It found eight MUST: one broken table ended the whole list; 100 large schemas could never be read; an expired cursor was `refused`; lists without an end; a shifting search lost tables without a word; a moved table came twice; an index into relations lost or repeated columns; an empty answer ended a workspace's list. All are settled in a new step, **TIMPVNS06b** (opus, high), which takes `objects`, `fields`, `users` and `account` out of TIMPVNS07, by now too large for one step. The describes `objects`, `fields` and `users` moved with them from the check of TIMPVNS07 to that of TIMPVNS06b, whose tests TIMPVNS07 runs again; nothing else left a check.

A critic read the new and changed briefs before they went in: eight MUST and nine SHOULD, all applied (among them the check "files outside the track", which did not know notion-lists.ts; what `fields` answers when the asked table itself cannot be read; 409 on every call; a search that is too large even at one table). One loss stays as a known limit in TIMPVNS08: a table that only its database names, moved while the list is read.

## Second reading of TIMPVNS04 by attack (25 December 2026)

99,877 generated rows with 1,257,672 values against an independent reading of the rules: no wrong cell. One SHOULD (three currencies of the vendor were plain numbers without a word) and four small points go to TIMPVNS02b, which owns notion-cells.ts; the runner's limit of 1,000 notices a page goes to TIMPVNS07.

## The brief of TIMPVNS06b simulated as it stands (25 December 2026)

A second model, on the connector's own `build` and `read`: about 27,000 lists and 16,000 lists of fields as written, 11,000 lists with repairs. The core holds: no table that a search or a page names was lost without a notice or given twice. Nine wordings changed: labels that stay different across questions, when `tries` goes back to 0, an outage against a broken table, a database that fails while its tables are being given, room for ids, sizes per phase, odd ids counted once, ids that cannot be decoded.

## The last briefs against the changed plan (25 December 2026)

One agent read TIMPVNS06, 08, 09 and 10 against the plan, the kit's cases, the code and `main`. Applied: TIMPVNS06 (size bounds, no odd name on a title, columns in the source's order), TIMPVNS08 (one attack asked for something the shared cleaning makes impossible: now a known limit; the limits of the lists), TIMPVNS09 (a third lock, `ERP_LIVE`, since `pnpm verify` collects the live test too; `Answer: yes` beside the tick; four open questions of the vendor), TIMPVNS10 (the clauses are checked by their words, the line must be unticked, the two new steps).

**Full runs.** The plan had full runs in TIMPVNS03, 07 and 09 only. Chain F's decision of 24 December, 23:57 UTC (after this plan was written) asks for one full `pnpm verify` per build step, small steps joined, in a clean worktree of the step's commit while the review goes on. From TIMPVNS02b on the track session does that: one run on the commit of TIMPVNS02b for TIMPVNS02, 04, 05 and 02b, which were closed on their own tests and the phases; one for TIMPVNS06 and 06b; TIMPVNS07 and 09 have their own; the closing run covers 08 and 10. Results stand in `autobuild/handoff/TIMPVN.md`.

## `read` simulated with the real files (25 December 2026)

A second model of `read`, to the letter of the brief, with the runner, the window rule, the cells, the connector and the kit as they are: all 40 cases of the kit pass; 32,000 random tables with 1.07 million rows, 5,000 more on TIMPVNS02b, 720 faults one by one. No row lost or twice, no value in a wrong place. One MUST: a wide table whose groups give pages of different length was refused; pages are now cut to what they have in common. Five SHOULD (a sure cut that lost its count, twice; a column that never answers made each page wait; a missing date named only its first column; an odd id value ended the table) are in TIMPVNS07, four notes in the known limits of TIMPVNS08.

A trial source ran the whole kit on `fullNotionFake` of TIMPVNS06: 40 of 40 cases, every hand-written cell and notice right by a second reading, lists equal to `listNotices`. Three points where the kit would not notice a wrong source got a test of their own in TIMPVNS07. Its case `hostile-param` is the longest (estimated 2.4 to 2.9 s of 5): no further table goes into `fullNotionFake`.

## After TIMPVNS06b (25 December 2026)

Its report asks for two repairs in connectors/types/notion.ts, which only TIMPVNS07 may change: both are in that brief now. The first full run of the track session (on TIMPVNS02b) is red in one test that is not of this track; see `autobuild/handoff/TIMPVN.md`.

## Before TIMPVNS10 (25 December 2026)

The reviews of TIMPVNS08 and TIMPVNS09 gave two words to the brief of the documents: `Answer:` stands indented inside its item, since the live test looks for it there, and the limit of one very large row is named.
