STATUS: DONE

# TKNW2S05b · Playbook generation in the staff worker: generation rows, the runner loop, the live check

Verify: exit 0 in 1653 s

## Done when

- **One full `pnpm verify` exits 0**: run once by `autobuild/steps/tknw2-gate.md`; `.tmp/TKNW2S05b-verify.log` ends
  `Test Files 1508 passed | 27 skipped (1535)`, `Tests 57722 passed | 49 skipped (57771)`, `exit 0 in 1653 s`. The one
  skip more than TKNW2S05 had is this step's live check. No flaky test was met. Before it,
  `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check` each exited 0.
- **`pnpm test packages/server-admin/test/playbooks packages/server-admin/test/fleet/tick.test.ts`**:
  `Test Files 3 passed (3)`, `Tests 65 passed (65)`. `work.test.ts` has 25 of them: 1.7 s in the full verify; run
  alone, `pnpm test` takes 12.8 s wall, about 5 s of it the global setup.
- **`pnpm test:live playbooks`** runs only with `ANTHROPIC_API_KEY` and `AI_MODEL`: without them here
  `Test Files 1 skipped (1)`, `Tests 1 skipped (1)`.
- **`docs/DECISIONS.md`** ends with the two lines of the brief; six more TKNW2S05b lines stand before them.
- **`docs/HUMAN_TODO.md`** has item `9.TKNW2-1` at the end of section 9.

Where the cases of item 4 are (`packages/server-admin/test/playbooks/work.test.ts`):

| Case | Test |
|---|---|
| open, one pass, a draft that passes the rules | "is opened, taken by one pass of the runner ..." |
| running and busy refusals | "is refused while the segment has one, and busy when three run"; also all at once, and by the unique index alone |
| distinct versions in parallel | "gets a version of its own, whatever is saved beside it" |
| two claims, one row once | "goes to one of two claims at once ..." |
| expired lease taken over, stale holder writes nothing | "is taken over once it ran out ..."; through the runner: "is lost by a pass ..." |
| a thrown call counts; the third fails the row | "counts an attempt and is tried again ..." |
| a lease that ran out in the third attempt | "ends the row when it ran out in the third attempt; no fourth is made" |
| `leaseMs < callTimeoutMs + 60_000` refused | "must outlast the call by a minute" |
| fleet and rollout ticks leave the row | "is the only one that takes a generation ..." (default parts, not stopped early) |
| no key or no model | "says once that it is off ..." (each missing alone; `fetch` never called) |
| `stop()` aborts the call | "stop() aborts the running call, gives the row back ..." |
| `saveEdited` refuses a money figure | "is refused with a money figure outside the norms ..." |
| no `tenant.*` row changes | "is never touched ..." (count and hash of every tenant table before and after) |

By hand: `apps/admin/server/worker.ts` started with the test database's URLs and without the AI variables. It printed
`worker.started`, then `playbook research is off: ANTHROPIC_API_KEY or AI_MODEL is not set`, kept running, and stopped
on SIGTERM with `worker.stopped`. It was stopped after 12 s, before its first pass at 30 s.

## Searched and used (rules 14 and 15)

- Reused: `startFleetTicks`, `TickLoop`, `withFleetTicks`, `generatePlaybook`, `parsePlaybookDocument`, and the lease
  on a platform row of part 11. No package search: this is platform-specific code.
- The source's `job.ts` and `store.ts` were read for behaviour; no code was taken, so no `THIRD_PARTY.md` row.

## Deviations

- The lease has no holder column in migration 3711. A holder is known by its attempt number and its lease end; each
  later claim raises the attempt. A holder whose lease ran out but was taken by nobody may still finish its row.
- `openGeneration` also takes a transaction advisory lock, so two openings at once cannot both be the third. The
  unique index still decides against a writer without the lock (tested).
- Added code `playbook_not_storable`: a brief or edit over the column's size, or with a character JSON columns refuse.
  A generated document like that ends `playbook_invalid_document` instead of costing two more calls.
- `basedOn` has no column. It must name a version with a document (else `playbook_unknown_version`), and the draft
  keeps that version's research pages it still cites. It is not a conflict check.
- An aborted call counts as an attempt, as the brief says: a worker stopped during a third attempt fails the row.
- The tests use a scratch platform database (`test/staff-roles/scratch.ts`), because the runner takes any waiting row
  and the limit of three is global. Dropping it logs one harmless `queue.error 57P01` line to stderr.

## Notes for later steps

- TKNW2S06: the store throws `PlaybookStoreError` with `code` and `issues`; codes the brief of S06 does not name are
  `playbook_unknown_version`, `playbook_not_storable` and `CONFLICT`. `openGeneration(input, { record })` and
  `saveEdited(input, { record })` run `record(tx, row)` in their transaction, for `context.audit.record(tx)`.
- TKNW2S06: its `generate` tests count generating rows of the whole table, and
  `packages/db/test/knowledge-playbook-tables.test.ts` keeps one committed while it runs. A scratch database, as here,
  avoids that.
- As TKNW2S05 reported, `playbook_model_failed` hides its cause, so the runner retries a request the provider refuses
  like an outage, at most three times, and its log line cannot say which it was.

Skipped: the live check (no AI key in this environment), `docs/HUMAN_TODO.md` 9.TKNW2-1. So no generation has run
against the real model yet, and that the provider accepts the strict schema is still unconfirmed.

UI deferred: none.
