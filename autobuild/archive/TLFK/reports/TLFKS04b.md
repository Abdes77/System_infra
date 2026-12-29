STATUS: DONE

# TLFKS04b · Same business: 200 pairs written from the spec

200 pairs in `packages/finder/test/same-pairs.jsonl` (95 not the same, 25 for each of SE FI NO FR IE GB US CA), written by hand
before `src/same.ts` was opened (it was not opened at all). `keysOf` and `allKeysOf` agree with all of them, both ways round, on
the first run: no list, rule or vector was changed, so `key-rules-1.json` and the hash in `key-vectors-1.json` are as TLFKS04a left them.

Files: `packages/finder/test/same-pairs.jsonl`, `same-pairs-run.ts`, `same-pairs.test.ts`, `same-pairs.node.test.ts`; two lines in `docs/DECISIONS.md`.

## Done when

- `node packages/finder/test/gate.mjs purity surface internal internal.node same-pairs same-pairs.node same same.node`: exit 0, `gate ok: purity surface internal internal.node same-pairs same-pairs.node same same.node`.
  The counts (200, at least 90 not the same, at least 15 per country) are tested in `same-pairs-run.ts`.
- `node tools/verify.mjs --only typecheck`: exit 0, `verify: pnpm typecheck ok`.
- `node tools/verify.mjs --only lint`: exit 0, `verify: pnpm lint ok` (the warnings are elsewhere; `biome check` on the new files reports nothing).
- `node tools/verify.mjs --only check`: exit 0, `check ok: ...`, `selftest ok: 203 fixtures of 37 checks`.

`pnpm verify` and `pnpm test:e2e` were not run (rule of this track).

Existing code: nothing searched; the step is test data and a test for platform code.

Decisions:
- TLFKS04b: the country of a pair in `test/same-pairs.jsonl` is the two letters its name begins with (many pairs have no `country` member on purpose); the test counts by them. All 200 pairs agree with version 1 as it stands: no list, rule or vector was changed.
- TLFKS04b: limits of the keys that the pairs record as not the same, on purpose: a US ZIP+4 and the five digits of it give two name keys; accents, `&` and "and", and an apostrophe left out are not folded.

Deviations: none. Telephone numbers of NO, FI and IE are made up (no fiction range that I am sure of); SE, FR, GB, US and CA use ranges kept for fiction.

Skipped: none.
