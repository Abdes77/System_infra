# TLFCS08: review

No wrong answer was found in the code. Two doc comments promised more than holds, and two cases were missing; all four are done. Two limits of the rule for places without a region are described below and left as they are.

## Found and changed

1. **Minor to medium: the contract did not mention `store_failed` for a missing file.** In production the app's key may only read, so S3 answers 403 for a file that is not there, and `readShared` throws `ObjectStoreError` `store_failed` (found by the review of TLFCS07). `reader.ts` and `files.ts` said that a missing file is always `catalogue_missing`.
   - The behaviour stays: a refusal by the store does not say that there is no file, and the brief lets a failure of the store pass through.
   - The doc comments in `reader.ts` and `files.ts` now say that both errors can come and that neither is ever an empty answer. **Callers (TLFK, TLFP) must handle both.**
   - `files.test.ts`, "that passes through": a 403 for a part, with a readable index, reaches the caller of `count`, `page` and `describePlace` as that same error. Before, only `count` with a failing index was tested.
2. **Minor: the doc comment named only the US as a country with more than 4 city parts.** The packed release has 7 in the US and 6 in France, so a radius with a category is a rough limit in France too. Corrected in `reader.ts`.
3. **Minor: a missing case.** A city whose places all name no region, asked for with a region, finds nothing. `area.test.ts` now says so ("are a city of their own when they are near none").

## Places that name a city and no region

The rule is sound: `count` takes the whole entry, `page` tests each place by its own position. Two limits come from the index, which has one such entry per name for the whole country. They matter most in FI (80.9% of places), SE (67.3%) and IE (65.1%). How often they occur in the real data was not measured.

- **Medium, not changed: a second city of the name can be hidden.** Say city A names its region in 2 places, city C of the same name lies far away and none of its 400 places names one, and one more place without a region lies near A. Then the entry reaches A. `count` says 403, `page` gives 3, `sameName` is 1, and C cannot be reached by its name. With two cities that do name regions, the smaller can be taken for the same reason, but then `sameName` is over 1.
  The reader cannot tell this from one misplaced place: a warning by the squares of the entry would come for many large cities. A real cure is in the import: one entry per cluster of such places. That changes the index, so it is for the orchestrator to decide.
- **Low, not changed: a city whose places all name no region is `known: false` when a region is given**, though the name alone finds it. This follows the decision that a region is never guessed from a position. The plan check (TLFP) should try the name without the region before it says that a city is unknown.

## Checked

- **`count` against `page`.** Besides the step's tests, a throwaway program ran 42,000 searches on small made-up countries: 1 to 3 areas each, places with and without region, city and code, odd codes, near a pole and over longitude 180. `count` was never below what a full walk of `page` gave, and no place came twice. In the 24,000 searches with valid categories, 473 differed from the plain loop of `support.ts`. I looked at a few and did not sort them all: they fit the choice between two cities described above, and longitude 180, which that plain loop does not cross.
- **Errors.** Each cause of `catalogue_missing` throws; errors of the store and of the release record pass through; a failed read is not kept.
- **File keys.** Only the release, a country checked as two capitals and numbers or square names of the index go into a key. No name, code, category, salt or cursor does.
- **Memory.** Kept are at most 8 files and 32 MiB unpacked, by file key and hash, and the boxes of squares as long as their index. No search, salt or tenant id is kept; the folded names live as long as one call.
- **The rest.** The circle and the 25 km box, ranges of parts, areas within areas, the files read per kind of area. No copied file, so no row in `THIRD_PARTY.md`. No frozen contract file changed.

## Commands

- `pnpm test packages/server/test/finder`: exit 0, 7 files, 231 tests. Other reviewers' cases are in that number.
- `pnpm exec biome check` on the 9 files of the list: no fixes applied.
- `node tools/verify.mjs --only typecheck` and `--only check`: ok.
- `--only lint`: **failed**, on `tools/finder/.rv-net.mjs` alone. It is not a file of this step and looks like another reviewer's scratch file, so I left it. It must be gone before the next full verify.
- The full `pnpm verify` was not run, as instructed.
