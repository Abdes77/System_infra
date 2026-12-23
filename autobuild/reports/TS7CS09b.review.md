# Review of TS7CS09b

Two behavioural problems found and repaired, one gap in the tests closed. No frozen file was changed. Nothing was copied from elsewhere, so `THIRD_PARTY.md` needs no row.

## Found and repaired

1. **Serious: an old state file could make the registry point at the old side.** A `--disaster` switch over the registry stopped before `open`, another switch finished with another `--state`, the old side was rebuilt as the standby (row `streaming` again), and then the first file was resumed. The run took today's standby (the old side) for the one it began with: it would fence the live side, drop the running copy, open the old side and swap the registry to it. Nothing compared the standby with the one the preflight saw.
   Now a `--resume` over the registry before `open` asks every standby first (`assertStandbysOf`, `stillItsStandby` in `tools/standby/swap.mjs`): it must be this pair's standby since before `seenAt`, or opened since. Otherwise, or without an answer, it refuses with nothing touched. `open` checks the same rule again inside its transaction.
   Tests: `switch-registry.test.ts` (four stops, four answers each); `switch-registry.slow.test.ts` (a real old file resumed after the way back, with both sets of variables, is refused and the live side stays open; and a good resume before `open`).
2. **Medium: a resume with the variables changed for `main` alone.** After `open` only the platform's pair was asked which side is new, and that answer was used for every pair. With `main` turned round and the platform not, the after-commands got the closed side of `main` as the migrator's, so `feed:reset` would raise the epoch there and not on the new primary. Now each pair of the environment in the run is asked, and its opened side must answer.
   Test: `switch-registry.test.ts`, "asks each pair of the environment".
3. **Test gap: the proof of `client`, `admin` and `replicator` in the stage `registry` had no test** (only `migrator` had). The slow test now gives `d`, after the preflight, the credentials of `b`'s database or a wrong password: each is refused by name, and the registry's credentials and both rows stay as they were.

Two lines `- TS7CS09b, review: ...` were added to `docs/DECISIONS.md`. The new fixtures of `switch-registry.test.ts` let the standbys of `main` and `b` answer too, because a resume asks them now; no assertion was loosened.

## Checked without a finding

The swap at every statement and before the commit, two runs of the stage at once, a second swap, the lock order, the sealing under the other table's data, `host` and `provider_ref`, the platform side that is written, lost databases in plan, file, report and after-commands, the reporting variables, secrets in lines and the state file, and the wiring outside "Owns".

## For the security review (read, not changed)

- `dispatch` and `backup` of the standby's table move into the registry without a login: the brief asks for the proof of four roles only.
- `--region na` while the platform was moved earlier, its new side is silent for a moment and its old side was never fenced: the registry is read and written on the old side, with a warning. The databases that answer cannot tell this from a standby that is merely down.
- A disaster run with `--names` does not count the unnamed databases as lost, so a dead one still stops `jobs:rebuild` in the stage `after`; `STANDBY_AFTER_SWITCH` is the way round.
- Without `--registry` the first problem exists for the environment's pairs as before; the brief freezes that path.

## Proof

- `node autobuild/steps/ts7c-checks.mjs static`: ok.
- `node autobuild/steps/ts7c-checks.mjs tests <the ten files of the brief>`: `ok, 186 test(s) of 10 file(s) passed, none skipped`.
- `pnpm rehearse:standby --gate`: exit 0, KSB1 0 s, KSB2 1.8 s, KSB3 0.3 s, each `target met` (it wrote `autobuild/kpi.json`).
- One full `pnpm verify` after the last code change: `verify: ok in 2097.3 s`, `TS7C-EXIT 0`.

Verify: exit 0 in 2097 s
