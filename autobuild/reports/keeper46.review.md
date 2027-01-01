# Independent review: the deletion functions of a tenant ask its own database (chain F, 1 January 2027)

**Verdict: SHIP.** Reviewer: an independent Claude session that did not see the work; read only, in two passes. The tests were run by the builder, not by the reviewer.

Scope: migration `tenant/3002_deletion_proof.sql`, `packages/db/src/purge.ts`, `packages/server-admin/src/lifecycle/delete.ts`, `tools/db/prune-test-tenants.mjs`, their tests and documents. Changed frozen file: `docs/contracts/tenancy.md`, clauses §1.7, §2.5, §9.

Found right: the two deletion functions differ from their originals only by the new check; signature, owner, search path and grants are unchanged. Every state other than "closed by a deletion" is refused and no row goes. The check holds its row until the transaction ends, so a reopening and a removal cannot overlap. The migration runs in one transaction, keeps forced row-level security, and works on a fresh database and beside the running release. The mark of a deletion is taken back only where nothing was removed. No test was weakened.

Findings of the first pass, all fixed: the closing now refuses every state it does not end, so a deletion learns it before its first removal; one security test again reaches the function bodies; the runbook names each state; grants are repeated. Of the second pass, fixed: one older test follows the new refusal.

Note for the release: the migration treats rows that are `read_only` at that moment as closed by a deletion; compare them with the deletions under way before it runs.

Scope of the check: it guards against a removal without a closing.
