# Plan review of track TOBX

`autobuild/plan.json` supersedes the step outline of `autobuild/SPEC.md` (round 1, 17 December
2026). Both now name six steps, KX1 as `pnpm test packages/server/test/health`, the HOWTO in
the documents step, and models haiku, sonnet and opus (no fable).

Answers to the warnings of `node autobuild/ab.mjs validate`:

- **No step of kind "harden".** The track is three small additions to the request path. The
  security judgment sits in the reviews: TOBXS02 and TOBXS04 have the independent reviews. The
  K1 case of TOBXS04 proves the readiness answer holds nothing of a tenant. A separate harden
  pass would re-read the same few hundred lines.
- **The last step is "docs", not "accept".** The owner asked for the documents step last
  (17 December 2026). TOBXS05 (accept) measures every KPI: K1, KX1 and the browser suite.
  TOBXS06 only writes documents, with all code protected. It depends on TOBXS01 to TOBXS04 only,
  so it also runs when TOBXS05 is blocked, and then writes "not measured (TOBXS05 blocked)".

Independent reviews (`docs/REQUIREMENTS.md` section 12):
- **TOBXS02.** Its opus-high step review (a fresh agent that did not see the work) is the
  independent review of the limiter. The limiter sits in front of every tenant's open routes,
  and on the provider prefixes it shares one count per address across tenants.
- **TOBXS04.** Its opus-high step review is the independent review of the new open route: it
  reads no tenant row, shows codes only to the `CRON_SECRET` holder, and K1 covers it.
- **The track session's own checks.** If the review commit of TOBXS02 changes anything under
  `packages/server/src`, the track session runs one more fresh opus-high review of that commit.
  The track session writes the `FABLE_OWED` lines (TOBXS01, TOBXS02, TOBXS04).
- **TOBXS05.** Its rescue choice is block or replan, never retry. The brief says what a later
  attempt may do: no new `accept:run`, and one run of a failed browser spec alone.

Corrections to the spec's paths and commands (the requirement is unchanged):
- **TOBXS01.** The spec's `pnpm test packages/server/test/adapters` is narrowed to the new
  `test/adapters/scrub.test.ts`, plus the F-12 tests (`packages/server/test/security/F-12-scrub.test.ts`,
  `packages/server-admin/test/security/F-12-reporter.test.ts`) and the TOBS01 envelope test.
- **Readiness.** It is split in two steps (TOBXS03 rules, TOBXS04 route), so the ids run to
  TOBXS06.
- **KX1.** `pnpm test packages/server/test/health` (rules and answers), not one file.
- **The `kpi:k1` suite.** It runs `pnpm kpi:k1`; `--gate` is used in TOBXS04's own check.
- **Frozen contracts.** `node tools/checks/frozen.mjs --reviewed` needs the merge history this
  shallow clone lacks. TOBXS05 uses `frozen.mjs` and a three-dot diff of the frozen contracts
  against `origin/main` instead.
- **The widget limit.** It covers `session` (20 a minute) and `config` (60 a minute) only, the
  source's `EDGE_LIMITS`, not the whole `/api/inbox/widget/*`.
- **The long-opaque rule.** The source's `LONG_OPAQUE` is narrowed so that hex strings, pnpm
  store paths and hashed chunk names stay readable (F-12).

## Plan review, round 1 (17 December 2026)

Three read-only critics in parallel, all on `opus` at `high` (the completeness and architecture
critic would have run on `fable`; owed, see below): completeness and architecture (11 findings,
3 MUST), step design (15 findings, 4 MUST), model, effort and cost (9 findings, 2 MUST). The
planning agent applied every finding except one, rejected by the track session: raising
`verify_timeout_s` above 900 (the owner forbids raising any limit; track TVSP brings `pnpm verify`
under its limit, and `main` is merged before the first verify gate). Main changes: `-uall` in every
owned-files check; three-dot diffs against a verified `origin/main` in acceptance; a route check
with a stub gather (KX1 at the route) in TOBXS04 and TOBXS05; reviews read from `state.json`; the
limiter on the widget's `session` and `config` only, the source's `clientIp` ported, the
`/api/hooks/*` count keyed by hostname; deadlines around the readiness gather; recent failures
only, `staff` queue left out; codes only for the `CRON_SECRET` holder; narrowed long-opaque rule
with stack-path cases; models adjusted (TOBXS02 builder opus/high, TOBXS03 sonnet/medium with
opus/medium review, TOBXS05 haiku/medium, TOBXS06 review opus/medium). `plan.json` `models` is
`haiku, sonnet, opus`, so no retry can reach `fable`. One round was enough: the planner ran every
new check against today's code and a prototype.

Fable owed: the completeness critic of this plan (run on Opus), and second looks at the reviews of
TOBXS01, TOBXS02 and TOBXS04; the track session writes these lines at closing.
