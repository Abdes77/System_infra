No changes needed.

# TIMPUS02 · review

Read: the brief, `TIMPU-common.md`, corrections 1, 2 and 11, the whole diff, and around it the request path (`rpc.ts`, `gate.ts`), `collect.ts`,
`detect.ts`, the isolation cases of the intake and the billing-stage matrix.

## What was checked

- **The feature.** `startSource` and `addSource` both pass `announced`, which refuses a document unless the caller says the feature is on; left out means off.
  `files.start` takes it from the features of the request. The check for `intake.core` runs before the input is validated.
- **Boundaries.** `ownProject` comes before anything is said of the text; `changing` refuses a preview first. The isolation entry swaps the project, and the cases
  over every procedure of the intake make the owner's valid call first, so they do not pass because the feature is off.
- **`addText`.** `read_as` is in the insert of the source, in one commit with it. No name or text goes to the audit entry, event, file row or log.
- **Tests.** `uploads.test.ts` keeps its closed list for tables; the documents have theirs in `document-files.test.ts`, written out and not read from the code. Nothing was loosened.
- **Matrix.** `billing-stage/matrix.test.ts` is unchanged, rightly: it expects `change` of every procedure it does not list and calls each one in every stage.
- **Rule 7.** Nothing was copied from elsewhere, no dependency was added. No frozen contract file changed.

Own attacks, in a test file that is deleted again (one run, passed): five `addText` at once at 18 sources (two answered, three `too_many`, 20 in the
project); lone surrogates, NUL, `__proto__`, `.txt`, a zero-width name, 80 characters that grow under NFC; 994,000 characters of HTML; 690,000 Chinese characters
(taken) and 1,000,000 (413); extra input fields `readAs` and `documents` (ignored); the ending `constructor` (`file_type`).

## Found and left, both low

1. With `intake.documents` on, `intake.core` off **and** the storage quota used up and enforced, `addText` answers `QUOTA_EXCEEDED`, not `NOT_FOUND` as the contract's
   comment, `docs/ARCHITECTURE.md` and the brief say: the request path asks the quota before the handler's own check. Reproduced. It gives away nothing but the
   workspace's own quota and writes nothing. The brief puts the check in `procedures/intake/documents.ts`; a repair would need a second feature key in the
   procedure's meta and in `gate.ts`, the shared permission path, which is not this step's.
2. 1,000,000 characters of a three-byte script do not fit in the 2 MB of a request (413). The builder reported it and recorded it in `docs/DECISIONS.md`; the track raises no limit.

For TIMPUS03: until a reader of documents is registered, `collectFiles` ends such a source `failed` with `reader_missing`, which drops its file.
The feature is off in every plan, and correction 2 has the later step change this.

## Run

No code was changed, so the gate's commands were not run again (`TIMPU-common.md`). The files of the builder's full run say `verify: ok`, exit 0, with the same code hash at start and end.
