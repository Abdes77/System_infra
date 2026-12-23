# TADVS05A: review

No fault found in the product code; nothing in it was changed. Three crash tests were added.

Changed after the full run: `packages/server/test/advertising/reach/event-once.test.ts`

## Changed

1. **Minor: three crash points were not tested.** They are now in `event-once.test.ts`, and all three passed on the code as it was:
   - between the starts of two workflows that wait for the same event: neither run stays, and both are started again;
   - after `jobs_done` is written, before the audit row: the record goes with the run, so the event is not lost;
   - cut off by the job's time limit with the run written, while the event is delivered again: the late commit is refused.

   Each ends with one run per workflow, one audit row and one event per run, and the right count of runs in the month. The slowest
   takes 2.5 s, because it waits for a real time limit of 2 s.

## Checked, by reading unless a test is named

- **A payload member that reaches a run, an audit row or a log.** `eventInput` alone reads the payload: listed own members that are
  text, cut at 200 code points (a pair of surrogates cannot be split in what is kept). The audit row and the events are built from
  the topic, ids and codes. The runner logs only the job, queue, tenant, code and attempt of a failure and scrubs its message; the
  transaction log holds no SQL and no parameters. The marks of `starts.json` are searched in all tables the brief names, and the
  test first shows that the event's own row holds them.
- **Another tenant's configuration through the index.** The tenant is the job's; the index and `publishedConfig` are keyed by it;
  an entry is built with no wait between reading and storing it; `startRun` refuses a transaction of another tenant. No id of
  the payload is looked up. In the isolation entry B and C wait for the same events with the keys on, so a mix-up would show.
- **A publish between the match and the start.** `startRun` compares `topic` and `where` with the body it writes into the run.
  Other kinds take the same path as before.
- **`needed` in `workflows-step.ts`** gets the topic's key for the kind `event` only. It is read from the body the run keeps, so a
  later publish does not change it.
- **Order in the job**: nothing is written before a match; both keys are asked before the index.
- **Tests**: `harden.test.ts` and `integrate.test.ts` only grew; no check was loosened. The two skipped tests are
  measurements that run only with `ERP_KW=1`, in `exactly-once.test.ts` and `latency.test.ts` of `test/workflows`; this step did not
  change those files. No stub, no copied file (so no row in `THIRD_PARTY.md`), no frozen contract file changed.
- The builder's deviations are sound. The run of A does hold ids of B when A's own event names them; that is A's own text, and it is
  written in `docs/DECISIONS.md`.

## Run

- `tadv-checks.mjs free`, `scope`: ok. `tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0.
- `tadv-checks.mjs tests` over `advertising/reach`, `workflows` and `jobs`: 38 files, 569 passed, 2 skipped, ok.
- `pnpm kpi:k1 --gate`: exit 0, 0 leaks (2511 cases, 0 failed; tenant jobs covered 50 of 50).
- The full `pnpm verify` was not run, as the brief says for the reviewer.

## Left open

- `docs/ARCHITECTURE.md` still says "The six jobs" of workflows; the builder left it to TADVS10A.
- `docs/WORKFLOWS.md`, "Feature keys", and the code differ for webhook and schedule runs. This is older than the track and is in the
  builder's report for the chain session.
