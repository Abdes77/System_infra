# Plan review of track TFX2

One round (9–10 December 2026). Three read-only critics in parallel, each on `opus` at `high`
(the completeness critic would be `fable`; the owner's rule "Fable reviews wait for the owner"
puts it on Opus): completeness and architecture, step design, model/effort/cost. 33 merged
findings (6 MUST); the planning agent applied 31 in full, 2 in part, 1 not.

## Applied (summary)

- Proofs under `--load` run until 20 passed AND one whole background suite round finished
  (the first minute of load is the lightest); each run capped at 300 s; markers on any kill;
  one load at a time; load process group tracked and stale ones killed.
- Report guard regexes accept bullets and trailing text; `forced` reproductions need `Aid` lines
  and a pass of the aid on the repaired code; all-`no` steps may change no product file.
- `loosen` ignores strings/comments and `.retry` property calls; `}, N)` only for N ≥ 1000.
- `kept` covers every test file a step changes; new FACTs pin the `queue.stats()` assertions.
- SENSITIVE list extended (provision, server procedures, app, email adapters, staff tenants/delete/export).
- TFX2S01: `packages/server` out of its Owns (bug there goes to the chain session); effort high;
  section 12 reviewer instruction; product repairs keep results identical for every input.
- TFX2S01–S03: other failing cases of a proven file belong to the step; no `it.each` splitting or
  `Promise.all` to hide time; reviewer recipe handles added files.
- TFX2S02: `signInAs` keeps signing in through `authRouter()` with the emailed code.
- TFX2S03: controlled clock only for corpus runs; `speed.test.ts` kept; `clock.test.ts` checked.
- TFX2S04: browser suite through `tfx2-proof.mjs e2e-accept` with a tree-keyed marker; `flaky`
  refuses rerun passes of proofs, e2e and S04's verify; `accept-markers` first; `owned` check;
  report headings checked; K1/K2 logs written by the gate.
- TFX2S05: may add lines to `docs/FORMULAS.md`; records `flaky_checks`; names `generated.test.ts`
  as not repaired.

## Not applied or in part

- Proof timeouts stay 3600 s (not 1800 s): proofs now last 15–20 min with a full load round.
- TFX2S04's builder still runs `pnpm verify` (builder rule 7).
- `max_attempts` stays 4 (CHAIN.md step 3). While the Fable pause holds, attempts 3–4 run on
  `opus` at `high`.

## Validate warnings, answered

- No `harden` step: repair track with no new surface; sensitive repairs get the independent
  review and K1/K2 run again.
- Last step is `docs`, not `accept`: CHAIN.md puts the documents after the acceptance run; S05
  runs the report check.

## Found while planning

The `stats` case of `packages/db/test/queue-tables.test.ts` failed on the old code at run 95 under
load (`expected 16923 to be greater than or equal to 16925`): other files delete shared
`jobs.due` rows between its two reads.
