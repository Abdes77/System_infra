No changes needed.

# TLFCS07: review

**Can a tenant's file be reached?** No key passed to `readShared` reaches a file under `t/`, on S3 or on disk; on the local stand-in alone, somebody who can already write into the store's folder can still arrange it, in the two ways judged below.

## Checked

- **The key.** `sharedKey` takes only a primitive string, matches it to its very end, and both stores use that same string. I generated 3 million random keys from dots, slashes, encodings, control characters and look-alikes: 136,926 were accepted, and each began with `p/finder/` and was unchanged by path and by URL normalisation.
- **S3.** The store's own bucket and credentials, one `GetObject`, `bytes=0-4194304`. 404 is null, 416 is an empty file, everything else is `store_failed` with the error's name and status only. `read` and `readRange` still build their key with `objectKey`, so tenants' reads do what they did.
- **Disk.** Links are resolved before the prefix check, the last part is opened with `O_NOFOLLOW`, and type, number of names and size are read from the open handle. Errors carry a code and no path.
- **Nothing else opened.** No write, size, link, list or removal for shared files; `routes/files-local.ts` is unchanged and builds tenant keys only. In this tree nothing outside the store calls `readShared`.
- **The caller to come** (read in the other tree, not run). Of a request's text only the country gets into a key, and only as two capitals (`checkPlace`, and again in `fileKey`). The release comes from the platform's database, squares from the index file, and parts are counted numbers. Region, city and postal code are only compared with what the files hold.
- **Tests.** They assert codes, messages, commands sent and disk calls, and the isolation cases have controls. No existing test changed.

## The points to judge

1. **A hard link that outlives `removeTenant` (low, accepted).** Reproduced: refused while the tenant's file exists, read after `removeTenant`. It needs somebody who can write into `FILES_DIR`, who could as well copy the file. No product code makes hard links (the import writes and renames), and the stand-in never runs in production (`localObjectStore`). The file cannot show whose it was, so a check in `readShared` could not close it.
2. **A folder swapped between check and open (low, accepted).** Not reproduced; it follows from the code. Same precondition, same limit to the stand-in. Node has no portable way to open a path relative to a checked folder, and a second check after opening would only narrow the gap.
3. **403 for a missing file.** `store_failed` is what the brief asks, and it is right: null would hide a wrong key or policy as "no file".

## For later steps

- **TLFCS08 (medium).** `files.ts` turns only a null answer into `catalogue_missing`. With the app's key limited to `GetObject`, a missing file in production answers 403, so the reader fails with `ObjectStoreError` `store_failed`, while the comment on `createCatalogueReader` promises `catalogue_missing`. That step should handle `store_failed` or correct the comment. I found no code outside `finder/catalogue/` in that tree that handles either code.
- **TLFCS18.** The threat model row should name points 1 and 2 as what remains on the local stand-in; as drafted it reads as if a second name were always refused.

## Commands

- The brief's `pnpm test` line: exit 0, 13 files, 247 tests.
- `node tools/verify.mjs --only typecheck`, `lint`, `check`: exit 0 each. Typecheck ended in 0.4 s, so it probably answered from its cache.
- Not run: the full `pnpm verify`, as the orchestrator asked; the wider isolation and security suites and `pnpm kpi:k2 --gate`, which the brief asks for only after a change. No real bucket was used.
