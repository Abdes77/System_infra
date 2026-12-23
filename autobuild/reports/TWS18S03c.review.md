No changes needed.

Nothing outside `autobuild/` was changed, so no new full verify was run (autobuild/steps/TWS18-verify.md); `tws18-checks.mjs verified TWS18S03c` confirms that the recorded green run (exit 0 in 1074 s) belongs to the tree as it is.

Checked:
- Brief: `buildFunctions` adds `picture-worker.mjs` and the five `.wasm` files only when the metafile names `packages/server/src/images/safe.ts`, under the names the thread looks for, and names them in `files`. The thread imports modules of Node alone.
- Same answers as from source: a throwaway probe built a function that uses `safePicture`, copied its folder outside the repository, and gave 512 files to it and to the source: 12 ordinary ones (PNG, WebP, both with transparency, JPEG in all eight orientations) and the 500 of `hostile-files.ts` (seed 7). All 512 answers were the same, by SHA-256 or by error code (199 made, 313 refused). So bundling changes neither the pictures nor the refusals.
- Security: the banner gives the bundled thread a `require`, but as a constant of the module and not a global, so a codec that asks for globals by name does not reach it; `lockDown` still runs before any foreign byte is decoded. No codec branches on `require` or `__dirname`.
- Real apps: admin, client and portal were built to a scratch folder; each function has only `.vc-config.json` and `index.mjs`, as before.
- Tests: the new test uses all five `.wasm` files, and shows that `@jsquash` does not resolve where the function runs, so a missing file fails it. Nothing was weakened.
- Commands: `tws18-checks.mjs tests tools/build/test picture-worker.test.ts functions.test.ts` 20 passed; `tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0; `tws18-checks.mjs scope` ok.

Notes, no action:
- The DECISIONS line says "additions only"; one existing import line of functions.mjs also gained `basename` and `resolve`. The builder's report says so.
- Vitest prints "close timed out ... 4 Vite servers" after the test run and still exits 0; the cause was not looked for.

No frozen contract file was changed; no file was copied from elsewhere.
