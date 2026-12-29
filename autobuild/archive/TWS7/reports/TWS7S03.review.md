No changes needed.

## What was checked

- Read: the brief, the whole diff, and the code it stands on (`doc.ts`, `limits.ts`, `fields.ts`, `part.ts`, `colors.ts`, the Markdown parser).
- Order of work: copy, size, version, schema, parts, rules. Everything after the copy reads only the copy, and the copy is what is returned.
- Every row of the table of codes against `rules.ts` and `shape.ts`, and that each has a case that changes one thing. The three `legal…`/`privacy…` codes are set apart in the comment, as asked.
- Probe with the test parts (a temporary test, removed again):
  - An extra member (`__proto__`, `constructor`, `toString`, an empty name, `a.b`, `0`, `zz`) was put into every object of the accepted document. Each was refused with exactly one problem.
  - 18 odd values were put at every place of the document. None ended in the outer `catch` (`not_json`), and none was refused without a problem. Every accepted copy, checked again, gave the same result.
- Addresses beyond the table of the tests: empty credentials, escaped `/` and `:` in a host, soft hyphens, direction overrides, IP hosts, an empty port. None gave back an unsafe `href`.
- Time: 20 addresses with hosts of 1,900 different non-ASCII letters were answered in about 70 ms. By reading, `[` is bounded at 200 for a Markdown field and the other patterns are linear.
- Tests: they assert exact paths and codes. No existing test, check or limit was changed. No stubs, no copied files, no frozen contract file changed.

## Seen and left as it is

- Low: the 2,000 characters bound the address as written in the document. The `href` that `URL` writes can be longer (`å` becomes `%C3%A5`), and `readAddress` would refuse that long `href` if it were given it again. The renderer must therefore call `readAddress` on the value of the document, as the brief intends, and not on an `href`.
- Low: `api` fits the pattern of a language code. A site with that language would have its translated pages under `/api/…`, where the server answers `/api/health`. The brief reserves `api` for page paths only.

## Commands run

- `pnpm test packages/site`: 11 files, 576 tests passed (includes `test/check` and `test/address.test.ts`).
- `pnpm --filter @erp/site typecheck`: clean. `pnpm exec biome check packages/site`: no errors, one info.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each exit 0.
- Not run: the full `pnpm verify`. The brief leaves it out for a reviewer who changed nothing outside `packages/site`; the builder's report gives exit 0 in 1273 s.
