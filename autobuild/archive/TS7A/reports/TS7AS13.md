STATUS: DONE

# TS7AS13: documents of track TS7A (attempt 2)

Attempt 1 failed one check: "Set up the standby" did not have the words `owner of the database`. Step 2 of that section now names the item `erp_migrator: owner of the database` and points to `docs/HUMAN_TODO.md` `9.TS7A-6`. The rest of attempt 1's work is kept. Documents only; no code, test or tool changed.

## Done when

All checks of TS7AS13 in `autobuild/plan.json` were run from the repository root in one script, except the check that reads this report (it asks for the `UI_DEFERRED` line below). Each one run exited 0.

1. **`pnpm check` exits 0.** Output ends `selftest ok: 209 fixtures of 37 checks` and `check ok: ... runbook, env-example, ...`. `pnpm verify` was not run (docs-only step, `skip_verify`).
2. **No removed line.** `git diff --numstat HEAD -- docs .env.example`, added and removed: `.env.example` 10 0, `ARCHITECTURE.md` 16 0, `BUILD_REPORT.md` 43 0, `DECISIONS.md` 2 0, `HOWTO.md` 15 0, `HUMAN_TODO.md` 15 0, `RUNBOOK.md` 87 0.
3. **Headings, ARCHITECTURE lines and commands.** The plan's greps for the five runbook headings, every `standby:*` command and `rehearse:standby`, `## Final build, track TS7A`, and the ARCHITECTURE and `.env.example` names exit 0.
4. **Q31.1 to Q31.13 and KSB1 to KSB5 in the BUILD_REPORT section.** The plan's grep exits 0.
5. **Runbook lines and HUMAN_TODO ids.** The `node -e` check prints `every open line is there`. The set-up section names `erp_backup` and has `standby:migrate` before `standby:init`. The `erp_replicator` and `standby-lag` greps of `docs/HUMAN_TODO.md` and the check for ids `9.TS7A-<n>` exit 0.
6. **No code changed.** The plan's `git diff --quiet HEAD -- packages apps tools templates e2e ...` check exits 0 and finds no new file there.

UI_DEFERRED: none

## Deviations

- The runbook has hand steps beyond the brief's list (GitHub secrets, job workers and `BACKUP_DATABASES` after a switch; reopening a fenced old primary after a given-up switch; pausing the deployment of `main`). None was tried on a hosted system (DECISIONS "TS7AS13").
- Each owner item of design part 31, section 8 (TS7A) and each of the brief's two extra items is its own entry, `9.TS7A-3` to `9.TS7A-9`. The watcher's heartbeat is written as `tools/uptime/monitors.json` has it, period 60 s and grace 60 s (DECISIONS "TS7AS13").
- No existing code was searched for: the step writes no code.

## Skipped

None run by this step. What stays unchecked at a host (Vercel's calls, Neon's logical replication, role attributes and `ALTER DATABASE ... OWNER`) is in `docs/HUMAN_TODO.md` `9.TS7A-1` to `9.TS7A-6` and in the BUILD_REPORT section.
