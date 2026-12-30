# TWS11S04z · The early readers together: review

One problem found and repaired at the joint of the two JSON-LD readers, one test widened, one finding recorded. No frozen contract file changed, no file copied, no dependency added.

## Found and repaired

1. **Medium: a staff member's node removed the business** (`details-jsonld.ts`, `hours-jsonld.ts`). When `memberOf` or `sponsor` named a node by its `@id`, that node was dropped, whoever said it. On a page with the business and `{ "@type": "Person", "memberOf": { "@id": "<the business>" } }`, or an article the business sponsors, phone, social profiles and hours were all lost. The details' reader had this from TWS11S01; this step brought it to the hours' reader by adding `memberof` and `sponsor` to `NOT_OURS_BY_ID`, without a case for it. A value was lost, no wrong one given.
   Now a business that says it still removes the node; when a person, an article or an event says it, the node is removed only if its `url` is not on this site. Six cases in `together.test.ts`: three that keep the business, three that still give nothing of the other firm (these also cover the step's own by-`@id` rule). One line `- TWS11S04z (review):` in `docs/DECISIONS.md`.
2. **Low: the property tests did not reach the new rule of social profiles.** The generator of `merge.test.ts` made only addresses of an unknown network, so `profileKey` was never used there. Two writings of one Facebook page are added; the properties hold.

## Floating `fc.assert`

- With the installed fast-check 5.0.1 `fc.assert` does return a promise for a plain property (seen in a throw-away test).
- `packages/knowledge`: all five calls are awaited, none is left.
- `packages/experiment-rules/test`: 26 calls in nine files are neither awaited nor returned. Another track's files, so not changed; row TWS11-S04z-4 of `autobuild/FINDINGS.md`. Whether those properties hold was not tried.
- No other package uses `fc.assert`.

## Checked, nothing to change

- Collected lines, compared by a script with the reports and reviews: 19 decisions, each once and word for word, the second line of S04 in the form its review gave; the one finding (TWS11-S01-1) is there.
- `profileKey` in `mergeProfile`: stored values, order of pages and a second merge; an address of an unknown network is compared as before.
- The shared list `OTHERS` in the hours' reader: a business under `provider` of a service and the hours of its `location` are still read; those under `member`, `seller` and `author` are not, as in the details' reader.
- The two differences left as findings (business kinds and hidden elements of the logo reader) are what the brief of TWS11S02 asks for.
- The builder's log `.tmp/TWS11S04z-verify.log` ends `exit 0 in 2396 s`.

Left as it is, for TWS11S10b: a page whose only business is the web agency's node, named by `@id` as the site's `creator` and without a `url` of its own, still gives the agency's phone and hours. Both readers do the same.

## Commands, after the last change to code

- `pnpm test packages/knowledge`: `Test Files 17 passed (17)`, `Tests 837 passed (837)`.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- `node tools/checks/findings.mjs --schema`: exit 0.
- The full `pnpm verify` was not run again, as the common file says for a reviewer who changes code; the builder's full run was before these changes.
