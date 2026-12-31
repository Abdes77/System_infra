# Review of TBLK1S05 "The package in which modules name their data and operations"

Four problems found, none severe, all repaired with tests where behaviour changed. `autobuild/steps/tblk1.sh` and the frozen contract files are not in the step's diff and were not changed.

## Found and changed

- Medium: a misspelt member of a column, an option, a param or an arg loaded without a word, and the type check did not see it either (tried: `sorted`, `tones`, `help`). These parts are inferred as written, so TypeScript makes no excess-member check there. The wrong member was also copied into the declared spec. A misspelt `helpKey` escaped the check of catalog keys. Now refused, with the part and the member in the message (`checkMembers` in `packages/module-registry/src/check.ts`).
- Medium: `batchArg` could name an arg that takes one value, and `row.idArg` one that takes many, against design 4.1 ("the arg that takes many ids at once", "the arg that takes the id of a row"). Now refused. "Many" is a list, or a description with `multiple: true`; an optional one counts too.
- Low: `columns`, `args` or `refresh` left out gave a bare `TypeError` that names no part, and a `toInput` that is no function loaded. Now a `ModulePartError` that names the part.
- Low: `packages/module-registry/test/entry.test.ts` takes over the walk of a file ported from the owner's repository and had no row in `THIRD_PARTY.md`. Row added.

The first two go beyond the list of refusals in the brief; `docs/DECISIONS.md` has a line for them.

## Read, and right as built

- Every member of both specs against design 4.1 and what 4.2 to 4.6 read from it. Beyond the design and the three additions there is only `ownInput`, set by code; TBLK1S06 needs it for its `toInput: true`.
- Every refusal in the brief has a case with its message.
- Import rules: who may import the package is as the brief says; `packages/blocks`, `apps/portal` and `apps/worker` may not. `@erp/api-contract`, `react` and a type of `node:fs`, added by hand to `src/index.ts`, each turned `pnpm check:imports` red; the file was put back.

## For later steps

- TBLK1S06: a `refresh` or `confirm.preview` that names a view which does not exist, or a preview of a view of kind `rows`, still loads. Only the pattern is checked here, as the brief says. The catalogue sees all parts together and could check it; its brief does not list this fault.
- TBLK5: `f.pick` fits `batchArg` only when its description says `multiple: true`; otherwise extend `takesMany`.
- `sort`, `filter` and `defaultSort` are accepted on a view of kind `one`, whose input has neither. Left as it is, because a list and a detail may share their columns.
- A redirect host whose last part is not plain letters (`xn--p1ai`) is refused, as in the settings' domain rule.

## Commands, after the changes

- `pnpm test packages/module-registry`: 4 files, 132 tests passed (118 before).
- `pnpm check:imports`: "imports ok: 7606 files, 40869 imports". `pnpm check:licences`: "licences ok: 922 packages". `node tools/checks/layout.mjs`: "layout ok: 4 apps, 54 packages". `pnpm install --frozen-lockfile --offline`: "Already up to date", exit 0.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`, in turn: exit 0 each.
- `pnpm test packages/api-contract-admin tools/checks tools/test/vitest-projects.test.ts`: 25 files, 895 tests passed.
- Not run: the full `pnpm verify`, as the brief says. There is no `.tmp/tblk1/verify-TBLK1S05.log`.
