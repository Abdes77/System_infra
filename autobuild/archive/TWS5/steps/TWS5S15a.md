# TWS5S15a · One test of the profile no longer fails by a random id

## Outcome

`packages/server/test/knowledge/profile.test.ts`, about line 153, proves that no profile value stands in the audit rows and events, by looking for `/acme|555|example\.test/i` in a JSON text that also holds random ids. An id that happens to
contain `555` makes it fail with nothing wrong.

1. The case looks for the whole planted values instead (each phone number, e-mail address, name and web address the case itself saved, taken from what it planted and not typed twice where that is simple), in whatever upper or lower case, so that it is as strict as
   today against a real leak and no id can match. A value that reaches the text with its spaces or signs written another way must still be found: compare the digits of a number too, but only a run long enough that no uuid or time holds it, and not across ids.
2. Prove both sides once, by hand, and say so in the report: with a planted value put into the text the assertion fails; with the text of the real rows and an id that holds `555` it passes.
3. Look for the same fault in the other tests this track added or changed (`git diff --name-only origin/main...HEAD -- 'packages/**/test/**' 'tools/**/test/**'`): a short run of digits or letters a uuid or a time can hold, looked for in a text that holds ids. Repair those of this
   track's own cases the same way; one in another track's case is a row in `autobuild/FINDINGS.md`.
4. One line in `docs/DECISIONS.md` only if a decision was taken; none is needed for this repair.

## Read

- `packages/server/test/knowledge/profile.test.ts` lines 1 to 156
- `autobuild/steps/TWS5-common.md`, but this step needs no full `pnpm verify`: TWS5S15b runs it right after, on the same code

## Owns

- the tests named above; rows in `autobuild/FINDINGS.md`

## Do not change

- Product code; the protected tests; what any case proves.

## Done when

- `pnpm test packages/server/test/knowledge` passes (never two vitest runs side by side)
- `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check` exit 0 (these three may run at the same time)
- `! grep -nF '|555|' packages/server/test/knowledge/profile.test.ts`

## For the reviewer

Is the case as strict as before against a value that leaks, whole or in part? Can an id, a hash or a time still match?

## Out of scope

- The acceptance (TWS5S15b).
