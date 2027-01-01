STATUS: DONE

Two faults were repaired in `packages/server/src/intake/sources/airtable.ts` (F1, F2). One is kind 1 and goes to the
orchestrator (F3: the client secret in an answer; the place is `connectors/call.ts`). Four gaps are pinned by six new `known gap:` tests.

**Full verify** (it covers TIMPVAS03a, TIMPVAS03, TIMPVAS03b and TIMPVAS04a too, order 159): one run, exit code 0,
4,263 seconds, 97,466 tests: 97,403 passed, 0 failed, 63 skipped by their own rules (none of them in this track).

## Looked at

The test file is `packages/server/test/intake/sources/airtable-harden.test.ts` (89 tests, about 60 s alone).

| Row | What was tried | The test |
| --- | --- | --- |
| H1 | 12 addresses (host, port, user name, `//`, `@`, `\\`, `#`, `?`) as offset, base and table, both entries; the same as offset of an answer, then used; addresses beside every row of an answer | `H1 hosts` (4) |
| H2 | 25 ids (`/`, `..`, `%2F`, `?`, `#`, line end, U+0000, placeholder, letters of other scripts, 100,000 characters) as input, as object key, and out of an answer as base, table and linked table | `H2 paths` (5) |
| H3 | per question: cursors of the others, another object's offset, `__proto__`, a member too many or too few, `n` of other kinds, at and over its limit; text over 65,536 characters, by the runner and by the source alone; a base never allowed | `H3 cursors` (10) |
| H4 | 7 to 8 wrong kinds, `1e999` and 65 levels and more at every member of account, bases, tables, fields, records, cells and attachments; twins; a field deleted or of a new type between two pages; no body at each stage | `H4 answers` (12) |
| H5 | the same offset, offsets in turn, always new ones; an offset that always dies; four bases in all 24 orders, and a base that comes, goes or both, after each of 8 pages | `H5 without end` (13) |
| H6 | changing order with a stop after every page and with each first save failing; offsets dying after each page in turn; each page of a list asked twice; one base, then one table, slow, 500, 503, 422, 400, odd, no JSON | `H6 order and stops` (14) |
| H7 | every regular expression of the four files on 1,000, 10,000 and 100,000 characters of 14 kinds; 100 records of 498 fields with a notice in every cell, short and long names; 1,001 and 1,000 tables; 5,000 attachments; the largest cursors | `H7 slow patterns and size` (6) |
| H8 | three forms of 429 at the first page, in the middle and at each call of the lists; 20 misleading bodies, 13 pairs of status and word; 403 on one base and on all; two objects at once | `H8 limits` (12) |
| H9 | both kinds of token in names, cells, headers, ids, offsets, error bodies and `\u` escapes; the client secret in error bodies, headers and a cell; pages, codes, details, log, call records, audit rows, cursors | `H9 secrets` (6) |
| H12 | every operation of both entries with 22 foreign names and 56 hostile values (those of H1 and H2 among them); a whole import | `H12 only reading` (4) |
| H14 | one name in every free text of an answer; every cursor of both lists, with 1, 2 and 3 bases a page; plain, percent-encoded, `\u`, hex, base64 and base64url at every position | `H14 text of the customer` (3) |

Every row ends as the brief names it. Remarks:

- **H7, long names**: the page through the runner took 287 and 234 ms of CPU with short names, 280 and 230 ms with
  names of 8,000 characters (two runs, the least of 5 each).
- **H7 is measured by the pasted token** where a page is large: signed in, `callConnector` cleans text by text (G7 of
  TIMPVAS04a), and one record with 5,000 attachments, asked for in halves, then takes over 5 s.
- **H8, two objects at once**: their pages alone make 4 calls a second and are not refused. With the two lists of
  fields before them it is 6, and the first refusal comes. The test does that.
- **H9, ids of records and attachments**: `[secret]` stands there, as in a name; they never enter a path.
- **H4, names**: a field whose name is no text keeps its cells under a column named by its place, without a notice, as
  one with an empty name does. A table without a name has an empty one in its label. Nothing is lost.

## Findings

| What | Severity | Repair | Test |
| --- | --- | --- | --- |
| F1 bases that move between two asks of one page of bases: the cursor held the last base only, so a base that took the place of one already given was missing without a word, in `objects` and `files` (4 of the 24 orders) | medium | here: the cursor holds a SHA-256 of the sorted ids of the page (`page`, in place of `last`); other bases are `cursor_expired` | `H5` (`bases in another order`, `a base that comes or goes`, `the same through the runner and the gate`) |
| F2 `fields` of a table whose `fields` is no list gave our own two columns, as if the table had none | low | here: `bad_answer` | `H4` (`a table whose fields are no list`) |
| F3 the client secret of our integration, written by the vendor into a cell, a name or an offset, comes out whole: `secretsOf` in `packages/server/src/connectors/call.ts` (lines 490 to 503) cleans the values of the connection only | medium | kind 1, for the orchestrator: for a connector with `oauth` clean the client secret (and its Basic form) too | `H9` (`known gap: the client secret written into a cell comes whole`) |

