# GitHub's full verify, per step

By the chain session's ruling of 25 December 2026: this container cannot end a full `pnpm verify`
green, because KINB9 misses its 8,000 ms by up to 4 % here on main alone. A step closes when GitHub's job
`verify` is green on exactly the step's commit. Until then it is "built, reviewed, verify open"
and the next step is built on top of it. No red run counts as green.

| Step | Commit | Run id | verify | Closed |
| --- | --- | --- | --- | --- |
