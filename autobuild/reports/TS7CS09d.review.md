# Review of TS7CS09d

One serious problem found and repaired. No frozen file was changed. Nothing was copied from elsewhere, so `THIRD_PARTY.md` needs no row (`inParallel` moved inside the repository).

## Found and repaired

1. **Serious: a `--resume` in the middle of the fence could open a standby while its old side took writes.** The step took over every pair the state file's `partial` recorded as `fenced`. When a run stops in the fence and the operator opens a fenced old primary by hand so that people can work (docs/RUNBOOK.md, "Giving a switch up", step 1) and then resumes, that side was not fenced again. A disaster switch opened the new side beside it and reported `fenced`; a planned one was refused at `open`, after the standby had already been detached. Before this step the resumed stage fenced every pair again. The builder named the planned half of this under "For the reviewer", not the disaster half.
   Now a resume takes over only `detach`, `sequences` and `open`, the stages that change a standby (`DONE_ONCE`, `keptOf` in `tools/standby/switch.mjs`). `fence` and `final-beat` go over every pair again, as before the step; both are repeat-safe. The final beat is included because a recorded one proves nothing about rows written after the stop. `registry` was already asked again.
   Test: `switch-many.test.ts`, "an old side opened by hand after a stop in the fence is fenced again before anything opens", in both modes. On the builder's code both cases fail.

Two expectations of the step's own `switch-many.test.ts` changed with it: after a stop in `fence` or `final-beat` the pairs already through are visited twice, not once. That each pair is detached, opened and swapped exactly once is still asserted. One line `- TS7CS09d, review: ...` was added to `docs/DECISIONS.md`; it replaces a sentence of the builder's fourth line.

## Checked without a finding

- **Order:** a stage starts only after every pair of the one before has ended, failures included; the platform's pair goes first and alone in `open` and `registry`, and nothing else starts when it fails.
- **Swaps:** each locks only the rows of its own database, always in the same order; no trigger or shared row makes two wait for each other. All write to the platform side this run opened, and each checks inside its transaction that it is writable.
- **State file:** writes are synchronous, so they cannot overlap. A stop between the work on a pair and its record repeats that pair safely; a failed write starts no new pair.
- **Connections:** read through every stage, a pair holds at most four to one server, so 48 a run.
- **A side that comes back:** the fence keeps its full 10 s, and `registry` asks a silent side again and refuses a newer primary.
- Secrets in lines and the state file, order of the lines, `prune-test-tenants.mjs` after the move, the table of the report against the test's model.

## Left as it is

- In `registry` a side the fence found gone has 3 s to answer the connection, 5 s before. One that needs 3 to 5 s and became the primary again during the run would be missed. The brief asks for a shorter second question, and the builder recorded it.
- The look before a disaster's plan gives a pair 45 s and does not end the connections of one that runs over, so with a hanging new side more than 48 can be open for a while. It only reads, and it was so before this step.
- Nothing was tried against a real host.

## Proof

- `node autobuild/steps/ts7c-checks.mjs static`: ok.
- `node autobuild/steps/ts7c-checks.mjs tests <the ten files of the brief>`: `ok, 146 test(s) of 10 file(s) passed, none skipped`.
- `pnpm rehearse:standby --gate`: exit 0, KSB1 0 s, KSB2 1.9 s, KSB3 0.3 s, each `target met` (it wrote `autobuild/kpi.json`).
- One full `pnpm verify` after the last code change: `verify: ok in 2079.6 s`, `TS7C-EXIT 0`.

Verify: exit 0 in 2080 s
