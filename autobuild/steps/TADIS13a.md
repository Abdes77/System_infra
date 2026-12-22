# TADIS13a · The open route

- Mark: after TADS. Requirements: Q41.1630, Q41.1631, Q41.1632. Print them whole: `node autobuild/steps/tadi-checks.mjs req
  Q41.1630 Q41.1631 Q41.1632`

## Outcome

Meta and Google can ring: a proven notification makes the read of that Page or form due at once, and says nothing to anybody who
only tries.

## Read

- autobuild/SPEC.md: Q41.1611 point 1, Q41.1630 to Q41.1632, Q41.1641
- `packages/server/src/routes/schedule-hooks.ts` (the pattern, whole), `routes/index.ts`, `middleware/route-limiter.ts` lines
  150 to 200; docs/HOWTO.md, "Put the route limiter in front of a new open route"
- `oauthClient` in `packages/server/src/connectors/oauth/flow.ts`; `leadHook` in the binding's wire
- `packages/server/test/advertising/leads/attacks/bells.json`; `packages/server/test/schedule/calendly-hook.test.ts`

## Owns

- `packages/server/src/routes/advertising-hooks.ts`
- `packages/server/src/routes/index.ts`
- `packages/server/src/middleware/route-limiter.ts`
- `packages/server/src/advertising/leads/bells.ts`
- `packages/server/test/advertising/leads/hooks.test.ts`
- `packages/server/test/request-path/route-limiter.test.ts`
- `.env.example`
- `docs/DECISIONS.md` (lines at its end only)

## Do not change

- `packages/server/test/advertising/leads/attacks/`: the frozen attack cases of TADIS02a are the specification. A case this step
  cannot run yet: a line `Moved case: <id> to <later step>: <why>` in the report. A case that is wrong: `STATUS: BLOCKED` with
  the reason.
- `autobuild/` but for your report and a line in `autobuild/FINDINGS.md`; `docs/design/`, `docs/plan/`; `packages/ads*`,
  `advertising/transport/`, `inbox/`, `packages/records/`, `connectors/`, `templates/crm/objects/`, `tools/checks/`; an applied
  migration of another track.

## Interfaces: what it gives and what is settled

- `POST /api/advertising/hooks/meta`, `POST /api/advertising/hooks/google/:key`, `GET /api/advertising/hooks/meta`; any other
  platform or method `404`. Body at most 262,144 bytes, read as bytes, else `413`. Limit `/api/advertising/hooks/*`, 600 in 60
  seconds.
- The challenge: `hub.mode=subscribe`, `hub.verify_token` equal to `ADS_META_HOOK_TOKEN` in constant time, `hub.challenge` of 1
  to 200 characters `[A-Za-z0-9_-]`: `200`, the challenge as `text/plain`; else, or without the variable, `404`. **The app
  starts without the variable.** The token is in no log.
- **Proof before the database.** Meta: `leadHook.verify` over the raw bytes with the secret of `oauthClient` for the connector
  `meta_ads`; false: `401` and no query made (count them). Google: the key of the address hashed, `ads_route_find('google',
  'hook', hash)`, the form of that tenant and account with this `hook_hash`, its key from `hook_box`; an unknown address runs
  the same check with a fixed dummy key: the same `401`, the same body, the same work. The `form_id` in Google's body is not
  believed. A missing secret on our side: `503`, never a `4xx`.
- **A bell, nothing more.** For each entry the route `page` gives the tenant; `bells.ts`, in one transaction with that tenant's
  own handle: `belled_at`, `next_at` = now, at Meta the ids into `expected`; `ads_due_put(tenant, 'leads', now)` and one job.
  **No lead, field or id of the body ever reaches a receipt.** Unknown Page, tenant without the feature, tested form: `200`,
  alike from outside. Signed and unreadable: `200`, alarm once an hour. Our fault or more than 10 seconds: `503`.
- More than 60 bells a minute of one tenant are one read a minute. What becomes of expected ids is the read job's
  (`expected.ts`, TADIS11c), which has a clock; here they are only added. Leads off for all: `200`, nothing stored.

## Rules that bind this step

- It needs TADS in `main` and `main` merged here. **This brief was written before that**: read docs/DECISIONS.md, "TADI: names
  that differ from the specs", first; TADIS01 corrects names in these briefs, and the merged code wins over both. A behaviour
  that is missing: `STATUS: BLOCKED` with the exact text, never a stand-in. `now` comes from `adsNow()` only.
- Tenant data through `getTenantDb`, writes through `commitChange` (it wants an audit row and at least one event: ids, codes and
  counts only), records through the record store, ids from `newId()`. An id from outside is looked up in this tenant's rows;
  another tenant's reads as not found. **No value of a lead in any log line, error, event, audit row, alarm or job payload.**
