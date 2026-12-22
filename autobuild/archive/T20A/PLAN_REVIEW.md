# Plan review of track T20A (portal sign-in and address)

One round (of at most two), 17 December 2026. Three read-only critics in parallel, each reading
`autobuild/PLANNING.md`, the spec, `docs/design/part-20.md`, the plan and the briefs:

- Completeness and architecture: `opus` at `high` (Fable owed: chain B runs without Fable; line in
  `autobuild/FABLE_OWED.md`). 2 MUST, 11 SHOULD.
- Step design: `opus` at `high`. 3 MUST, 10 SHOULD.
- Model, effort and cost: `opus` at `high`. 3 MUST, 7 SHOULD.

All 36 findings were sent to the planning agent and applied (none rejected). The plan grew from
13 to 17 steps (the request-path moves, the local stack, `portalSettings.*` and the contract
export became steps of their own). The main changes:

- `models` is `haiku, sonnet, opus`: no escalation, review try or retry reaches Fable.
- Verify of a dead challenge writes nothing (first read carries the full guard); start and
  verify read `portal_settings` uncached and locked inside `apply`, so switching the portal off
  holds across processes and the 200-per-tenant hourly limit cannot be raced.
- Usage is counted after the portal gate; every portal event payload holds ids only.
- One `portalApp(deps?)` shape (`{ fetch, as(session | null, host) }`); the 800 ms floor is a
  dependency, off by default in test helpers, with one real-clock case.
- The deploy-build scan keeps `better-auth` and `server/src/{auth,billing,procedures}` out of the
  portal function on every verify; the portal reads runtime limits without subscription seats.
- K4 and the browser suite run as gate checks early (T20AS01, T20AS06), not first in acceptance;
  the acceptance suites run once, in the gate of T20AS16; K5 to K7 are compared with the start.
- One exported `likePattern` instead of a third copy.

Validator: valid, 17 steps, no errors. Its one warning ("the last step should be kind accept")
is deliberate: the documents step (T20AS17) writes the readings of the acceptance step, so it
comes after it, as in TRST1.

The briefs are re-checked against main once TVSP (verify speed) has merged into this branch and
before `init`, because TVSP rewrites `test/isolation/world.ts`, `vitest.config.ts` and
`tools/verify.mjs`, and because the plan's checks diff against the plan commit.
