# Plan review, track T14U

- Warning "the last step should be kind accept": the spec's order puts the documents step T14US09 after
  the acceptance step T14US08 (T14C did the same); T14US09 writes only the HUMAN_TODO and build-report
  sections from T14US08's readings, and its gate runs typecheck, lint, check and requires a full
  `pnpm verify` exit 0 from its builder.
- No step runs on fable (`autobuild/CHAIN.md`, "Fable reviews wait for the owner"); none would have:
  no step changes isolation, sign-in or permissions, so `autobuild/FABLE_OWED.md` gets no line.
- Gates follow `autobuild/CHAIN_C.md` difference 8: every build, test, harden and docs step has
  `skip_verify` and runs its own checks plus `node tools/verify.mjs --only typecheck|lint|check` and
  requires `Verify: exit 0 in <s> s` in the builder's report; the full `pnpm verify` runs in T14US08
  (`pnpm accept:run --only verify,check:selftest --strict`) and at closing.
- The data checks were dry-run against a throw-away stand-in pack (removed): each passes on a correct
  pack and names the value on a wrong one; with `US_PACK` deep-frozen in `PACKS`, the only existing
  test that changes is the shipped-registry test of `test/registry-run.ts`, owned by T14US05.
