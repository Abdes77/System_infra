# The one full verify of a TKNW2 step

Every step except TKNW2S09 follows this (`autobuild/COORDINATION.md` section 7, `autobuild/CHAIN_C.md` difference
8). The gate does not run `pnpm verify`: it takes 1,150 to 1,400 s on this 4-CPU container against the gate's
1,000 s. The gate runs `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check`, the step's own
checks, and looks for the line `Verify: exit 0 in <n> s` in the step's report.

When your work and the rest of your report are done (`<id>` is your step's id):

1. Start the full run detached:
   `mkdir -p .tmp && rm -f .tmp/<id>-verify.log && setsid nohup bash -c 's=$(date +%s); pnpm verify > .tmp/<id>-verify.log 2>&1; c=$?; echo "exit $c in $(( $(date +%s) - s )) s" >> .tmp/<id>-verify.log' >/dev/null 2>&1 &`
2. Repeat this until it prints `exit <code> in <n> s` (each call ends within 9 minutes):
   `for i in $(seq 1 17); do tail -n 1 .tmp/<id>-verify.log | grep -qE '^exit [0-9]+ in [0-9]+ s$' && break; sleep 30; done; tail -n 1 .tmp/<id>-verify.log`
3. `exit 0`: add the line `Verify: exit 0 in <n> s` to your report, with that `<n>`. Any other end: repair what
   this track broke and start again from 1. A failing test outside the track that passes alone
   (`pnpm test <file>`) is a row in `autobuild/FINDINGS.md`; run the full verify again, at most three times in all, then
   write `STATUS: BLOCKED` with the failing tests. Never write a line the log does not show.

No limit is raised, no test loosened, skipped or retried. `origin/main` is not merged again before the closing of the
track. Before you finish, no verify or vitest process you started still runs.
