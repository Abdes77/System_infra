STATUS: DONE

# TSI0S09 · Documents

## Done when

- `node autobuild/steps/tsi0-checks.mjs docs`: `tsi0 docs ok`, exit 0. The section `## Automations with versions (track TSI0)` (77 lines, limit 120) names the 17 exports, the import list has `automations   -> (none)`, the block in `docs/DECISIONS.md` names P1 to P33, no line of `docs` is deleted.
- `node tools/verify.mjs --only check`: exit 0 (`check ok: ... selftest`, `verify: ok`).

Only `docs/ARCHITECTURE.md` and `docs/DECISIONS.md` were changed (`autobuild/state.json` was already modified when the step began). The full `pnpm verify` was not repeated, as the brief says.

The block has P1 to P33, then the reviewers' findings, then the builders' deviations, then five lines beginning `For the chain session:` (one `Number wrong:` of the S06 review, four of the S07 review).

Deviations:
- The findings and deviations are summed up in one line per review or group of builder steps; the longer lines the builders added earlier in `docs/DECISIONS.md` stand as they are.
- P15 and P27 are worded from the code and the plan note: `shouldReturn` asks `splitByChance` at every number of old failures, and `splitLeast` is the table for the first line only.

Code not repaired (out of scope), found by the S07 review and written in the section as the caller's part: `mayAct` passes an act with limits in code only when no staff list is known (design 5.6 says refused); in stage 4 a unit of the old arm can get the stored text of another build.

Skipped: none. No screen was left out.
