# GitHub's full verify, per step

By the chain session's ruling of 25 December 2026 (order 629): this container cannot end a full
`pnpm verify` green, because KINB9 misses its 8,000 ms by up to 4 % here on main alone. GitHub's
job `verify` runs the same program on the pull request's head joined with `main`. A step closes
when it is green on exactly the step's commit; a red or cancelled run closes nothing. The next step may be
built meanwhile, but its gate stays shut until that run is green. The track itself closes only
with one full `pnpm verify` at exit 0 and `pnpm test:e2e`.

| Step | Commit | Run id | verify | Closed | Base (main) |
| --- | --- | --- | --- | --- | --- |
