# Plan review of track T06B

`node autobuild/ab.mjs validate`: valid, 16 steps (opus/high 9, opus/medium 4, sonnet/high 2,
sonnet/medium 1), no Fable step, one warning, answered here.

- Warning "the last step should be kind accept": the spec orders the documents step (T06BS14)
  after the acceptance run (T06BS13), so the documents can carry the final readings; T06BS14
  changes no code (its protect list holds `packages`, `apps`, `tools`) and its own grep checks
  prove it, so the acceptance readings stay valid.

Fable: no agent runs on Fable (owner, 9 December 2026). Every review the spec gave to Fable, and
the reviews of T06BS06 (sign-in), T06BS09 (a job across tenants) and T06BS11 (hardening), run on
opus at high by an agent that did not see the work; the owed second looks are in
`autobuild/FABLE_OWED.md` (T06B rows, commits filled in at review).

Deviations from the spec's step outline and why: `docs/DECISIONS.md`, section "Final build, track
T06B", lines "T06B plan: ...".
