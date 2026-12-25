# TADGS02 review

Five gaps found, all in `packages/ads-wire-google/test/imports.test.ts` and all closed there with a refusal case each.
No source file of the package broke a rule; the gaps would have let a later step do so unseen.

## Problems found and fixed

1. **Medium.** `export { 'randomBytes' as r } from '@noble/hashes/utils.js'` passed (only the import form was
   refused). Export specifiers are now checked.
2. **Medium.** `const { 'fetch': send } = host` and `const { ['fetch']: send } = host` passed. Every forbidden member
   is now refused as a destructured key, not only `constructor`. `Reflect` is refused, as `Reflect.get(host, 'fetch')`
   passed too.
3. **Medium.** `asyncLoop` (reads `Date.now`) and `nextTick` (may use `setTimeout`) of `@noble/hashes/utils.js` could be
   imported. Both are refused.
4. **Medium.** Other browser and host ways to a connection or timer passed: `SharedWorker`, `importScripts`,
   `document`, `new Image()`, `new Audio()`, `requestAnimationFrame`, `requestIdleCallback`, `Deno`, `Bun`. The base
   tsconfig includes the DOM types, so the type check would not have stopped the DOM ones. All are refused.
5. **Low.** `./%2e%2e/test/x.ts` counted as a path inside `src`, though a loader decodes it to one outside. A path
   with `%`, `?`, `#` or a backslash is now refused.

## Known limits, not changed

- The test refuses names; it does not resolve scopes. A global that is not on the list still passes (seen:
  `queueMicrotask`, `location.href = url`, `new WebSocketStream(url)`, `scheduler.postTask`, `new Event('x').timeStamp`).
  `location` and `scheduler` were left out on purpose, as ordinary code may use those words.
- A date formatter's method taken as a value and called later (`const g = formatter.format; g()`) passes.
- `document` is now refused as any identifier, so a later step needs another name for such a variable.

## Checked without a finding

- `package.json`, `tsconfig.json`, `src/index.ts`, the line in `tools/checks/layout.mjs` and the two entries in
  `.dependency-cruiser.cjs` match the brief. `pnpm-lock.yaml` gains only this package's entry.
- `src/wire.ts` is byte for byte the spec's file; `wire-copy.test.ts` hashes the real bytes.
- About 45 texts of my own were tried, among them an alias of `fetch`, `new Date( )`, `import()` with a template text,
  `Date?.now()`, `class extends Date` and a decorator; those that wrongly passed are listed above.
- The changes under `packages/server/test`, `docs/HUMAN_TODO.md`, `autobuild/CHAIN_E.md` and `autobuild/specs` in the
  named range came in with the merge `a0bb3ced`, not with this step; I did not review them as part of it.
- No file was copied from elsewhere except the repository's own contract, so no `THIRD_PARTY.md` row is due.
- No frozen contract file changed.

## Runs after the change

- `pnpm test packages/ads-wire-google`: 2 files, 107 tests passed.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: ok.
- `node tools/checks/layout.mjs`, `pnpm check:imports`: ok. `pnpm install --frozen-lockfile`: already up to date.
  `cmp` of the contract: silent.
- The full `pnpm verify` was not run, as the brief tells the reviewer; the next builder's run covers this change.
