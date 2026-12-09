# Plan review of track T08A

One round, three read-only critics in parallel (8 December 2026):

- Completeness and architecture: fable, high. 4 MUST, 11 SHOULD.
- Step design: opus, high. 3 MUST, 11 SHOULD.
- Model, effort and cost: opus, high. 3 MUST, 7 SHOULD.

The planning agent checked each claim against the code and applied all of them except:

- Tier cap (cost critic, MUST 1): `ab.mjs` has no cap on the build tier, and `fable` must stay in
  `plan.models` for the five Fable reviews. **Standing override for the track session:** any
  build, retry or rescue retry that `ab.mjs next` prints on `fable` is started on `opus` at
  `high` instead (Fable builds nothing, `autobuild/CHAIN.md`). A review try printed on `fable` for
  a step other than T08AS02, T08AS04, T08AS05, T08AS08, T08AS16 and T08AS13 also runs on `opus`
  at `high`.
- Protecting S08's files in the new step T08AS16: not applied. If the leak or isolation tests
  find a real hole, the step repairs it with the test as proof, and its Fable review checks the
  repair.
- Allow list of network-capable dependencies (optional): not applied.
- Moving T08AS04's builder down to sonnet: not applied (quality first).

Main changes: the placeholder rule and the Slack URL (`/services/{{secret:webhookTail}}`); a
test-only connect map in `createTestEgress`; `connections.update` demands secrets again when the
host or the authentication changes; a positive same-origin and base-path check for `http`;
`policyFor` with port 443 only; exact error codes and no-socket assertions in the attack
suites; a wider `egress-only` check; an explicit address-range list; redaction of injected
values only; `self_host` also for workspace domains; a new step T08AS16 (KW2 leak test and K1
cases 2, 3, 10) after T08AS08; the ARCHITECTURE section 10 row in T08AS08; suite limits under
the extras cap; a whole-track review scope for T08AS13; T08AS14 protects the security code.

Result: 16 steps, `node autobuild/ab.mjs validate` valid, 0 errors, 0 warnings.