- No call to a platform, no real credential, no deploy, no screen, no browser test, no feature switched on. Use what the
  repository has (builder rule 14): this brief names it; the report line `Rule 14:` says what was used or looked for.
- A choice of yours: one line `- TADIS13a: …` at the end of docs/DECISIONS.md under "## Final build, track TADI" (add the
  heading once), appended in one command. About 770 lines without tests are the aim; much more with a clean cut: report the cut,
  never drop a rule.

## Done when

- `hooks.test.ts`: every line above; no query before the proof; answers and times of a known and an unknown address do not
  differ in body or status; a repeat a year later; 1,000 entries; 262,145 bytes; Google's address of A with the key of B; an
  address that was given back
- the exact list in `route-limiter.test.ts` has the new row; the attack cases of this step
- these pass: `pnpm test packages/server/test/advertising/leads/hooks.test.ts
  packages/server/test/request-path/route-limiter.test.ts`, `pnpm test packages/server/test/request-path`
- `node autobuild/steps/tadi-checks.mjs needs tads`, `node autobuild/steps/tadi-checks.mjs attacks TADIS13a`, `node
  autobuild/steps/tadi-checks.mjs scope TADIS13a` pass (each case of this step is called as `leadAttack('<id>')`, this literal
  form)
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0
- the full verify, **by the place you work in** (`git rev-parse --show-toplevel`). Below `/home/user/wt/` another step is built
  beside yours: do **not** run `pnpm verify`; leave your work uncommitted, write the line `Verify: joined run follows`, and the
  track session runs it once for the batch and puts its line in. In the main checkout: last and alone; first look that no other
  agent's tests run (`pgrep -af "[v]itest|[v]erify.mjs"`; wait until they ended), then `mkdir -p .tmp; nohup sh -c 'S=$(date
  +%s); pnpm verify; echo "exit $? after $(($(date +%s)-S)) s"' > .tmp/verify-TADIS13a.log 2>&1 &`. It takes 20 to 25 minutes,
  sometimes 32; wait in calls of under ten minutes and do not end your turn. The report gets the line `Verify: exit 0 (<seconds>
  s)` only when the log says so. A change of code after it: run it again. A red test outside this track: run it alone, write it
  into `autobuild/FINDINGS.md` (id `TADI-F<n>`), run again; a step never closes on a red run
- the report (`autobuild/reports/TADIS13a.md`) also has `Rule 14:`, `Provides:`, each at the start of a line with its text on
  that line or below it (`Provides:` = exported names with signatures), and under `Deviations:` every changed file that "Owns"
  does not name; see that `node autobuild/steps/tadi-checks.mjs report TADIS13a 'Rule 14:' 'Provides:'` finds nothing missing
  but the line `Verify:`

## Out of scope

- LinkedIn's and TikTok's notifications. Setting the address at Meta (docs/HUMAN_TODO.md, TADIS20).

## Review

**An open route, its proof, which tenant.** You get this brief, the diff and the attack cases, not the builder's report. Read
the files under "Files of this review" too, and compare with `packages/server/src/routes/schedule-hooks.ts`.
What can somebody learn, cause or fill who has no secret; who has the secret of another app; who is a tenant and knows another
tenant's Page id? Compare with Q41.1630 to Q41.1632 and name faults of the text too.

**Files of this review** (`since-review` compares them with what this review saw):

- `packages/server/src/routes/advertising-hooks.ts`
- `packages/server/src/routes/index.ts`
- `packages/server/src/middleware/route-limiter.ts`
- `packages/server/src/advertising/leads/bells.ts`
- `packages/server/src/advertising/leads/expected.ts`
- `packages/server/src/advertising/leads/form-steps.ts`
- `packages/server/src/advertising/leads/forms.ts`
- `packages/server/src/advertising/leads/scopes.ts`

This step is on the Fable list of autobuild/PLAN_NOTES.md. The review report has the line `Reviewed on: <fable or opus>`, the
model you really run on. Not Fable: you also add one line at the end of autobuild/FABLE_OWED.md, `| TADI | TADIS13a | second
look at the open route (independent review done on Opus at high) | git log --oneline --grep '^TADIS13a'; the files named in its
brief |`.

By an agent that did not see the work. **This wins over your prompt and over rule 4 for reviewers: do not run `pnpm verify`.**
Run this step's commands and the three phases of `tools/verify.mjs`. When you changed code, your report names every changed file
under `Changed after the full run:`; the next step's full run covers them.
