No changes needed.

Checked (step diff 297d5302..9884f402):

- Types: `src/types.ts` compared by script with design 14.7, white space and separators ignored: identical.
  `src/index.ts` exports the ten types by name, with no stub function.
- Import rule: only relative paths inside `src`, `get-east-asian-width`, and JSON with the attribute. The
  refusal samples cover `@erp/`, `node:`, `zod`, a subpath, a path leaving `src`, dynamic import and require.
- Rule schema: each refusal named in Q41.302 and the brief has a sample that fails without it. The value
  lists hold every member of the frozen types. I also ran about 25 extra values through it in a temporary
  test, since removed.
- Shared files: one added entry each, nothing moved; lockfile holds only the new package and dependency.
  `get-east-asian-width` 1.7.0 is MIT. No file was copied, so `THIRD_PARTY.md` needs no row.
- docs/DECISIONS.md: heading at the end and four `- TADWS01:` lines. No frozen contract file changed.

Commands run:

- `pnpm install --frozen-lockfile`: done, no change to the lockfile.
- `pnpm test packages/ads-text`: passed (the step's 44 tests; the run also held my one temporary test).
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- Full `pnpm verify`: not run by me, as the gate note says when nothing changes. The tree hash is still
  `145c2a35673894d0c0bf7519095a595ddb462b2d`; its proof file shows 0 failed tests and `imports.test.ts` passed.

Noted, not changed (both minor, neither breaks a "Done when" item):

- The pattern check refuses a word that ends in `$` after a letter or digit (`US$`, `100$`), because it reads
  the `$` as an end anchor. No rule file exists yet. If TADWS05 needs such a word, narrow `PATTERN` in
  `packages/ads-text/test/rule-schema.ts` and add a sample.
- The `page` check accepts `https:e.com` and an address with spaces around it, since the URL parser
  tolerates both. TADWS02 opens every page, which would show a mistyped one.
