# Review of TIMPU2S08D · The reading process reads only the packages it needs

No changes needed.

## What was checked

**What the list lets in.** `readablePaths()` gives 36 paths: `src`, `package.json`, the entries of the eight `dependencies`, and 26 folders of the store. Every entry of those 26 folders was followed to its real path: none leads outside the list. None is a development package or `packages/intake`.

**Trying to get out, from a real child** (Node 22.24.0, the runner's own flags, plus the folder of the probe script; not a test in the tree). Targets: `typescript` and `@erp/intake` by their links and by their real paths, `.env.test`, and `typescript` by these other ways:

- `..` behind an allowed link (`fflate/../typescript`, `fflate/../../../typescript@7.0.2/...`, `@napi-rs/canvas/../../typescript`), where Node and the system read `..` differently;
- `node_modules/.pnpm/node_modules`, a double `/`, `/proc/self/root/...`, `/proc/self/cwd/...`, a relative path;
- `process.chdir` into the link of `fflate`, then relative paths, as text and as a Buffer.

Each target was tried with about 25 calls of Node: `fs` with a text, Buffer, Uint8Array and URL path, promises, streams, `openAsBlob`, `require`, `import` of JSON, `loadEnvFile`, `stat`, `realpath`, `readlink`, `readdir`, `opendir`, `watch`, `findPackageJSON` and others. Nothing opened; only the control, `fflate/package.json`, did. Changing the folder to `node_modules` or `@erp/intake` is refused. `globSync` found nothing for any target, but nothing for the control either, so it proves nothing.

**Every format still reads.** All 60 made-up documents (32 PDF, 10 pictures, 7 Word, 5 mails, 4 HTML, 2 text) were read in the shipped process with the new list, and again with the whole `node_modules` folder added back as before. The 60 results are the same, leaving out times. The suite itself reads one document of each format this way.

**The code.** `isShared` tells a folder of the store from a `node_modules` in or above the package, so an install with real folders gives only single packages. The head comment and the comment of `readablePaths` say what the code does. No flag other than `--allow-fs-read` changed.

**The tests.** They compare exact lists, use a real child, and fail when a named file is missing. The one changed expectation is stricter. No test was loosened.

**Scope.** Only paths under "Owns" and the step's own report changed; `autobuild/state.json` is the orchestrator's. No file was copied, no dependency added, no frozen contract file changed.

## Commands

- `pnpm test packages/intake-docs/`: 29 files, 1561 tests passed
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each exit 0
- The full `pnpm verify` was not run, as the brief says. The builder's log `.tmp/timpu2s08d-verify.log` ends with `exit 0`.

## For later steps (not a finding)

A workspace package put under `dependencies` of `packages/intake-docs` would make its whole folder readable, with the development links in its own `node_modules`. There is none today, and the exact list in `test/host.test.ts` fails when one is added.
