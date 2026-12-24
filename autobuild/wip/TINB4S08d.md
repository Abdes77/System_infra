# TINB4S08d: work in progress, paused by the coordinator (24 December 2026)

Saved as `autobuild/wip/TINB4S08d.patch` (whole step, tests and documents; made against the commit named in `autobuild/PAUSED.md`).

Not finished: the last checks, the full verify and the report are missing. Nothing is committed. `autobuild/reports/TINB4S08d.md` does not exist.

## Built (outcomes 1 to 8)
- Migration `3635_inbox_lead_unconfirmed.sql` and schema line: `inbox_lead_assessments.unconfirmed` (jsonb, field ids: `fields`, `pending`). Applied to erp_dev and erp_test.
- New `packages/server/src/inbox/leads/unconfirmed.ts` (marks, `unconfirmedFields`) and `leads/same.ts` (`same`, `isEmpty`, moved out of `merge.ts`).
- `leads/write.ts`, `job.ts`: facts stay, marked; order of trust; open `conversation_key` suggestions without a shared key go with the keys.
- `leads/merge.ts`: carries no fact but an unconfirmed name, with its mark; a marked value of the kept lead gives way to an unmarked one.
- `ingest.ts`: name marked and confirmed. `ai/reply/generate.ts`: no marked phone, email or name for the booking tools; `leadKeys` keeps the writer's own address.
- `leads/api.ts` and contract: `unconfirmed`. `leads.ts`, `stage.ts`, `email/{poll,sender-proof}.ts` and contract: `senderProven`, null where the provider is not believed (`senderProof`).
- `docs/ARCHITECTURE.md`, `docs/DECISIONS.md` (10 lines), `docs/KPI_LOG.md` (KINB1 row), `autobuild/FINDINGS.md` (S08c-4 closed by TINB4S08d).
- New `packages/server/test/inbox/leads/unconfirmed-facts.test.ts`, 31 tests.

## Checks run
- `unconfirmed-facts.test.ts`: 31 passed, 8.1 s alone in the last timed run (7.2 to 10.0 s; limit 10 s). 26 guards taken out one at a time: 25 turned it red (3 only after I added or changed a test); "outbound told" did not, the isolation test covers it.
- On the present code: `inbox/leads`, `inbox/ai`, `schedule`, `isolation`, `procedures/inbox-leads`: 4,676 passed. `procedures/inbox.test.ts`, `sender-proof.test.ts`: passed before the last changes to `unconfirmed.ts` and `same.ts`, not since.
- `--only lint`, `--only check`: exit 0. `--only typecheck`: exit 0 early on; since then only `tsc` in `packages/server`, clean.
- KINB1, before / after in turn: p95 3669, 3874, 3894 / 3755, 3698, 3960 ms; ingest p50 69, 73, 75 / 68, 74, 77 ms.
- KINB10 97.1 %; KINB11 0 member values overwritten. KINB14: started, no result seen.

## Not run
KINB14, `pnpm kpi:k1 --gate`, the plan's third check as a whole, typecheck of all packages on the final tree, full `pnpm verify`. I was about to run K1, then these, then write the report.

## Deviations for the report
- `procedures/inbox-leads.test.ts` is not named in the brief: `unconfirmed: []` added to two whole comparisons.
- `forged-sender.test.ts`: "gives back what they gave…" (phone stays) and "the lead of V is %s…" (side `merged`: facts stay); both titles changed.
- TUI17's isolation case expected false for an outbound message; it is null by the brief.
- An unproven email no longer replaces an identity's `display_name`.

## Open doubts
- Names the ingest took from unproven emails before 3635 have no mark.
- A tenant's own workflow can send email to an address field of a record; I did not follow that reader.
- The test file is near its 10 s under load.

## State of the tree
No edit is half done; all guards taken out for the trial were put back. `autobuild/state.json` was changed before I started. Scratch copies `before` and `after` may still be in the scratchpad.
