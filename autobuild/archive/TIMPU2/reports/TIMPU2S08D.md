STATUS: DONE

# TIMPU2S08D · The reading process reads only the packages it needs

`OWN` in `packages/intake-docs/src/process/host.ts` no longer holds `node_modules`. The reading process may read there only the entry of each of the eight `dependencies`. Its other flags are unchanged.

Readable before:

- `packages/intake-docs/src`
- `packages/intake-docs/package.json`
- `packages/intake-docs/node_modules` (the whole folder, with every link in it)

Readable after:

- `packages/intake-docs/src`
- `packages/intake-docs/package.json`
- `packages/intake-docs/node_modules/@napi-rs/canvas`
- `packages/intake-docs/node_modules/fflate`
- `packages/intake-docs/node_modules/file-type`
- `packages/intake-docs/node_modules/htmlparser2`
- `packages/intake-docs/node_modules/image-dimensions`
- `packages/intake-docs/node_modules/officeparser`
- `packages/intake-docs/node_modules/pdfjs-dist`
- `packages/intake-docs/node_modules/postal-mime`

Beside these, both lists hold the same 26 folders of the store (`node_modules/.pnpm/<x>/node_modules`), compared with a script.

## Done when

**The tests pass.** `pnpm test packages/intake-docs/`: `Test Files 29 passed (29)`, `Tests 1561 passed (1561)`. New in `test/host.test.ts`, "what the runner lets the process read":

- "is each package it needs by its link, and no development package that lies beside them": in a real child. `ERR_ACCESS_DENIED` for a file of every development package (`@erp/intake`, `@types/node`, `typescript`, `vitest`), of `@erp/money` behind `@erp/intake`, the same written with `..`, two real paths, and for listing `node_modules`, its scopes `@erp`, `@types`, `@napi-rs`, and the package's folder. `done` for `package.json` of each of the eight dependencies. A path missing on the disk fails the test.
- "names no folder of links to other packages, no development package and nothing of packages/intake": the flags of the process that read a document.
- "is the same packages and no neighbour of a like name, installed as links / folders / folders above": made-up installs, read by a real child.

These children run the test entry, so they also get read access to `packages/intake-docs/test`, as all "inside the process" tests did before. For the made-up installs the made-up paths are added to the runner's own flags.

**How Node treats a path** (Node 22.24.0, held by the last three cases): a folder, or a link to one, allows that entry and all below it; a file allows that file alone. Refused are `fflate-x`, `fflat` and `f` beside `fflate`, `@s/b-x` and `@s/a` beside `@s/b`, `src-x` beside `src`, `package.json5` beside `package.json`.

**Tried by hand, not a test**: a child with the new list, without the package's entry (so nothing was closed in JavaScript). Refused: relative paths, `..` through a link, doubled slashes, `/proc/self/cwd`, a URL, a Buffer, `fs.promises`, `opendir`, `chdir`, `realpath`, `readlink`, `stat`, `cp`, making a link, and `require` of `@erp/intake`, `vitest` and `typescript`. All eight dependencies were imported. Every format is read in the package's suite, whose other expectations are unchanged.

**The other checks**: `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each `verify: ok`.

**Full verify**, `.tmp/timpu2s08d-verify.log`: `Test Files 2707 passed | 34 skipped (2741)`, `Tests 116318 passed | 63 skipped (116381)`, `verify: ok in 2520.4 s`, `exit 0`. This step adds no skip.

Verify: exit 0

Failed before: with the old `host.ts` put back, `pnpm test packages/intake-docs/test/host.test.ts` gave `Tests 6 failed | 19 passed (25)`: the five new cases and the stricter one. First lines:

```
× gives a process the same command line, folder and empty environment for any document
× is each package it needs by its link, and no development package that lies beside them
× names no folder of links to other packages, no development package and nothing of packages/intake
× is the same packages and no neighbour of a like name, installed as links
× is the same packages and no neighbour of a like name, installed as folders
× is the same packages and no neighbour of a like name, installed as folders above

-   ".../packages/intake-docs/node_modules/@erp/intake/src/table.ts": "ERR_ACCESS_DENIED",
+   ".../packages/intake-docs/node_modules/@erp/intake/src/table.ts": "done",
-   ".../packages/intake-docs/node_modules/vitest/package.json": "ERR_ACCESS_DENIED",
+   ".../packages/intake-docs/node_modules/vitest/package.json": "done",
```

In that run the last four failed only with `readablePaths is not a function`, because the old file does not export it. So I ran them once more with the old code changed only to export the function and take a folder. The same six failed, now on what the list holds, for example `expected [ …(3) ] to deeply equal [ …(6) ]` for "folders".

Tests corrected: one, made stricter: "gives a process the same command line, folder and empty environment for any document" expected `['src', 'package.json', 'node_modules']` and now expects the ten exact paths above. No other expectation of an existing test changed.

Frozen: none

Deviations:

- An install without links: the brief asks that the package's own `node_modules` does not come back as a whole. The same now holds for a `node_modules` in a folder above the package, for instance the workspace's, which holds everybody's packages too. This repository has no such install, so its list is not affected.
- `readablePaths` is exported from `host.ts` and takes the package's folder, for the tests of made-up installs. `@erp/intake-docs/process` still exports `processRunner` alone.
- Rule 14: nothing was searched; this is our own process runner, no generic piece.

Known limit, not new: where a package that is needed has a peer that only a development package provides, that peer is followed as part of what the package needs. Today no name of `devDependencies` is in the list, and a test holds that.

Skipped: none
