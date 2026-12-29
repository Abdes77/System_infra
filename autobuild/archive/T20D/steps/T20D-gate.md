# Track T20D: how a step proves itself, and the rules every step shares

Read by every builder and reviewer of the track beside the step's brief. Where this file or a brief differs from
`autobuild/SPEC.md` or `docs/design/part-20.md`, this file and the brief win: the track session decided it after an
independent threat reading of the code (24 December 2026).

## Words and rules of the track

A *link* is a row of `tenant.portal_links`; its *link role* is the portal role it is viewed with; its *creator* is the
member in `created_by`; a *link request* is a request under `/api/rpc/` of a portal host that carries the header
`x-portal-link`, whatever its value and whatever cookie it also carries.

A link opens only while **all** of this holds, judged afresh on every link request:

1. the portal is on, read with the link's row and never from a cache; the features `portal` and `portal.links` are on (for
   every procedure, not only `portal.linkOpen`) and the tenant is served: these come from the gate's runtime, which may be
   30 s old in each process;
2. the row exists in this tenant by `(tenant_id, token_hash)`, is not revoked and `expires_at > now()`;
3. the role is a live portal role and allows `read` on the linked type, which is still published;
4. the creator, by the member roles held **now**, still covers the role and holds `export` on the linked type;
5. the page is live, kept by the portal resolution for that role, and has the `id` parameter `param_name`;
6. the linked record is read through the link's own policy: it exists, is not deleted, and the role's rule admits it.

Anything else is one and the same `404 NOT_FOUND` with the same body. A ground of 1 and 3 to 6 that returns opens the
link again until it expires; a revoked or expired link never opens again. Ended for good (revoked): by its creator or a
holder of `manageMembers`, when its creator is removed from the workspace. Switching the portal or the feature off ends no
link: none opens meanwhile, and the list says `suspended`.

What a link shows: the linked record; of another type only what is tied to that record, and of a type with anything the
code cannot prove tied, nothing. An answer for a link names no member. Its configuration holds what a list allows and
nothing else (T20DS04d); until that step `portal.config` answers no link.

The token (43 characters of base64url) is a secret. It is in the answer of `portalLinks.create` once, behind `#` in the
address `https://<portal host>/l#<token>` (so no server ever gets it in a request line), and in the request header:
in no log, audit row, event, error, report, trace, metric or cache key.

## What the gate runs

`pnpm verify` takes up to 2,800 s on this container against the gate's 1,000 s, so the gate of a build step does not
run it (`autobuild/COORDINATION.md` section 7, `autobuild/CHAIN_C.md` difference 8). It runs the step's own checks,
`node tools/verify.mjs --only typecheck`, `--only lint` and `--only check`, and requires your report line of one full
run. All its parts are a gate in T20DS06 only.

## Speed

- Independent, may run side by side: the three `node tools/verify.mjs --only …` commands.
- Alone in the container, nothing beside them: every database suite (`pnpm test` of `packages/db`, `packages/server`,
  `packages/server-admin`, `packages/permissions/test/matrix`, `packages/config/test/server`), every `pnpm kpi:*`, and
  the full `pnpm verify`.
- While you work run the narrowest test file. Run a KPI once, when the work is finished. Repeat a run only after a change
  it covers, or to tell a fault of yours from one outside the track.

## The full `pnpm verify` (T20DS01 to T20DS05: once, last)

1. The test files you added or changed pass, and so do the step's `pnpm kpi:*`, `pnpm db:migrate` and `pnpm check:*` commands. The
   wide `pnpm test` and `pnpm test:contract` lines under "Done when" and the three `--only` commands are proven by the full
   verify itself (it runs the same files and stages) and again by the gate: do not run them separately first. This replaces
   builder rule 7 on that point. The rest of the report is written. Stop everything you started. Run
   `pg_ctlcluster 16 main start`.
2. `mkdir -p .tmp && (setsid nohup bash -c 'pnpm verify; echo "VERIFY EXIT $? in $SECONDS s"' > .tmp/<step id>-verify.log 2>&1 &)`
3. Wait in calls under ten minutes until the log holds `VERIFY EXIT`; change no file meanwhile:
   `timeout 580 bash -c 'until grep -q "VERIFY EXIT" .tmp/<step id>-verify.log; do sleep 10; done'; tail -5 .tmp/<step id>-verify.log`
4. Exit 0: write `Verify: exit 0 in <s> s` at the start of a line of the report. That is its last change.

Red: the line is never written. Name what failed in a line `Finding: T20D-F<n>: <file>, <test>: <what it was>` (next free
`<n>`: `grep -rhoE 'T20D-F[0-9]+' autobuild/reports | sort -u`). Repair a fault of your own change and run again. A test
outside the track that passes alone (`pnpm test <file>`): do not touch it, and run the full verify once more. The same
outside test red twice: `STATUS: BLOCKED` with its name and output. Time is never a reason: the full run you start has no
limit, and the direct commands `pnpm kpi:k1 --gate` and `pnpm kpi:k2 --gate` of these gates run to their end.

Never raise a limit, add a retry, a skip or a timeout, or loosen a test.

**Reviewers.** For this track this paragraph replaces rule 4 of your reviewer rules and the verify sentence of your prompt.
Read the diff first. Without a change to code, tests or tools you run neither the full verify nor a KPI
command: the builder's run holds and the gate measures again. After such a change run the tests it touches, then the full
verify as above, and write its line `Verify: exit 0 in <s> s` into the review report: the gate asks for it there when product
files, tests or tools changed after the build. Where the step changed a frozen file, name each one by its
full path in the review report (`frozen:reviewed` reads it).

## Files, decisions, tests

- Change only the paths under "Owns" (`node autobuild/steps/t20d-checks.mjs files <step id>` checks). A defect elsewhere
  that is not this track's is a `Finding:` line; one the step cannot go on without is `STATUS: BLOCKED` with file and
  reason. No git command that writes: the script commits.
- `docs/DECISIONS.md` is 4 MB: never open it whole; `grep -n '^## Final build, track T20D' docs/DECISIONS.md`, then append. It gets `## Final build, track T20D` at its end (the first step makes it). Decisions there are single
  unwrapped lines `- T20D: <choice and why> (<step id>)`: one per decision the brief tells you to record and per choice it
  leaves open, at least one per step. `- CONTRACT` lines stand in that section too.
- A brief that names lines of `docs/design/part-20.md` to correct means those lines: replace what is no longer true, add
  nothing else, and add one row to its section 11 "Corrections".
- No screen, no catalogue text, no browser test, no online step, no new variable, no start-up check, no new suite in
  `tools/accept/suites.json`: the screens are track TUI23's (`autobuild/tracks/part-59.json`).
- `packages/server/src/portal/**` imports nothing of `auth/`, `billing/` or `procedures/`.
- Tests run beside the whole suite (`docs/HOWTO.md`, "Write a test that runs beside the whole suite"): each case far under
  5 s, own tenants per file, purged at the end, `vi.*` stubs undone in a top-level `afterEach`, no real waiting: an expiry
  is reached by writing `expires_at` in the row, limits by a controlled clock (`memoryRateStore({ now })`).
- `portalApp()` and `testApp()` keep a tenant's features and limits 30 s, and `readPortalSettings` as long: write overrides
  before the first request of a new app.
- Name code by symbol: `main` moved these files (T20C) after the briefs were written.
- The quoted test names are the names to use; a file may hold more.
