# TADNS07 · Determinism

## Outcome

The same figures give the same bytes: called twice, in another order, with frozen input, on another
machine, in another language and time zone, and without the engine's optimising compilers. A golden
file holds that promise for the future: whoever changes a formula changes the file in the same commit.
The generated inputs are also compared with the independent reference, and the package's surface is
fixed.

## Read

- autobuild/SPEC.md: Q41.201, Q41.202, Q41.210, Q41.211, "KPIs of this track"
- autobuild/steps/TADN-contract.md: sections 1, 4, 5 and 6
- packages/ads-signals/src/index.ts; test/random.ts, test/reference.ts, test/split-generate.ts,
  test/source.test.ts, test/cases-run.ts
- packages/purchasing/test/surface.test.ts (the pattern of the surface test)

## Owns

- repairs of src/** and test/reference.ts as below; test/finds.test.ts when there is a find
- packages/ads-signals/test/generate.ts, golden-run.ts, golden.json, determinism.test.ts, golden.test.ts,
  golden.node.test.ts, reference.test.ts, surface.test.ts; one added block in test/source.test.ts
- docs/DECISIONS.md (`- TADNS07:` lines in the track's section)

## Do not change

- packages/ads-signals/test/cases/**, test/cases-run.ts, src/types.ts, src/defaults.ts, src/index.ts, package.json.
- A generated input that shows a wrong answer of `src` or of the reference is repaired here, as the table in
  contract section 4 says: `src` by the smallest change with a new case in test/finds.test.ts that failed
  before (`registerCases`), the reference with the calculation. No expected value of the spec changes. Finds go
  under `Finds:`, reference repairs under `Corrected:`.

## Interfaces

- `test/generate.ts`: `SEED = 4106`, `COUNT = 10000`, `FUNCTIONS` (the nine names) and
  `generateBlock(fn, block)`: 1,000 valid argument lists for one function, block 0 to 9. Each
  function and block has its own stream (`seeded(SEED + 100 × function index + block)`), so that a block can be
  made alone. Whole-number steps only (contract section 5). A quarter with parameters other than the
  defaults; λ drawn by magnitude from below 0.1 up, a few in every block near 10^5 and none above;
  `splitBudget` from `split-generate.ts`. Series stay short (at most about 60 rows).
- Every state, verdict and branch of Q41.204 to Q41.209 appears; a test counts them, prints the counts and
  fails on 0.
- `test/golden-run.ts`: prints the object of contract section 5; `--write` writes test/golden.json; `--block
  <0 to 9>` prints the nine digests of one block. A digest is the SHA-256 (`node:crypto`) over the 1,000 results
  of a function in a block, one JSON text with sorted members per line. It runs under plain `node` with type stripping.
- `test/determinism.test.ts`: for each of the 10,000 cases and nine functions the canonical text is equal
  when called twice; with rows and items shuffled; with the members of every object in another order; with
  deeply frozen input; with other functions called in between. Results hold no `undefined`, `NaN`,
  infinite number or `-0`, and survive `JSON.parse(JSON.stringify(r))`. The run prints seed, count and
  differences.
- `golden.test.ts` (happy-dom) and `golden.node.test.ts` (node) compare with golden.json; the node file also
  starts the two child processes of Q41.210 (c) and (d) with their time zones, languages and flags. One
  test per block in each of the four runs (40 tests), so that each stays near 1 s and none comes near vitest's
  5 s limit while the machine is busy. If a block is slower in the slow path, make the series shorter.
- `test/reference.test.ts`: block 0 of every function without disagreement. It prints per function how many of
  the 1,000 were compared (not `null`) and fails below 1,000, for `waste` and `fatigue` below 990.
- `test/surface.test.ts`: exactly 10 values and 11 types, only named export clauses, one `"."` entry, no
  `dependencies`, `"sideEffects": false`.
- `test/source.test.ts`: the rules for `Math`, `**`, dates and locales also for test/random.ts,
  test/generate.ts and test/split-generate.ts, where `Math.imul` is allowed.

Rule 14 (autobuild/RULES.md): `fast-check` was weighed and left out in the spec, because the golden file
needs inputs that no library version changes. No search. Say so under `Rule 14:`.

## Done when

- `node autobuild/steps/tadn-checks.mjs golden` exits 0 (90 digests, two blocks repeated in child processes)
- `node autobuild/steps/tadn-checks.mjs exports` with all ten names exits 0
- `node autobuild/steps/tadn-checks.mjs tests determinism.test.ts:20 golden.test.ts:10 golden.node.test.ts:30 reference.test.ts:9 surface.test.ts:4 source.test.ts:13`
  exits 0
- `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check` exit 0
- the report has the lines `Differences:` (seed, count, 0 in each of the five ways), `Branches:` (the
  counts), `Compared:` (per function), `Slowest test:` (its time alone, about 1 s at most), `Finds:`, `Corrected:` and
  `Rule 14:`
- docs/DECISIONS.md has `- TADNS07:` lines
- last: a full `pnpm verify` exits 0, with its proof, as contract section 6 says

## Out of scope

- A search for faults beyond what the generated inputs show (S08); `tools/kpi/ads-policies.mjs` (TADP); documents (S10).
