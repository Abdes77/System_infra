STATUS: DONE

# TVSP2S09 · Documents

- `docs/BUILD_REPORT.md`, "Final build, track TVSP2": every requirement and KPI with what was not met, what is not verified, the lines for the chain session and the owed reviews.
- `docs/ARCHITECTURE.md`, "pnpm verify under its limit, second pass (track TVSP2)": the test projects, undo blocks, shards, set-up, where the local time goes.
- `docs/HOWTO.md`, "Keep pnpm verify under its limit: second pass (track TVSP2)": what a new test file shares, the undo blocks to copy, short numbers in answers, the shards' durations and how to refresh them, the number of workers as the largest lever.
- `docs/DECISIONS.md`, "Final build, track TVSP2: steps 08 and 09".

Added sections and lines only (`git diff --numstat`: no line removed; the one changed line is this track's own, on the shard durations).

Checks: `s09-docs.mjs` ok, run from a copy with the paths of the archive; `node tools/checks/report.mjs` ok; `pnpm check` exit 0. The suite `views-resolve`: out of its 15 s once (15.1 s), then passed in 4.9 s.

Deviations: the text follows the facts of 30 December (GitHub's shards, not whole local runs). QVSP2.5 says "not met here, partly on GitHub". `s08-report.mjs` and `whole-verify.mjs` belong to the older plan and were not run.

Skipped: none.
