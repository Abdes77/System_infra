STATUS: DONE

TWS18S03c "Pictures in a hosted function". `buildFunctions` (tools/build/functions.mjs) now writes `picture-worker.mjs` (bundled with the function's esbuild options, nothing external) and the five `.wasm` files beside `index.mjs` when the bundle's metafile names `packages/server/src/images/safe.ts`. It names them in `files.pictureWorker` and `files.pictureWasm`. `picture-worker.mjs` already looks beside itself, so it is unchanged.

Done when:
- `node autobuild/steps/tws18-checks.mjs tests tools/build/test picture-worker.test.ts functions.test.ts`: "Tests 20 passed (20)", "tws18-checks tests: ok". The new test builds a temporary app that calls `safePicture`, copies the function folder to an empty place, deletes the app, and runs it with plain node. There `@jsquash/*` does not resolve, and a PNG, a JPEG and a WebP each come out as 32 and 60 px WebP files. An app without pictures has only `.vc-config.json` and `index.mjs`, and the same `files` keys as before.
- `node tools/verify.mjs --only typecheck`: exit 0. `--only lint`: exit 0 (`pnpm lint` ends with warnings and infos only; the one error on the first run, import order in functions.mjs, is fixed). `--only check`: "check ok: ... deploy-build ...".
- Full verify (`tws18-checks.mjs verify TWS18S03c`):
Verify: exit 0 in 1074 s
- docs/DECISIONS.md has the line `- TWS18S03c: ...` at its end.

Existing code: no search (small build glue; uses the installed esbuild and `@jsquash` packages). No new UI.

Note: `vite` printed "close timed out ... 4 Vite servers" after the test run; the run passed and exited.

Deviations: in functions.mjs one existing line changed besides the additions: `basename` and `resolve` joined the `node:path` import, because lint wants one import per module.

Skipped: none.
