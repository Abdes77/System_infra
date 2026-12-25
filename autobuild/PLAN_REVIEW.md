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
