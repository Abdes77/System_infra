# TADMS08a · The simulated platforms: accounts and identities

- Mark: after TADS, TADH. All of them must be in `origin/main`, and `main` merged into this branch, before this step starts. Read
  the lines "TADM: names that differ from the specs" in docs/DECISIONS.md first: the merged code wins over this brief.
- Requirements: Q41.1280. Print them in full: `node autobuild/steps/tadm-checks.mjs req Q41.1280`.
- Beside: one at a time of TADMS07, TADMS11b, TADMS12b.

## Outcome

The manager side of the five platforms can be played in a test, with every difference we read in the wires, and it counts what
really exists.

## Read

- autobuild/steps/TADM-contract.md (gate, database, rules of the track, what the plan settled: all of it)
- with `req`: Q41.1280; autobuild/SPEC.md, "What the five wires really do with accounts"
- `packages/server/test/advertising/sim/{world,platform,wire,fates}.ts` (TADS's frame) and one of its platforms
- `packages/server/src/advertising/transport/{fake,accounts}.ts`: what a request must look like to pass the door; the lines of
  TADMS01 on it
- `packages/server/src/advertising/wire.ts`, `WireManager`

## Owns

- `packages/server/test/advertising/managed/sim/`

## Do not change

- `autobuild/` but for your report and `FINDINGS.md`; `docs/design/`, `docs/plan/`; what "Owns" does not name, unless it had to
  change and the report says so (`Also changed:`).

## Interfaces and what is settled

- TADS's simulator is extended, not copied: `startManagerSim({ seed, fates, traits })` beside its `startSim`, one fake for both;
  `startWorld()` of TADS gives the scratch database and the set clock.
- Accounts, markers in names, lists, identities, manager ids. Traits, each switchable: a list that shows a new account up to 20
  hours late or never completes; an empty page with a cursor; Google's `notFound` for 5 minutes; Meta's limit of 5 and an account in
  bad standing; Microsoft's own customer id and `Draft`; LinkedIn's member as manager; an identity that is `granted` before we
  asked, `pending`, withdrawn; a sign-in that lists other Pages.
- Fates per request, by count, operation or seed: answered, refused (each class), lost before, lost after, slow.
- It exposes the truth for tests only: accounts by marker, by tenant, requests sent. No file of a real wire is imported.

## Done when

- one test per trait, on and off, and per fate
- the same seed gives the same requests; a swapped id is refused by the door and not by the simulator
- TADS's simulator tests pass unchanged
- the plan's commands for this step pass: `node autobuild/steps/tadm-checks.mjs needs tads tadh`, `node
  autobuild/steps/tadm-checks.mjs contract`, `node autobuild/steps/tadm-checks.mjs tests
  packages/server/test/advertising/managed/sim packages/server/test/advertising/sim`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tadm-checks.mjs scope TADMS08a`
  exit 0; last, **builder only**, `node autobuild/steps/tadm-checks.mjs save TADMS08a` (the full `pnpm verify`, contract section 1)
  ends with exit 0, and the report has its line `Verify: exit 0 in <s> s` and the lines `Rule 14:`, `Provides:`

## Out of scope

- TikTok's money (TADMS08b).

## Review

By an agent that did not see the work, on Opus at high effort. Compare each trait with the table of the spec. A simulator that is
kinder than the platform makes every later proof worthless. A reviewer does not run the full `pnpm verify` (contract section 1).
