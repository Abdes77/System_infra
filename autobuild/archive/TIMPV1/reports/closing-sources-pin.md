STATUS: DONE

Change:
- `packages/server/test/intake/sources/pipedrive.test.ts`, `registered`, first case: `toEqual([pipedrive])` is now `toContain(pipedrive)`; the title says "with its key" instead of "as the only source". Nothing else in the file changed.
- New `packages/server/test/intake/sources/registry.test.ts`: the exact keys of `intakeSources()` in registration order (`KEYS`, today `pipedrive`), one per line, as `test/connectors/registry.test.ts` does.
- `docs/HOWTO.md`, "Add a source to read from", step 5 names the new list.
- `docs/DECISIONS.md`: one line at the end.

Proof:
- A second source registered for a moment (`zz-temp.ts`, key `second_temp`, imported in `intake/sources/index.ts`): `pnpm test registry.test.ts pipedrive.test.ts` gave 1 failed, 124 passed; the failure is `registry.test.ts`, `[ 'pipedrive', 'second_temp' ]` against `[ 'pipedrive' ]`; `pipedrive.test.ts` passed. Both temporary changes are undone (`git status` shows only the files above).
- A first try used the key `other`, which the V11 case of `pipedrive.test.ts` also uses, so that case failed with "repeated key". This came from the chosen temporary key; a real source named `other` is not expected.
- `pnpm test packages/server/test/intake/sources`: 11 files, 714 tests passed.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each ok.

Deviations: none. The full verify was not run, as asked. Nothing committed.
