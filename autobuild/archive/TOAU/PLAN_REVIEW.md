# Plan review of track TOAU

Two rounds, 17 December 2026. Every critic ran read-only on `opus` at `high` (Fable reviews wait
for the owner; the completeness critic owes a Fable line in `autobuild/FABLE_OWED.md`).

## Round 1: three critics

- **Completeness and architecture** (14 findings).
  - MUSTs: `models` held `fable`, so the retry ladder could reach it. The refresh lease failed on
    a connection with no `integration_oauth` row.
  - The state was not bound to the starting browser (RFC 6749 §10.12); this was decided in the
    plan, see below.
  - Also raised: one feature rule; refused refreshes kept calling the vendor; the gate-redaction
    wording; token parsing limits; refresh write volume and CONFLICT on the connection version;
    exports for TSCH2; the custom-domain redirect; the `platformAppHost()` form.
- **Step design** (15 findings).
  - MUSTs: the lease gap; SPEC.md's step outline contradicted the plan; a test waited out a real
    10 s timeout.
  - Also raised: protect lists; vague isolation-job entry; a weak attack-case count; TOAUS09 too
    big; TOAUS12 `depends_on`; weak documentation greps; TOAUS10 checks passing without a review;
    an import cycle at revoke.
- **Model, effort and cost** (9 findings).
  - MUSTs: TOAUS02's review was not independent; start was built on sonnet; the consent decision
    was left to the last reviewer.
  - Also raised: TOAUS07's review independent; long suites out of builders' Done when; the
    mutation pass done by a script; TOAUS11 on sonnet.

Applied: all, except two.

- Per-connection client credentials: the spec puts a tenant's own OAuth app out of scope. It is
  recorded instead as a THREAT_MODEL row and a DECISIONS line in TOAUS09, left for TINT2.
- TOAUS01 on sonnet: it stays on opus/high, because the migration is critical to isolation.

Decision taken in the plan: a two-hop callback binds the flow to the starter's signed-in session.

1. The app-host callback peeks the state without consuming it.
2. It forwards to `https://<tenant host>/api/connections/oauth/finish`.
3. Finish requires the starter's session, the grant, an active workspace and the feature before
   it takes the state and exchanges the code.

## Round 2: one critic on the changed design

10 findings, all applied:

- MUSTs: peek must return the sealed box; peek and take must answer only for active tenants.
- The other eight:
  - feature answers of start;
  - the runtime read fresh at finish;
  - state-row cleanup in tests;
  - lease only for an existing connection, with one lock order;
  - `oauth_not_connected` checked before the lease;
  - features passed into the refresh;
  - a valid token served despite a recorded failure;
  - stale names in the documents.

Added by the orchestrator: `Referrer-Policy: no-referrer` and `Cache-Control: no-store` on both
hops, and no logging of the query string.

Final `node autobuild/ab.mjs validate`: valid, 12 steps, 0 errors, 0 warnings.
