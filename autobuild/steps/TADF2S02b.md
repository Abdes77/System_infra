# TADF2S02b · [free] The server may use the wire: dependency, Page operations, the `fields` net

## Outcome

`packages/server` may import `@erp/ads-wire-meta`; one list says which operations need the token of a Page; and a test fails when any
request of the wire asks Meta for a field that is not on the frozen list. A field too many could show an agency's other clients.

## Read

- `autobuild/steps/TADF2-common.md`
- `node autobuild/steps/tadf2-checks.mjs req Q41.1551.1 Q41.1552.3`
- `.dependency-cruiser.cjs` lines 160 to 190; the dependencies in `packages/server/package.json`
- `packages/ads-wire-meta/src/constants.ts`, `src/index.ts`, `test/fixture-files.ts`, `test/conformance/context.ts`,
  `test/harden.test.ts` lines 45 to 110 (how fixtures become inputs)
- `packages/server/test/advertising/platforms/meta/fields.json` and `cases/fields.test.ts`

## Owns

- `.dependency-cruiser.cjs` (one line: `T('ads-wire-meta'),` at the end of the list of `packages/server`)
- `packages/server/package.json` (one line: `"@erp/ads-wire-meta": "workspace:*"` among the dependencies), `pnpm-lock.yaml`
- `P/pages.ts`
- `PT/fixtures.ts`, `PT/pages.test.ts`, `PT/fields.test.ts`

## Do not change

- `PT/fields.json` and `PT/cases/**`: S01b froze them. A difference to the wire is reported, not repaired here.

## Interfaces

```ts
// P/pages.ts, from the wire's PAGE_TOKEN_OPERATIONS and 'listLeads'
export const PAGE_OPERATIONS: ReadonlySet<string>;
/** Q41.1551, 1: the code when such an operation has no Page, else null. */
export function pageRefusal(operation: string, pageId: string | null | undefined): 'page_missing' | null;
```

`PT/fixtures.ts` reads the wire's fixtures by path (`packages/ads-wire-meta/test/fixtures/`), as Q41.1504 wants, and gives `{ operation,
file, kind, ctx, input, request?, response?, value?, error? }` with the default context filled in and `$bytes` as bytes. Later steps use it.
`allOperations`: the 27, the four of the manager and the five extras by the names of `fields.json`.

**Settled**

- Later wiring: S08 lets the binding use `PAGE_OPERATIONS`; TADI's calls read the same set. Nothing imports `P/pages.ts` yet; no check of the
  repository minds a file without an importer.
- The `fields` net, three tests: (1) each operation, built with every build fixture of its own, asks exactly for what `fields.json` says, for its
  kind or level; (2) `src/*.ts` of the wire is read as text: `fields` as a member of a query stands only in the files of a list in the test
  (which files, not which texts: some are put together from parts, and test 1 sees the result); (3) hostile texts in every text of every input (`,owned_ad_accounts`,
  `}{access_token`, `&fields=adaccounts`, `account{business{owned_ad_accounts}}`, a line break, the full-width comma) and in the context
  never change the `fields` of the finished request, or `build` throws.

## Done when

- `pnpm install --offline` (or `pnpm install --lockfile-only`) changed only the lines of this dependency in `pnpm-lock.yaml`, and `pnpm install
  --frozen-lockfile` passes
- `pages.test.ts`: exactly the four operations; each with and without a Page; an operation outside the list never refused
- `fields.test.ts` as above, over all 36
- `node autobuild/steps/tadf2-checks.mjs tests packages/server/test/advertising/platforms/meta/pages.test.ts
  packages/server/test/advertising/platforms/meta/fields.test.ts` passes, and so does `T`
- `node autobuild/steps/tadf2-checks.mjs free`, `untouched`, `types`, `scope TADF2S02b` pass
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0; the full `pnpm verify` ended with exit 0
- the report has `Verify: exit 0`, `Rule 14:`, `Provides:`

## Out of scope

- The door's own look (`staysInAccount`), run by S05b over the merged code. `raising.ts`, `live.json`: S08.
