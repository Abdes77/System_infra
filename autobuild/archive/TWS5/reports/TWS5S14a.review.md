No changes needed.

## Checked

- **Order.** `originRank` (0 own, 1 `website`, 2 `public`) and `ORIGIN_ORDER` in `read.ts` give the same order for every origin the database allows (`manual`, `website`, `import`, `file`, `public`, `answer`; migration 4540). The three places of `FACTS_SQL` use the constant; the rest of the statement (audiences, tenant, limits, columns, parameters) is unchanged. The constant is fixed text, no input reaches it.
- **Tests.** I put `origin = 'website'` back at one place of `FACTS_SQL` at a time (core, intent, category; file restored afterwards). Each time "leaves out the public fact at the cut of a limit" failed, at the expectation for that place. No existing case was changed.
- **Scope.** No frozen file, `old-names.test.ts` or `old-names.recorded.json` in the diff. `docs/HOWTO.md` "Read the knowledge base" does not speak of order, so no sentence was due.

## Run by me, on the unchanged code

- The step's `pnpm test` command: 34 files, 742 tests passed.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: each exit 0.
- `KWS_STEP=TWS5S14a node tools/kpi/knowledge.mjs --only KWS14,KWS15 --gate`: exit 0. It added rows to `docs/KPI_LOG.md`.
- Not run: the full `pnpm verify` (the common file asks it of the builder; its report has `Verify: exit 0 in 2713 s`) and TWS5-SPEED.

## Open, not repaired here

1. **Medium, latent: `packages/server/src/knowledge/extract.ts` lines 334 to 338 still let a `public` fact outrank the website.** The set `better` takes every public-audience fact whose origin is not `website`. Once TWS11 writes facts of origin `public`, one with the same category and title as a new website fact keeps that website fact from being stored or updated (line 386), and so does one with the same text (line 387). The company's own statement would then be missing, not merely later in the order. Nothing writes that origin today. This is a write rule in a file the brief does not name, so I left it; it has to be settled, with a test, before TWS11 writes its first `public` fact. Found by reading, not by a test.
2. **Low: the `match` part of `FACTS_SQL` cuts at 100 rows by word score, then id, without the origin.** With more than 100 matches of equal score, a `public` fact can take the place of a website fact before `rankFacts` sees it. The brief limits the change to three places and forbids others, so this stays.
3. **Low: TWS5-SPEED missed its target in the step's one reading (20.5 ms, target 20).** The builder says so at the top of the report and gives the slower machine as an inference. The report's "same share" is loose: the empty ask rose 27 %, the largest ask 19 %. `autobuild/FINDINGS.md` in the working tree now has two rows with the id `TWS5-TWS5S14a-1`; the second, uncommitted one is not mine and holds a later comparison of old and new order. I did not repeat it.
