STATUS: BLOCKED

# TADBS06: Creating campaigns, ad groups, ads and images

The code is complete and the full `pnpm verify` is green. One item of "Done when" fails: `tadb-checks.mjs scope` (and `scope frozen`).
Its cause is a merge on this branch, not a file of this step, and I may not repair it.

## What blocks

```
$ node autobuild/checks/tadb-checks.mjs scope frozen
tadb scope failed:
  packages/server/test/isolation/print.test.ts is outside this track
exit 1
```

- `scope` lists every file that differs from `git merge-base HEAD origin/main` (d696835a6). Merge a528c96df took in chain E's
  reviewed repair of that test (1ec1f01b8), which is not on `main`. So the check counts it as a change of this track.
- A fetch alone does not help. On GitHub (read with `gh api`, 22 December, about 09:20 UTC) `main` lacks 1ec1f01b8 (compare: diverged,
  7 commits behind) and holds another version of the file.
- Every later step of this track that runs `scope` fails the same way until this is settled.

For the orchestrator, one of:
1. get 1ec1f01b8 onto `main` through chain E, then merge the new `main` into this branch. Nothing in the checks changes;
2. a replan that lets `scope` pass this one file, with the new SHA-256 of `tadb-checks.mjs` in `autobuild/plan.json`.

What I did not do: put the old version of the file back. `scope` would pass, but the reviewed repair would be gone and the red
`print.render` test would return.

After that this step needs no more code: run its checks again.

## Done when

Built in `packages/ads-wire-microsoft`: `src/create.ts`, `src/media.ts`, `test/create.test.ts`, `test/media.test.ts`. They are the work of
attempt 1; I read them against the brief in attempt 2 and changed nothing. No fixture and no earlier file was changed.

| Item | Command or test | Result |
| --- | --- | --- |
| `runFixtures` with `accountOf` for all four operations | `npx vitest run packages/ads-wire-microsoft` | 15 files, 1788 tests passed |
| every member of the three create inputs is sent, refused or noted | `create.test.ts`, "every member of the input" (typed by the inputs' keys) | passed |
| amounts, last day, `TimeZone`, `Languages`, `AudienceAdsBidAdjustment: -100` | `create.test.ts`, "a campaign", "an ad group" | passed |
| tests | `tadb-checks.mjs tests create.test.ts:18 media.test.ts:6` | `tadb tests ok` |
| fixtures | `tadb-checks.mjs fixtures createCampaign createAdGroup createAd uploadImage` | `tadb fixtures ok` |
| changed | `tadb-checks.mjs changed` | `tadb changed ok` |
| wire | `tadb-checks.mjs wire` | `tadb wire ok` |
| **scope** | `tadb-checks.mjs scope`, `scope frozen` | **failed, exit 1, see above** |
| phases | `tools/verify.mjs --only typecheck`, `lint`, `check` | exit 0 each |
| full verify | `pnpm verify` | exit 0, below |

Verify: exit 0
Verify time: 1668 s

That run: 52529 tests passed, 46 skipped (none in this package). Earlier runs of this step:

| Run | Exit | Failed |
| --- | --- | --- |
| attempt 1, run 1 | 1 | `print.render` |
| attempt 1, run 2 | 1 | `print.render`, `print.outputs.cleanup`, `attack 10` |
| attempt 1, run 3 | 1 | `print.render`, `attack 10` |
| orchestrator, `.tmp/v-orch-1.log` | 1 | `print.render` (finding TADB-F4) |
| orchestrator, `.tmp/v-orch-2.log`, with the repair | 0 | none |
| attempt 2 | 0 | none |

`attack 10` is "TSCH attack 10" in `packages/server/test/isolation/schedule.test.ts`. It passed this time, but its cause is unknown
(finding TADB-F5), so it may come back.

Rule 14: nothing was copied and no dependency was added. The step is this product's own request building on the package's helpers
(`request`, `errors`, `money`, `time-zones`, `languages`, `objects`); base64 is the built-in `btoa`. In attempt 2 I made no search.

Deviations:
- Braces are refused in headlines, descriptions, paths and the address, not in the name of a campaign or an ad group. The brief's "any
  of these texts" can be read to include names. Microsoft replaces braces in ads and addresses only (`docs/DECISIONS.md`).
- The other choices are in the four TADBS06 lines of `docs/DECISIONS.md`.

Skipped:
- Every live check, since there is no Microsoft account and the brief allows no call. The open points are in `CREATE_NOTES` and
  `MEDIA_NOTES`: read `BiddingScheme` and `ResponsiveSearchAdsSetting` back, an end on the day of the start, the image size. No
  `docs/HUMAN_TODO.md` line, because the brief names none.
