STATUS: DONE

# TLFCS07: shared reading in the file store

Verify: exit 0
1434 s, one full verify shared by TLFCS07 to TLFCS16 (board order 159) on git tree 577158519ce55ea74f7d519ea7aa32663a6814be, which holds the code of all ten; this step's files are unchanged since.

## Built

- `packages/server/src/adapters/object-store.ts`: `sharedKey`, `MAX_SHARED_BYTES`, `readShared(key)` in the S3 store and the local stand-in, and the header comment.
- Tests: `packages/server/test/files/shared-read.test.ts` (126 cases), `packages/server/test/isolation/finder-shared.test.ts` (6), with the helper `packages/server/test/files/shared-support.ts`.
- `adapters/index.ts` and `dry-run.test.ts` needed no change; the latter uses `createLocalObjectStore`.

## Done when

The brief's `pnpm test ...` line in this tree: exit 0, `Test Files 13 passed (13)`, `Tests 247 passed (247)`. `pnpm test packages/db/test/security`: exit 0, `Tests 88 passed (88)`. Biome on the four files: no fixes.

- **Refused spellings, both stores.** 114, a case each: `bad_input`, one fixed message that cannot repeat the key, no command sent to S3, no call of `node:fs/promises`. Eight good forms are read byte for byte, the longest of 300 characters.
- **K1.** `finder-shared.test.ts`: every spelling built from the ids of A and of B is refused on both stores; links inside `p/finder/` (absolute, relative, chained, to a folder, hard) are refused; `removeTenant(A)` leaves the shared files and B's file, and a shared read after it answers; no method that takes ids reaches a shared file. Controls show the bytes would come out if a key or link got through.
- **Over 4 MiB, missing, empty, refused by the store.** The first three on both stores, with exactly 4 MiB read. A 403 of S3 is `store_failed`, never "no file"; on disk the refused cases are links out of the folder, a loop, a hard link and a pipe.
- **`packages/server/test/files`** passes, and no file that was there is changed.
- **The three phases and the full verify** were not run by me in this tree. The phases ended with exit 0 in the draft's own tree; since then one sentence of the header comment changed, and this tree also holds other steps.
- **The section for the threat model** is below.

In the draft's tree I put ten faults into the adapter one at a time (regex with /m, with /i, no type check, no `..` check, length 301, no link check, no hard-link check, no size check before reading, an S3 range a byte short, a key below a file not null). Each made the new tests fail, and the code was put back.

## Not proven

S3 ran against a client in memory only. That a real bucket answers 416 for an empty file with this range, which is taken as empty, is S3's documented behaviour and was not tried.

## For the reviewer

By key text no tenant's file can be reached, on S3 or on disk, as far as my tests show. Two ways remain on the local stand-in, and both need somebody who can write into the store's folder:

- A hard link in `p/finder/` to a tenant's file is refused while the file has two names. After `removeTenant` the link is the only name left, and it would be read. Nothing in the product makes one; the import's store renames.
- Between resolving the path and opening it, a folder of the path could be swapped for a link. The last part cannot (`O_NOFOLLOW`).

On S3 a 404 for a missing bucket also answers null, as the other reads do; the brief says 404 is null. The one caller in this tree is `finder/catalogue/files.ts` (TLFCS08). I read only its first part, not how its keys are made; the check that no request text gets into them is yours.

## Deviations:

1. `getBytes` inside the S3 store takes a checked key instead of two ids, so tenants' and shared files use it alike. `read` and `readRange` pass `objectKey(...)` and do what they did.
2. The brief leaves open: a dangling link and a key below a file answer null; a pipe or other special file, and every other disk error, is `store_failed` with the error's code and no path.
3. The decision lines are in `.tmp/decisions/TLFCS07.md`, not in `docs/DECISIONS.md`, as the orchestrator asked.

## Reuse

The store's own checks and errors and `test/files/support.ts`. No package added and no search made: this is platform code (rule 14).

## Skipped:

None. No `docs/HUMAN_TODO.md` entry, no screen left out.

## For docs/THREAT_MODEL.md:

| Files, shared reading (track TLFC) | a caller of `readShared`, the one method of the store that takes a key, reaches a tenant's file, or a tenant's method reaches or changes a shared file | `sharedKey` lets through only `p/finder/` and 1 to 6 plain ASCII parts, at most 300 characters, never `..`, and the key is used exactly as checked, while every tenant's key starts with `t/`; the stand-in also refuses a link out of `p/finder/` and a file with a second name; at most 4 MiB; errors name no key; the store has no write, list, link or removal for shared files and no route answers one | `packages/server/test/isolation/finder-shared.test.ts`, `packages/server/test/files/shared-read.test.ts` |
