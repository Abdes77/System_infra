VERDICT: no must findings

Independent review of the whole track (docs/REQUIREMENTS.md section 12), Fable at high, 25 December 2026, at 7a424b3f5, by an agent that did not see the work; reading only, nothing was run. Written down by the orchestrator from its answer.

1. SHOULD (proved by reading, trigger suspected): `firstWhole`, a read on the copy that fails with an error that is no refusal and is not run again (a migration not yet replayed) is the export's error without the database being asked. Deliberate and pinned by `copy-own-error:`. No leak, no wrong figure. Not repaired: TS9C-R8 in autobuild/FINDINGS.md.
2. NICE (suspected): `reporting.status` checks every platform database at once; above about 25 databases it can pass `TENANT_POOL_MAX`. Not repaired: TS9C-R9.

Answers to the questions:
- Hidden data by a two-key total, an export or a CSV file: no. A hidden key is refused before stored rows are looked at; both stores of an export use `exportAccess`; membership, roles and policy are read on the database itself. Not checked: exactness of `toConstraints` and `intersect` (TS9B's code).
- Another tenant: no. A pool per URL, tenant setting per transaction, a handle of another tenant is refused, `readsGivenUp` is per tenant, a reporting handle neither reads nor fills the kept totals and readiness. Not checked: the migrations of the rollup tables.
- A time later than the data, or two builds mixed: no. Not checked: clocks of app and database (TS9C-R3).
- A write through a reporting handle: no.
- `reporting.status`: tells nothing it should not; `jobs.read` is enforced by the gate.
- A file that silently lacks data, or an export that never ends: no. Not checked: a real standby and the job runner end to end.
