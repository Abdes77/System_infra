# The full verify, per step

A step closes when the full verify is green on exactly the step's commit. Two proofs count:

- **GitHub's job `verify`** on that commit (column "Run id": the number of the run).
- **A local full `pnpm verify` with exit 0** on that commit in a clean tree (column "Run id": `local`;
  the log's last lines go into the step's report). This is the rule since 25 December 2026, 02:45 UTC
  (board orders 675 and 684: GitHub is clogged). It ended order 629, by which only GitHub's run counted
  because KINB9 misses its 8,000 ms here on main alone.

A red or cancelled run closes nothing, for whatever reason it is red. 

**Since 31 December 2026 (board order 1263), for T12HS08b and every step after it:** each gate runs the step's own checks,
typecheck, lint, check and all tests of the packages it touches and of the packages that use them. The full run is owed after
T12HS08d, T12HS10, T12HS13, T12HS15b and T12HS16b, at T12HS18 and at the closing. The gates of a block stay shut until every step
of the block before has its line here (T12HS11b, added on 1 January 2027, belongs to the block that ends at T12HS13). This replaces "a step more than three before" in the next paragraph, which stands
for the steps before T12HS08b.

**Since 1 January 2027, 22:34 UTC (board order 1574), for T12HS09b and every step after it:** each step closes on its own whole green
GitHub run on exactly the commit it closes on (or on a later commit that holds it and nothing but joined, reviewed work), in place
of the local package tests. The next step may be built meanwhile; its gate stays shut until the line is here. Pull requests of the
lane go first. This replaces the blocks of the paragraph above.

Since 25 December 2026, 13:40 UTC (chain F's chain session): **one local full run proves up to four steps.** Each step
keeps its own checks, typecheck, lint, check and review; the full run follows on the head of the last of them, and the
steps are reported closed together when it exits 0 (each gets its line, with the commit that was run). A step's gate stays
shut while a step more than three before it has no line here; T12HS18 and T12HS19 ask for every line. The track itself
closes only with one full `pnpm verify` at exit 0 and `pnpm test:e2e`.

| Step | Commit | Run id | verify | Closed | Base (main) |
| --- | --- | --- | --- | --- | --- |
| T12HS01 | 02f3460ce4e59fc76c222ae5e55cf97240021646 | 51714164774 | success | yes | fccd63fb63f93ec871f86f1bf6579edced6a0bf7 |
| T12HS01b | 176bb5a0b4b6aac1d44952d6e7ce19cc584b016f | 51734291994 | success | yes | 3709b473e919b6a3034ac9cde4d580947a1a17f7 |
| T12HS01c | 31ee34d181786817bde97ea1c0e2760263e9d32f | 51762613981 | success | yes | 0f415bde370a01db01245a3d251333aa5814fd55 |
| T12HS02a | c2f59f45f955e95bc6e3c1ee3891fceb83caaf68 | 52561858578 | success | yes | 3e7bada16860ef6e8f4c8a4700df292452abb7b5 |
| T12HS02b | c2f59f45f955e95bc6e3c1ee3891fceb83caaf68 | 52561858578 | success | yes | 3e7bada16860ef6e8f4c8a4700df292452abb7b5 |
| T12HS03 | c2f59f45f955e95bc6e3c1ee3891fceb83caaf68 | 52561858578 | success | yes | 3e7bada16860ef6e8f4c8a4700df292452abb7b5 |
| T12HS03b | c2f59f45f955e95bc6e3c1ee3891fceb83caaf68 | 52561858578 | success | yes | 3e7bada16860ef6e8f4c8a4700df292452abb7b5 |
| T12HS04a | 7da1b0e6fab798fe6d782ebd42f6c96304c0cc4f | 52696457957 | success | yes | b7b7de539b9230d006aee5d5e409dd51e8951c4b |
| T12HS04b | 7da1b0e6fab798fe6d782ebd42f6c96304c0cc4f | 52696457957 | success | yes | b7b7de539b9230d006aee5d5e409dd51e8951c4b |
| T12HS04c | 7da1b0e6fab798fe6d782ebd42f6c96304c0cc4f | 52696457957 | success | yes | b7b7de539b9230d006aee5d5e409dd51e8951c4b |
| T12HS05 | 7da1b0e6fab798fe6d782ebd42f6c96304c0cc4f | 52696457957 | success | yes | b7b7de539b9230d006aee5d5e409dd51e8951c4b |
| T12HS06 | 5b2fae51efff748a887ce5de48a843ac5cba907c | 52799384703 | success | yes | 44b7b2e62cd7eb4ea2c109ae3f6781240d9644b2 |
| T12HS07a | 5b2fae51efff748a887ce5de48a843ac5cba907c | 52799384703 | success | yes | 44b7b2e62cd7eb4ea2c109ae3f6781240d9644b2 |
| T12HS07b | 5b2fae51efff748a887ce5de48a843ac5cba907c | 52799384703 | success | yes | 44b7b2e62cd7eb4ea2c109ae3f6781240d9644b2 |
| T12HS08a | 5b2fae51efff748a887ce5de48a843ac5cba907c | 52799384703 | success | yes | 44b7b2e62cd7eb4ea2c109ae3f6781240d9644b2 |
| T12HS08b | afa15d99e24c7fd336e31f1ca4d13803b8fab961 | 53179757182 | success | yes | 5a021f0f7d585dbf124af3fa33922f9ba940a6b2 |
| T12HS08c | afa15d99e24c7fd336e31f1ca4d13803b8fab961 | 53179757182 | success | yes | 5a021f0f7d585dbf124af3fa33922f9ba940a6b2 |
| T12HS08d | afa15d99e24c7fd336e31f1ca4d13803b8fab961 | 53179757182 | success | yes | 5a021f0f7d585dbf124af3fa33922f9ba940a6b2 |
| T12HS15c | afa15d99e24c7fd336e31f1ca4d13803b8fab961 | 53179757182 | success | yes | 5a021f0f7d585dbf124af3fa33922f9ba940a6b2 |
| T12HS09a | b23dad6fc35304fc8210281c4de3d4572f9f7a62 | 53220847987 | success | yes | 5a021f0f7d585dbf124af3fa33922f9ba940a6b2 |
| T12HS16a | b23dad6fc35304fc8210281c4de3d4572f9f7a62 | 53220847987 | success | yes | 5a021f0f7d585dbf124af3fa33922f9ba940a6b2 |
| T12HS09b | 71db630816584786f82d132ca4d3caacbfefac09 | 53256771821 | success | yes | 5a021f0f7d585dbf124af3fa33922f9ba940a6b2 |
| T12HS10 | 2b7560b68fbcff9642a048cc448dec2dd5c55cf0 | 53299570458 | success | yes | 9b0cbaafe01fd0a67d55007ecf26ebcd89133cd9 |
| T12HS13 | 2b7560b68fbcff9642a048cc448dec2dd5c55cf0 | 53299570458 | success | yes | 9b0cbaafe01fd0a67d55007ecf26ebcd89133cd9 |
| T12HS15b | 2b7560b68fbcff9642a048cc448dec2dd5c55cf0 | 53299570458 | success | yes | 9b0cbaafe01fd0a67d55007ecf26ebcd89133cd9 |
