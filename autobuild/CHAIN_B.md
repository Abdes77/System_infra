# Chain B log

Chain B runs only its own tracks (state `external`, `owner: "chain-b"` in `autobuild/tracks.json`):
T05 T06A T06B T06C T06D T08D T09A T09B T09D T09E T09F T10D T13B T13C T13D T13E T13F T19A T19B
T19C T19S T19W T20A T20B T20C T20D T20E T21A T21B T21C TF14 T11A T11D T11E T11F T12D T12E T12F
T12G T12H T12I. It keeps its records on `claude/final-build-b` and merges its own pull requests
into main after the gate of its instructions (latest main merged, `pnpm verify` and
`pnpm test:e2e` in a clean copy, ancestor check, tenant table and SECURITY DEFINER checks,
contract tests only grow, no test removed or loosened, acceptance time caps unchanged).

Decisions of chain B are written here (and in the track's `docs/DECISIONS.md` when it merges).

## Log (newest first)

- 2026-12-17: chain B started. main (718ef6ae) does not yet contain the merge of
  claude/final-build-tvsp, so no track starts (every gate would exceed the 1,000 s verify
  limit). Hourly scheduled check-in created (trig_01XDC1zjQtXPj197xDb5jXK4, minute 32). Decision: tracks run on `opus` at `high` (owner
  instruction to chain B), not `medium` as CHAIN.md's section "Schedule" says for chain A.
- 2026-12-17: decision: chain B's records branch starts from claude/final-build at its current
  head; only chain B's tracks are updated in its copy of tracks.json.
