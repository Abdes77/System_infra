# TWS1's run files, kept beside the run of TWS12

`plan.json`, `state.json`, `SPEC.md` and `PLAN_REVIEW.md` of track TWS1, byte for byte as `main` had them in
`autobuild/` at 5a021f0f7d. At that commit TWS1's code was in `main` and its archive was not. Track TWS12 has
files of its own at those four paths, so its merge of `main` put TWS1's here. They do not stand in
`autobuild/archive/TWS1/`, because that folder means "TWS1 is closed" (`autobuild/COORDINATION.md`).

TWS1's briefs, reports and the failed patch stand where `main` has them: `autobuild/steps/TWS1S*`,
`autobuild/reports/TWS1*`, `autobuild/failed/TWS1S11b.patch`.

- The closing of TWS1 takes these four into `autobuild/archive/TWS1/` in the place of the files in `autobuild/`.
- Once `autobuild/archive/TWS1/` is in `main`, this folder is deleted.
