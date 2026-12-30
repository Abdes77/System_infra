# Review of the plan of track TIMPVM

Three critics (architecture, step design, gates and cost) and additions of the chain session, worked in on 23 December 2026.
Each was checked against the code first. Steps are named by their new numbers: the old TIMPVMS05 is now 05 and 06, the old 06, 07 and 08 are 07, 08 and 09.

| Finding | Result |
| --- | --- |
| A1 moved people reported as deleted | Applied (S02, S03, S05, S06, S07 H8): `import_person`, a queue `q` in the place, at most two calls a page, 25 rows a page in a read of changes. Lookups run in whole reads too. In a read of changes the walk of folders now comes before the people, so that every folder is known when a deletion is judged. What a first read does with a move stands in S05 |
| A2 404 for a folder of the mark | Applied (S06 `lost state`, S07 H8): `cursor_expired` at any stage; `folder_gone` only for folders the mark does not have |
| A3 facts from Microsoft's pages | Applied differently: nothing is fetched (this session may read no repository but its own). The critic's facts stand in S01 with the origin `docs (read by a plan critic on 23 December 2026, not re-read)`; the gate knows the word |
| A4 empty default folder | Applied (S02, S04, S05): `home` may be `null` in place and mark, folders above the listed ones are walked (`up`, at most 5), notice `default_folder_unknown`. `emptyDefault()` gives 105 rows with either value of `defaultListed`; a further option `root: 'gone'` shows the loss, 87 rows. The notice comes in all three cases, since the source cannot tell them apart |
| A5 rows that are not whole | Applied (S06): looked up like a removed one; `partRows()` must finish |
| A6 row and removed | Applied: on one page by the lookup. Across pages the interface allows an id in `deleted` that an earlier page gave (run.ts checks page by page), so a confirmed 404 is passed on. TIMPVW must let the later word count, not "the row wins" (Q40.340): a line in docs/DECISIONS.md, S06's report and S09 |
| A7 address of the default folder | Applied (S03, S05): one request more, `import_home`, then the folder's own address. Both are made for the first page: the kit's cases on page two need rows on page one |
| A8 `account` | Applied (S03, S05) |
| A9, S10 size of the place | Applied differently: without folder names (below) the list of folders is bounded at 40,000 characters, not 48,000, which leaves 10,000 for `q`. The largest place is 59,096 characters, and `limits` builds it |
| S1 the exact list of sources in pipedrive.test.ts | Settled by TIMPV1, which moves it into packages/server/test/intake/sources/registry.test.ts. S05 adds one line there (the gate counts `1 0`); every other step protects the file, and pipedrive.test.ts stays protected in all. Not in the tree yet: TIMPV1's new head must be merged before S05, and S05's brief starts with that check |
| S2 sign-in at the fake | Applied (S03, S07 H10): the test wraps the gate; both OAuth test files and kit.ts stay as they are |
| S3 the kit's flood | Applied (S02), with the test at 3,100 rows. Since A7 the kit's case floods the small answer of `import_home` first, so it no longer depends on it |
| S4 | The same as A4 |
| S5, C1 describes of other files | Applied to every test gate: own file, outermost describe. Tried on made-up results: it complains when a describe is missing, when only another file has it, when it is only an inner one, and when a case of the kit is missing |
| S6, C12 S04 beside other steps | Applied: deleted from brief, plan and spec; S04 now follows S03 |
| S7 more members of the fake | Applied (S02), with some more for the new cases (`binPerson`, `emptyAfter`, `emptyChanges`, `rowAndRemoved`) |
| S8 empty 204 and 304 | Applied, corrected by addition 3: the operations of lists add `empty: true`, since `read` does not know what was asked |
| S9 the token that comes back | Applied (S05, S06): `bad_answer` for page tokens only |
| C2 unshallow | Applied (S08, brief and gate) |
| C3 attempt 2 of a sonnet step | Applied: the line in docs/DECISIONS.md is corrected. ab.mjs was not changed; the orchestrator starts that attempt on opus at high by hand |
| C4 first full run | Applied (S03, S06, S07, S08): prune, one CPU free, one repeat, every failed outside test named |
| C5, S11 rescue ids in patterns | Applied to every pattern over commits |
| C6 stale copy | Applied by content, not by times: the git hashes of the seven shared files are noted before the run, and the gate compares them and that the run began after the note and after the last commit of the step before |
| C7 files outside the track | Applied to S03, S05, S06, S07, S08 and S09 |
| C8 lines in the shared tests | Applied (S03): contract.test.ts 2 added and 1 removed (its title), registry.test.ts 2 and 0, against the last commit that is not the step's. Tried in a copy of the repository |
| C9 origins | Applied (S01): only the table of "Outlook facts" is counted |
| C10 K6 | Applied (S08): start 80.3 ms and 319.71 kB, judged on kB; run once, the gate reads the result |
| C11 threshold | Applied: 63,000. TIMPV1's closing run had 63,017 (docs/BUILD_REPORT.md) |
| C13 lines owed to Fable | Applied for S03. Not for S07: section 13 of COORDINATION.md names sign-in, not hardening; S07 gets a line only if it changes the sign-in |
| C14 S07's reading list | Applied. harden.test.ts has no describes `A1` to `A13`, only tests of those names: corrected |
| Split of the source step | Done: S05 the whole read, S06 changes and lookups. S05 has no full run of its own; it runs all tests of sources and connectors, and S06's full run covers it |
| Addition 2: no text of the customer in cursor or mark | Applied (S02 to S07): folder names are out of the place. `import_folder` asks for the name with each page of a folder's people that has rows. That is right for renamed folders and for several of one name. S07 has a new row H14 |
| Addition 3: empty answer in the middle of a list | Applied (S05, S06, H8). The kit's case `empty-body` answers every request with 204 or 304 from the first on and wants a finished read without rows, so an empty first answer ends the list. After a page token or a number it is `bad_answer`. After a delta token it means no change, and the token sent is kept |
| Addition 4: no wait in lists other than rows | A known limit (docs/DECISIONS.md, S05, S09): define.ts is not changed, and no wait is thrown away, since the source never sees one |
| Addition 5: every request a GET from constants | Holds; in H12 |

**What the merge changed** (07c9094ba to 6705d9618). `ConnectorOperation` has `rows`, `readError` and `raw`; S03 says that none is set. All paths named in the briefs exist, but for registry.test.ts of the sources (above).

**Left as known limits.** A person moved during a read of changes into a folder made after the walk is `deleted` until the next read. While the default folder is unknown, someone moved to Deleted Items stays. That Deleted Items answers with its own folder is an inference: the live check looks at it.
