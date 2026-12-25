No changes needed.

No code, test or document was changed by this review. No frozen contract file changed in the step.

## What was compared

`attachmentForModel` against `files.download`, step by step (by reading, and by the tests):

| Step | `files.download` | `attachmentForModel` |
|---|---|---|
| Features, support session, preview | request path | `mayUseFiles` first, `NotFoundError` |
| Access | `{ db, store, schema, policy }` of the caller's context | the same four of the caller's context; no `systemPolicy()` |
| Check | `fileForDownload` | the same function, the same four ids |
| Refusal | conflict with the code | `{ kind: 'other', code }`, nothing read |
| Bytes | signed link for `check.file.id` | `readStored` for `check.file.id`, never the id the caller sent |

- **Nothing before the check:** the first read of the store and the read of the `sha256` column both come after `fileForDownload` gave the file. The hash query names tenant and id.
- **No copy kept:** no write, no cache, no module state. The lines live only in the returned object. Pictures are read and cut again at each call, also in `fileForModel`.
- **Caller-supplied ids:** `fileForModel` uses its id for the store only after `ownFile` accepted it for this user. A scan verdict is set only on a file still `scanning`, so a file read as `ready` does not turn `infected` later.
- **Way out of the block:** `neutral` runs before marks are removed from the name, and neither step can make a `<`, `>` or `"`. Lines have lost line breaks and control characters in `limitContent`, also those kept in `assistant_files`.
- **Slices:** the longest line with the longest name and the marks is far under 8,000 characters, so each call before the end gives at least one line and `next` always grows. Odd `from` and `count` count as 1.
- **Tests:** expected values are written by hand, contexts come from the API's own request path, store reads are counted, and `files.download` is asked beside each attachment case. No test was weakened.
- **Second implementation (rule 15):** none found. The gate, the reader, the cutter, the hash and `neutral` are the existing ones. The `export` of `TAG_CHARS` in `limits.ts` avoids a copy of the pattern.

## Noted, not changed

- Low: a line of a file may still hold U+2028 or U+2029; only the name loses them. It cannot close or open a block, but text after one can look like another numbered line inside the same block. The brief asks only `neutral()` for lines, and the cleaning of lines is `limitContent` of TAS9S03. TAS9S07 may decide.

## Commands run

- `ASSISTANT_FILES_KPI=1 pnpm test packages/server/test/assistant-files --reporter=default`: 7 files, 108 tests passed. The text of 1 MB printed `KTAS9C whole p95 42.4 ms`; the line of the photo was cut off my output, its limit of 300 ms was checked and passed.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- `pnpm check:db-access` and `pnpm check:imports`: ok.
- The full `pnpm verify` was not run, as the brief says. The builder's log ends with `VERIFY-END exit 0 in 1558 s`.
