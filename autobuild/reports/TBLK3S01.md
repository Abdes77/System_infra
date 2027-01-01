STATUS: DONE

# TBLK3S01 · The action in the configuration

Old documents: 97 compared, 0 different: all 11 of `fixtures/v1`, all 12 of `fixtures/v2`, the 59 versions and drafts in the 13 files of `fixtures/convert`, and the 15 layers and documents of `resolve-cases.json`. The command is `node --no-warnings --experimental-transform-types old-docs.ts /home/user/System_infra`, a script outside the repository (its text is at the end), run before the first edit and again on the final code, then `cmp before.txt after.txt`. The golden file holds results, not documents: `pnpm test packages/config/test/resolve-golden.test.ts` compares its 507 results over 22 fixtures and passes (23 tests), file untouched.

Rule 14: platform code (our own format), nothing to search for; the pattern is `runWorkflow`. No dependency from outside.

## Done when

1. **`pnpm test packages/config` passes with the new cases.** `pnpm test packages/config packages/api-contract/test/link-config.test.ts`: 87 files, 2061 tests passed.
   - Good and bad forms, `packages/config/test/operation-action.test.ts`: 11 good ones, each the same bytes after parsing; 35 bad ones, each exactly one `invalid_shape` at the page. Among the bad: another member, names of another form, operands of another form, `ask` twice, empty and with 41, 41 args, `then` with each of `createRecord`, `updateRecord`, `runWorkflow`, `runOperation`, and `then` naming a variable the page lacks. The same forms are asked of a patch entry (`isObjectPatch`).
   - `referencedIds` and `missing_ref` for a page inside `then`: same file, for each of the three page actions, and an id of another kind.
   - An unknown operation publishes and resolves: same file, through `applyDraftOps`, `publish`, `getPublished` and `resolveConfig` on the test database.
   - A shared link leaves the action out: `packages/config/test/server/portal-link.test.ts` (also with a `then` that would be allowed by itself) and `packages/api-contract/test/link-config.test.ts` (which also shows that the answer schema drops no member of the action).
2. **Old documents:** see the line above.
3. **Frozen contract.** `node tools/checks/frozen.mjs`: `frozen ok: 54 frozen files match the manifest`. `docs/DECISIONS.md` has the three CONTRACT lines, the two lines on the plan, 18 lines of defaults with their steps and two lines of this step. `git diff --stat docs/contracts`: `configuration.md` only.
4. **A corrected test.** "is the last of ACTION_KINDS" in `packages/config/test/workflow-action.test.ts` is corrected, not removed: `runWorkflow` is no longer last, because this step adds the eighth action. It now asks that `runWorkflow` is still the seventh and that exactly `runOperation` follows it. The test that an action is last and that there are eight stands in the new file.
5. **The three commands.**
   - `tblk3.sh static`: `pnpm typecheck: exit 0`, `pnpm lint: exit 0`, `pnpm check: exit 0`, `RUN-END exit 0 in 194 s`. The first run ended with `pnpm lint: exit 137`: the machine ran out of memory while a typecheck without cache ran beside it. Lint alone then found no error, and the second run of the same command, on the same code, is the one quoted.
   - `tblk3.sh tests` with the paths of the brief: `Test Files 887 passed (887)`, `Tests 20656 passed (20656)`, `RUN-END exit 0 in 1044 s`.
   - `tblk3.sh shell`: `shell 342.28 kB, at most 344.25 (main 342.25 + 2, never over 350)`.

Not run here, as the brief says: `pnpm verify`, and the tests of `packages/server` outside `procedures` and `permissions` and of `packages/server-admin`. They are in the whole run this step carries.

## Frozen files changed

- `docs/contracts/configuration.md`: clause 2.7 (first sentence, one row) and clause 4.3 (one row), worded as design section 6.
- `packages/config/test/contract/format.test.ts`: 13 cases added; the case on `referencedIds` got one more expectation and a longer name. No expectation of before changed.
- `packages/config/test/contract/resolve.test.ts`: one case added.

## Deviations:

- `pnpm install --offline` cannot resolve in this environment (`ERR_PNPM_NO_OFFLINE_META` for `@puckeditor/cli`, which has nothing to do with this step). The three lines of `pnpm-lock.yaml` were written by hand and proven with `pnpm install --offline --frozen-lockfile`, which refuses a lockfile that does not fit.
- `args` is checked on the stored value itself, so that every own member, also one named `__proto__`, has to match `NAME_PATTERN`.
- The case in `resolve.test.ts` stands in the file and not in `resolve-cases.json`, which would have been a fourth frozen file.
- `packages/api-contract/test/link-config.test.ts` is changed; the brief names it under "Done when", not under "Owns".
- Two additions the brief does not name: the constant `OPERATION_ARGS_MAX` and the type `ThenAction`, both exported by `@erp/config`.
- The linter's rule `noThenProperty` refuses a member named `then`. It is answered as for the `then` of a workflow condition, with a `biome-ignore` line and its reason: two in product code, four in tests.

For TBLK3S02b: `runAction` takes its list of kinds from `ACTION_KINDS`, so until that step a bound `runOperation` does nothing and, unlike an unknown action, writes no warning to the console. The comments there still say seven actions. The file is that step's, so it is left alone.

## Skipped: none

## The script of the comparison

```ts
import { createHash } from 'node:crypto';
import { readdirSync, readFileSync } from 'node:fs';
const root = process.argv[2] as string;
const c = await import(`${root}/packages/config/src/index.ts`);
const sha = (x: unknown) => createHash('sha256').update(JSON.stringify(x)).digest('hex').slice(0, 24);
const read = (f: string) => JSON.parse(readFileSync(`${root}/packages/config/${f}`, 'utf8'));
const files = (d: string) => readdirSync(`${root}/packages/config/fixtures/${d}`).filter((x) => x.endsWith('.json')).sort();
const line = (name: string, doc: any) => {
  let out;
  try {
    const before = JSON.stringify(doc);
    const parsed = c.parseConfigDoc(doc);
    out = `${sha(parsed)} ${sha(parsed.objects.map((o: any) => c.referencedIds(o)))} ${JSON.stringify(doc) === before ? 'input-kept' : 'INPUT-CHANGED'}`;
  } catch (e: any) { out = `refused ${sha(e.issues ?? String(e))}`; }
  console.log(name, out);
};
for (const v of ['v1', 'v2']) for (const f of files(v)) line(`${v}/${f}`, read(`fixtures/${v}/${f}`).doc);
for (const f of files('convert')) {
  const x = read(`fixtures/convert/${f}`);
  x.versions.forEach((v: any, i: number) => line(`convert/${f}#${i}`, v.doc ?? v));
  if (x.draft) line(`convert/${f}#draft`, x.draft.doc ?? x.draft);
}
const r = read('test/contract/resolve-cases.json');
for (const [k, l] of Object.entries<any>(r.layers)) line(`resolve-cases/layer/${k}`, l.doc);
for (const [k, d] of Object.entries<any>(r.docs)) line(`resolve-cases/doc/${k}`, d);
```

Three of the 97 are refused, before and after alike and with the same issues: the documents `resolve-cases.json` keeps for that (`badkey`, `future`, `unversioned`).