Only Airtable can do F3, and it has the secret already; but a customer's staff would then read a secret that holds for
every customer. In error bodies and headers it was looked for and not found.

Proposed line for `autobuild/FINDINGS.md`, which a step may not write: "TIMPVAS04-F3, 2026-12-25 (medium, kind 1):
`packages/server/src/connectors/call.ts` lines 490 to 503: the client secret of a connector with `oauth` is not cleaned
from an answer. Test: `known gap: the client secret` in airtable-harden.test.ts."

Open at high: 0

**Known gaps**, each name ending `(turn round when repaired)`, its comment saying who closes it and what then to expect:

| Test | Who |
| --- | --- |
| H5 read: an offset that always dies ends every start at the same place (3 starts, 2 calls each) | TIMPVW: a fixed number of starts, then a code |
| H8 lists refused say `rate_limited` and nothing of a wait (3 forms) | TIMPVW: waits, counts, `quota_spent` |
| H8 two objects of one connection read at once are refused | TIMPVW: one object at a time |
| H9 the client secret written into a cell comes whole | `connectors/call.ts` |

That they turn red when closed is from reading the assertions; the files that close them are closed to this step.

**Red first.** With the source as it was, F1 failed in 4 tests and F2 in one.

**Faults planted in the three files of src, one at a time, 40 in all**, the diff of src compared by its hash afterwards:
all red in the end, among them both repairs taken out and F1 with the last base only. Two stayed green at first and
the tests were sharpened: the cursor's text not measured (the runner refuses it too; the source is now asked alone as
well) and a label cleaned for every notice (the long names were of one byte a sign; now they are Cyrillic). A slow
pattern hung the test instead of failing it; it now begins with 1,000 characters.

Known limits:

- Which bases a page holds is compared while that page is asked again. What moves after its last ask is seen only by the
  vendor's offset; whether Airtable's offset of bases holds the list as it was is not documented.
- The cursor of `read` is the vendor's own text, unchanged; a name in it would stay there.
- An offset of the vendor inside a cursor of `objects` or `files` is the vendor's text too.
- A token sent back in pieces or in base64 is not found (docs/THREAT_MODEL.md, "Known limits").
- The ids of records and attachments are not judged. TIMPF, which asks for a file's record by them, must check each part
  first (a line in DECISIONS).
- About 1,000 bases with ids of 63 characters do not fit into a cursor and give `bad_answer`; with ids of 17 they do.

## Done when

Run with the commands of the gate as the plan holds them:

- **The rows, findings, known limits and `Open at high: 0`**: above; the gate's look at them was run on the draft of this
  text, exit 0.
- **Tests of sources and connectors** with the look at the describes: exit 0; 38 files, 1,992 tests, 1,992 passed, 0
  failed, skipped or todo.
- **Figures of the source** (`.tmp/intake-sources/airtable.json`): exit 0; rows 485, missing 0, repeated 0, pages 8,
  stops 16, requests 581, badRequests 0, badBuilds 0, planted 3, found 0.
- **Titles of the known gaps, the line with order 159, the `tsc` line, no file outside the track**: exit 0 each.
- **Typecheck and lint side by side**: exit 0 (49 s). **`node tools/verify.mjs --only check`**: exit 0 (88 s).
- **The full run of the gate note**: exit 0, begun after the hashes were written, no file of the list changed since; the
  gate's look at it: exit 0.

`check` was red once before: the new test read the client secret from `process.env`, which `env-example` refuses. It now
asks `oauthClient`. The code after the runs above changed in one comment only, before the full verify.

## Deviations

Deviations:

- `airtable.test.ts`: two expectations of the cursor of `objects` name `page` in place of `last`, by F1. Nothing else of
  the older tests changed. TIMPVAS03.md and TIMPVAS03b.md "Interfaces" still say `last`.
- "Stopped before every save" for `read` is a loop of its own: `throwOnce` of the kit wants the same first page twice,
  which an order that changes does not give.
- H14 looks for hex too, H7 at `intake/sources/cells.ts` too.
- The fake and the connector are unchanged.

Existing code (rule 14): nothing searched; the step is tests and two small repairs of this product's own. The hash is the
server's own `sha256Hex`. No dependency added.

Skipped: none. The live check of Airtable is TIMPVAS05.

For TIMPVAS05: its brief still fits the code; what the documents say of the cursor of the lists must say `page`, and F3
belongs into the table **Known gaps** once it has its line in FINDINGS.
