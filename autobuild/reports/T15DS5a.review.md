Verdict: APPROVED. The one MUST is repaired and its window is closed. One runbook query has to be corrected (N1), and `pnpm verify` has to pass before the merge.

# Independent review of T15D step S5a: posted financial documents are kept when an account is deleted

Two looks, both by reading only. The reviewer did not see the work being made and ran no test, migration or query. What is said below about test runs is the builder's report.

Commits, on the base 18c65feb4e2084ab2a6e5a8f3d64e0b2fddd3225:
- 4430100d31dd0aaeb36b6d4ccf72d96d42761f7e (the step)
- 4cb2e0eb3c18d616cc5739f13f2ae096bbfa0c85 (format)
- 25854ebaedadd6b0bd2cf8656871ea9bba97042f (repairs of the first look and of four red tests)
- 839e7be36278fc1950a959ceff7ee01a432d8fd2 (cases for planted faults that stayed green)
- b9eeb561baaa30b0b597dc7cfc7751622eaf43d0 (decisions)

Short paths: `L/` = `packages/server-admin/src/lifecycle/`, `T/` = `packages/server-admin/test/lifecycle/`.

## The main departure from the design: the books are not closed

Accepted. The comparison of numbers and versions runs inside the transaction that ends the account's writes (`closeTenantUnless`). That transaction waits for writes under way and holds off later ones. Documents and stored files can only be added, so equal numbers mean the same set. Every document update found in the record store raises `version`. A refusal leaves nothing closed.

## Findings of the first look

| | Finding | State |
| --- | --- | --- |
| M1 (MUST) | A runner that slept past its lease could finish a `documents` file with older content. A posted invoice was then removed though it was in no file. | Repaired, see below |
| S1 (SHOULD) | An earlier deletion counted as proof by its mark alone, which comes before the last comparison. | Repaired: `filesRemoved` must be set too. It is saved after the comparison and before the first object goes. Has a case. |
| S2 (SHOULD) | The test "fails in the middle" took the storage away before the first byte. | Repaired: it fails from the second write on, inside a bundle of three; also the case where it comes back. |
| S3 (SHOULD) | Findings were marked REPAIRED before anything had run. | Settled: the builder reports the named cases green. |
| Y1 (MAY) | A file written again under the same name kept its old registry row. | Repaired: other facts end the deletion `documents_incomplete`, before the line. |
| Y2 (MAY) | `purge` looked for unkept documents before it ended the writes. | Repaired, in `objects` too. Has a case. |
| Y3 (MAY) | A comment promised more than the code does when the configuration cannot be read. | Repaired: comment corrected, case added. |
| Y4 (MAY) | The comparison has 10 s per statement; a very large account on a cold cache might need more. | Open: not measured. A timeout removes nothing; the deletion fails and says so. |
| Y5 (MAY) | A posted row without a time of posting led to empty files without end. | Repaired: it stops with the document's id. |
| Y6 (MAY) | Copies left by a deletion that does not end were not in the threat model. | Repaired |
| Y7 (MAY) | Runbook: which pass counts, and how to find a file id. | First part repaired; the query is wrong, see N1. |

## M1: is the window closed?

Yes. `ended` is saved under the lease before every finish, or together with the last page (`L/retained.ts`, `writeRetainedFile`). After `ended`, nobody adds a page.

- **A second runner took over and appended.** The sleeper had not saved `ended`, so its next save is refused and it never finishes the file. This also holds when it wakes at "the object exists already": it must save before it registers.
- **The sleeper had saved `ended`.** The second runner can only finish the same content. A later document goes into a part of its own. A late `put` writes the same bytes.
- **Multipart upload.** After `ended`, both hold the same upload and the same last part. The second completion is refused by the store; the next try finds the finished object and registers it. If a sleeper had sent other bytes for a part before its refused save, the pending hash or the part's tag no longer fits. The deletion then fails with nothing removed.
- **A pass started anew.** A later pass, and a later deletion, use other names. An older pass can never overwrite them.
- **The same pass under the same names** (only after an older release dropped the position). The object can be overwritten there. The registry row then does not fit, or the size does not fit the cursor, and the deletion ends before the line. The old row of that failed run may stay wrong; the runbook says that such files prove nothing.
- **Monthly archive.** Its last page is saved with `ended` in one save, so there is no extra write. Its registry row takes the facts of the new copy, so the new check does not refuse it. The comparison before a month is dropped is unchanged.
- **The check on the finished file.** Size against the cursor; rows, size and hash against the registry. It runs for each file inside the phase `documents`. The phase reaches `done` only after every file passed, and the line asks for `done`. So it stops before the line in every order.

The tests hold a runner at three points: after the last read, before it looks for the object, and right before the `put` (both kinds of file). They read the files back and compare the hashes.

## The two root causes behind the red tests

- **`purge` saves the tables it passed when a slice ends on the way to the audit tail.** Right, and it skips nothing. A table is passed only after a batch found it empty, and the writes were ended before. The same save existed for a slice that ends between tables. After the last table every table is looked at again; a row found there starts the list anew.
- **The clock step in `T/delete.test.ts` went from 150 to 300 ms, the lower bound from more than 5 runs to more than 6.** Legitimate. The test throws once at each of now five phase ends, and five tries without a slice that ends normally are the limit. No limit was changed, and the case for that limit stands in `tick.test.ts`. A normal deletion does not throw at a phase end, so the new phase does not bring it nearer to the limit. The new bound is the stricter one: five throws and the last run are six, so more than six proves a stop by the budget, which the old bound did not.

## New in the second look

**N1 (SHOULD). The runbook's query for the file ids finds nothing.** `docs/RUNBOOK.md`, below the table of codes: "in the tenant's database as its owner: `select … from tenant.document_renders …`".
Row security is forced on this table, so it binds the owner too. Without `app.tenant_id` the answer is empty. Staff with a missing file would read that the document has no files. No data is lost by it.
Repair: run it as `erp_admin`, in the same frame as the count of posted documents above it (`begin read only; select hosting.enter('<tenant id>', '<database_id>', false); …; rollback;`).

## Found right in the first look, unchanged

- Resumes and counts; three passes, then an end with nothing removed.
- Automatic deletions still end `posted_documents` at every look and once more inside the closing.
- Access: `audit.read` lists, `tenants.write` gets a link of 15 minutes, audited; key and account are matched.
- Years: posted in March 2026 is kept until 1 January 2035.
- Migrations 1517 (platform) and 1518 (tenant): additive in effect, short locks, right schema.
- The staff confirmation: a stale number and an unreadable count both refuse.

## Conditions and known limits

- This release must run on every server before any account may post documents.
- A stored file that is lost for good blocks the deletion until step S5b. The deletion says so.
- Not kept: drafts, files attached by hand, and invoices that are records of a customer's own type.

## Not checked

- `pnpm verify` and the checks that need the database or a build were not run by the builder in this round either. They have to pass before the merge.
- Not all 81 planted faults ran again after the last changes to the tests; the builder reports that each was red once.
- Behaviour against a real S3 store: the tests use a stand-in. Query plans and times on large tables (Y4).

## After the review

N1 is repaired as proposed: the query runs as `erp_admin` after `hosting.enter`. That role may read the table, and row security is forced on it for its owner too, both read from a migrated database.
