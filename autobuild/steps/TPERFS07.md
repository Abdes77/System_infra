# TPERFS07 · Documents: what track TPERF repaired

## Outcome

The documents that describe the platform say what is now built: a draft round trip keeps every
field setting, a scoped `orgUnit` read is served through the record index, K4's request latency
is measured against a base commit, and the test-tenant pruning deletes. Added sections and lines
only (`autobuild/CHAIN.md`, rule 4 of "Rules that keep parallel tracks from colliding"): what
other tracks wrote is not rewritten. Every fact comes from the code and from the reports of
TPERFS01 to TPERFS06; describe only what `autobuild/state.json` shows as done, and name a step
that is blocked or skipped as not built, with its reason. A reading that TPERFS06 did not take is
written "not measured", never as a number.

**What to write.**

1. `docs/BUILD_REPORT.md`: a new last section `## Final build, track TPERF`. In it: two or three
   plain sentences on what the four findings were; a table with one row per requirement, each
   row starting `| QPERF.1 |` to `| QPERF.5 |` (what changed, the files, the test or command that
   proves it, the step); a table of the KPIs of `autobuild/SPEC.md` with target, reading and
   verdict, from `autobuild/reports/TPERFS06.md` and `docs/acceptance/k3-scoped.json`,
   `k4-vs-base.json`, `k3-vs-base.json`, `suites.json` (the scoped read before and after, per
   scope and size; K4 p95 of this tree and of `42269c6`, with the cause TPERFS04a found); a line
   starting `Not verified:`; a paragraph starting `For the chain session:` that names the rows of
   `autobuild/FINDINGS.md` this track settles (the three "T12C closing" rows of 11 December 2026
   and the note of 10 December 2026 "from T02B" on closed test tenants) and the rows written
   into `autobuild/FABLE_OWED.md`.
2. `docs/ARCHITECTURE.md`: a new last section `## Speed and data-loss repairs (track TPERF)`
   with four short parts: the field body in the API form and the tests that keep it in step
   with `@erp/config` (`body-members.test.ts`); candidates from a read condition (the exact rule
   from the line `Candidates from the read condition:` of `autobuild/reports/TPERFS02b.md`, and
   that every row still passes the whole read condition and row-level security); the K4
   comparison (`tools/kpi/k4-compare.mjs`, `latencyBy`, the level rule) and what TPERFS04b
   changed, if anything; the deletion of closed test tenants and its guard.
3. `docs/HOWTO.md`: in "Commands", added rows for `pnpm kpi:k3 --scoped [--gate]`,
   `node tools/kpi/k4-compare.mjs --base <commit> [--head <commit>] [--rounds <n>] [--gate]` and
   `pnpm exec tsx tools/db/prune-test-tenants.mjs --all`; after the section "Flag a field
   indexed", a new section `## Make a role scope use the record index` (flag the `orgUnit` field
   `indexed`; which scopes are served; how to check it with the scoped benchmark).
4. `docs/THREAT_MODEL.md`: one added line where track T12C's scopes are described: index entries
   only supply candidates for a scope, the rule that decides when, and the test folder that holds
   it (`packages/records/test/scope-index`).
5. `autobuild/FABLE_OWED.md` (the one file under `autobuild/` this step writes besides its
   report), added rows in the table's form `| TPERF | <step> | <what Fable was to do> | <commits> |`:
   one for `TPERFS03` (the independent review of `docs/REQUIREMENTS.md` section 12 of the
   scoped-read change, done on Opus at high; a Fable second look is owed); one for
   `TPERFS03 (review)` if the line `Changed sensitive files:` of `autobuild/reports/TPERFS03.md`
   is not `none`; one for `TPERFS04b (review)` if that line of `autobuild/reports/TPERFS04b.md`
   is not `none`. The commits: `git log --format=%h --grep='^<step id>'`.
6. `docs/DECISIONS.md`: one line at the end, `- TPERFS07: …`, naming the documents that gained
   lines.
7. The report `autobuild/reports/TPERFS07.md` has, after the usual lines, four lines that start
   `For autobuild/FINDINGS.md:`, one per finding of `autobuild/SPEC.md`: repaired by which step,
   proven by which test or command (or "not repaired", with the reason). The chain session
   copies them; do not edit `autobuild/FINDINGS.md`.

Write for a reader who was not here: full sentences, the terms the code uses, no step-internal
labels without saying what they are. Name only commands that exist in `package.json` or as files.

Builder rule 14 of `autobuild/RULES.md`: nothing is built here.

## Read

- `autobuild/SPEC.md`; `autobuild/state.json`; `autobuild/reports/TPERFS01.md` to `TPERFS06.md`
  and the `.review.md` files beside them; `autobuild/reports/TPERFS04a-cause.json`
- `docs/acceptance/k3-scoped.json`, `k4-vs-base.json`, `k3-vs-base.json`
- `docs/BUILD_REPORT.md`: the section `## Final build, track TK3` (the shape to follow) and the
  last section; `docs/ARCHITECTURE.md`: the last two sections; `docs/HOWTO.md`: "Flag a field
  indexed", "Commands"; `docs/THREAT_MODEL.md`: the lines on scopes (search `orgUnit`)
- `autobuild/FABLE_OWED.md` (the table's head and its last rows)

## Owns

- `docs/BUILD_REPORT.md`, `docs/ARCHITECTURE.md`, `docs/HOWTO.md`, `docs/THREAT_MODEL.md`,
  `docs/DECISIONS.md`, `autobuild/FABLE_OWED.md` (added sections, rows and lines only), the report

## Do not change

- The paths under `protect` for this step in `autobuild/plan.json`: all code and tools, the
  acceptance records, `docs/KPI_LOG.md`, `autobuild/kpi.json`, `autobuild/FINDINGS.md`,
  `autobuild/UI_DEFERRED.md` (no screen was deferred by this track), `docs/HUMAN_TODO.md`
  (nothing is left to the owner), `CLAUDE.md`, `docs/README.md`, frozen contract files.

## Done when

- Since the plan commit no line was removed from `docs/ARCHITECTURE.md`, `docs/HOWTO.md`,
  `docs/THREAT_MODEL.md`, `docs/DECISIONS.md` or `autobuild/FABLE_OWED.md`.
- The last `## ` heading of `docs/BUILD_REPORT.md` is `## Final build, track TPERF`; the section
  has the rows `| QPERF.1 |` to `| QPERF.5 |`, `Not verified:` and `For the chain session:`.
- The last `## ` heading of `docs/ARCHITECTURE.md` is
  `## Speed and data-loss repairs (track TPERF)`, and the section names `body-members.test.ts`,
  `scope-index`, `k4-compare.mjs` and `prune-test-tenants.mjs`.
- `docs/HOWTO.md` has the three command rows and the section
  `## Make a role scope use the record index`.
- `autobuild/FABLE_OWED.md` has a row starting `| TPERF | TPERFS03 |`; `docs/DECISIONS.md` has a
  `- TPERFS07:` line; the report has four lines starting `For autobuild/FINDINGS.md:`.
- `node tools/checks/report.mjs` exits 0 and `pnpm check` exits 0.

## Out of scope

- Code, tests, tools and readings (nothing is measured here); `docs/HUMAN_TODO.md`; the pull
  request text (the track session writes it); any screen (builder rule 16).
