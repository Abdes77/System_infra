# TWS18S03c · Pictures in a hosted function

## Outcome

A hosted app that uses `safePicture` carries the picture thread and its WebAssembly files, and an app that does not stays as it is. Hosted functions are one bundled file without node_modules, so the thread would be missing there. Today no app uses pictures; TWS1 is the first.

## Read

- tools/build/functions.mjs (whole); tools/build/test/functions.test.ts lines 1 to 130 (a temporary app); packages/server/src/images/safe.ts and picture-worker.mjs; autobuild/steps/TWS18-verify.md

## Owns

- tools/build/functions.mjs (additions only), tools/build/test/picture-worker.test.ts, docs/DECISIONS.md (end); packages/server/src/images/picture-worker.mjs only when it does not find a file beside itself

## Interfaces

When the metafile of a bundle names `packages/server/src/images/safe.ts`, `buildFunctions` also writes, beside `index.mjs`, `picture-worker.mjs` (bundled with the same options, nothing left external) and the five `.wasm` files it uses, under the names the thread looks for. It names them in the returned `files`. Otherwise nothing is added.

## Done when

- `node autobuild/steps/tws18-checks.mjs tests tools/build/test picture-worker.test.ts functions.test.ts` passes: a temporary app that calls `safePicture` is built, its function folder copied to an empty place without node_modules and started with plain node: a picture comes out; an app without pictures has the same files as before.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` pass (the check `deploy-build` builds the real apps); the full verify as autobuild/steps/TWS18-verify.md says, its line in the report.
- docs/DECISIONS.md has the line `- TWS18S03c: ...`: the files are added only to a function that uses pictures, and tools/build/functions.mjs, which TWS1 also edits, got additions only.

## Out of scope

Other assets, `VC_CONFIG`, vercel.json, the worker's hosting.
