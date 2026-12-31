STATUS: DONE

`checkFinderPlan` and `finderPlanHash` are in `packages/finder/src/plan.ts`, the word lists in
`src/data/plan-words.json`, the tests in `test/plan-run.ts` with its two callers.

## Done when

1. `node packages/finder/test/gate.mjs purity surface internal internal.node plan plan.node`
   -> `gate ok: purity surface internal internal.node plan plan.node`, exit 0.
   `plan-run.ts` covers: each of the ten problem codes; each count and length on both edges;
   64 KiB as UTF-8 bytes (65536 and 65537); one phrase in sv, fi, nb, fr, en for each of the
   5 personal topics and 5 refused trades; 12 harmless texts over `ask` and `what`; 5,000 seeded
   broken variants without an exception; the hash against member order and every leaf.
2. `node tools/verify.mjs --only typecheck` -> `verify: ok`, exit 0.
   `node tools/verify.mjs --only lint` -> `verify: ok`, exit 0 (no finding in packages/finder).
   `node tools/verify.mjs --only check` -> `check ok: ...`, `verify: ok`, exit 0.

`pnpm verify` and `pnpm test:e2e` were not run, as the brief says (TLFKS14).

## Deviations

- Size: 875 lines (plan.ts 246, plan-words.json 76, tests 553), above "about 770". The formatter
  writes the test tables one item a line; no case was dropped to get under it.

## Skipped

None.

## Existing code (rule 14)

Nothing searched: the check is platform code, the brief and Q39.101 allow no schema package, and
the step reuses `src/internal` and `tldts` (through `sameOwnDomain`).

## Decisions

- TLFKS03: `checkFinderPlan` reads its input once, as a JSON copy, and checks the copy: what JSON leaves out (a member that is `undefined` or a function) counts as missing, and anything that cannot be copied is `shape` at path `''`.
- TLFKS03: lengths of texts in a plan are counted in code points; `language` must also have the form of a BCP 47 tag; `offer.url` must be written as `https://…` without spaces, control characters or backslashes, else `url_domain` (a URL reader would mend `https:own.se`, and the letter would carry the unmended text).
- TLFKS03: the word lists (`src/data/plan-words.json`) are searched in all five languages at once, words cut at apostrophes; words with a common harmless meaning stand only inside a phrase (`gift`, `barn`, `health`, `race`, `gun`, `debt`), so the list misses some wordings; the AI task's own rule is the second guard (design 9.1).

(These three lines are already at the end of `docs/DECISIONS.md` in this worktree.)
