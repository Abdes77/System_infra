STATUS: DONE

Seconds for 25 lost registry pairs, with the platform and `main` 27 in all, whose old sides take a connection and never answer:

| Stage | Before | After | 10 pairs (12 in all), before / after |
|---|---|---|---|
| preflight | 90.4 | 15.4 | 30.1 / 5.1 |
| fence | 297.0 | 33.0 | 132.0 / 11.0 |
| detach | 1.6 | 0.2 | 0.7 / 0.1 |
| sequences | 0.8 | 0.1 | 0.4 / 0.0 |
| open | 3.0 | 0.4 | 1.3 / 0.2 |
| registry | 173.9 | 13.1 | 80.4 / 6.4 |
| whole run | 566.8 | 62.2 | 245.0 / 22.8 |

How measured: the same model (the real stages over injected servers, on the clock of `switch-many.test.ts`, 10 ms a statement) run on the code of HEAD and on this tree. These are waits, not the work of real servers. The model leaves out finding the platform's silent side when the registry is read, up to 5 s once a run, which did not change.

On real clusters with six pairs (`switch-many.slow.test.ts`): disaster switch 28.6 s wall (preflight 5.1, fence 11.0, registry 6.1, after-commands 1.1), planned switch 2.1 s wall.

## Which stages waited for the lost side, per pair, before

- preflight: up to 30 s (the driver's connect timeout, reading the primary's status). Twelve at a time in batches over the registry, one after the other without it.
- fence: 11 s (10 s limit and 1 s to give the connection up), one after the other.
- registry: about 6 s a pair (5 s to ask, 1 s to close), one after the other; the platform's sides were asked twice.
- final-beat and the re-check of a planned `open`: up to 30 s, only in a planned switch whose old side disappears on the way.
- detach, sequences and a disaster's `open` ask the new side only.

## Done when

- `node autobuild/steps/ts7c-checks.mjs tests ...` with the ten files of the brief: `ts7c tests: ok, 144 test(s) of 10 file(s) passed, none skipped`. `switch-many.test.ts` has 20 tests, `switch-many.slow.test.ts` 2 (80 s for the file).
- `pnpm rehearse:standby --gate`: exit 0; KSB1 0 s, KSB2 1.6 s (1.8 before), KSB3 0.3 s, each `target met`. It wrote `autobuild/kpi.json`.
- The full verify, after the last code change: `verify: ok in 2062.3 s`, `TS7C-EXIT 0`; 72,454 tests passed, and the 50 it skips are skipped tests of the suite, none of this step.
- The table is above. `docs/DECISIONS.md` has four lines `- TS7CS09d: ...`.

Verify: exit 0 in 2063 s

## What changed

- The preflight, `fence`, `final-beat`, `detach`, `sequences`, `open`, `registry`, the dry run and the questions of a `--resume` work on at most 12 pairs at once (`LOOK_AT_ONCE`, now in `tools/standby/connect.mjs`). By reading the code a pair holds at most four connections to one server, so 48 a run; the injected test checks 48 in both modes, with a short preflight in the planned one.
- A stage begins only when the one before has ended for every pair. In `open` and `registry` the platform's pair goes first, alone.
- A disaster's preflight gives the old primary 5 s. A side the fence found gone is asked again in `registry` with 3 s to answer the connection.
- After a failure no other pair is started, and those under way end. The state file gets a `partial` part, written after each pair, and `--resume` goes on from it. Lines, state file and report keep the order of the plan. When several pairs fail at once, each is named.

Reused: `inParallel` of `tools/db/prune-test-tenants.mjs`, moved to `tools/db/lib.mjs` so that both import it; `askSides`, `withDeadline`, `standbyStatus`, `addRegistryPair`, `usePair`. The other bounded runner, `mapLimit`, is in the staff package. Nothing was copied from outside, and no package was added.

Deviations:
- The fence keeps its full 10 s, also for a side the preflight found silent. With a shorter question a primary that is slow but still takes writes would stay unfenced, and today it is fenced. Tested with a side that answers after 8 s. The re-check of a planned `open` keeps the driver's 30 s.
- The wait still grows by one round for every 12 pairs, about 20 s a round.
- On `--resume` two kinds of recorded pairs are looked at again. A fence that was not `fenced` is, because the side may be back. A swapped pair is, because the databases say whether it was swapped, not the file (TS7CS09b, and an existing slow test expects `unchanged`); it is not swapped twice.
- What a run knows of silent sides is kept in the process only, so a `--resume` asks at full length again.
- `tools/db/lib.mjs` and `tools/db/prune-test-tenants.mjs` are outside "Owns": only the move of `inParallel`.

For the reviewer:
- A planned switch stopped in the middle of its fence, whose old side is then opened by hand and resumed all the same, no longer fences the recorded pairs again. `open` still refuses such a pair, but only after its standby was detached. The runbook ("Giving a switch up") says to delete the state file in that case; a stop after a finished fence behaved like this before.
- A side that comes back between the fence and `registry` and needs 3 to 5 s to answer counts as silent there, where it was heard before. The swap goes on for a silent side in both cases; only the refusal of a side that became the primary later would be missed.

Skipped: none. Nothing here was tried against a real host (Neon, Vercel).

UI: none deferred.
