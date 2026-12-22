# TADIS10a · Whose lead it is by its time: the judgment

- Mark: free. Requirements: Q41.1615. Print them whole: `node autobuild/steps/tadi-checks.mjs req Q41.1615`

## Outcome

Given the proofs of control over a Page and a lead's own time, one pure function says whether the lead is taken, dropped or held
back; two others say when a chain of proofs goes on, when it breaks, and when a Page is lost.

## Read

- autobuild/SPEC.md: Q41.1615 whole
- `packages/server/test/advertising/leads/attacks/page-time.json`, `page-proof.json`, `cases.ts`

## Owns

- `packages/server/src/advertising/leads/page-time.ts`
- `packages/server/test/advertising/leads/page-time.test.ts`
- `docs/DECISIONS.md` (lines at its end only)

## Do not change

- `packages/server/test/advertising/leads/attacks/`: the frozen attack cases of TADIS02a are the specification. A case this step
  cannot run yet: a line `Moved case: <id> to <later step>: <why>` in the report. A case that is wrong: `STATUS: BLOCKED` with
  the reason.
- `autobuild/` but for your report and a line in `autobuild/FINDINGS.md`; `docs/design/`, `docs/plan/`; `packages/ads*`,
  `advertising/transport/`, `inbox/`, `packages/records/`, `connectors/`, `templates/crm/objects/`, `tools/checks/`; an applied
  migration of another track.

## Interfaces: what it gives and what is settled

- `PageProof` as in the spec: `{ from; signedFrom: string | null; until }`. `judgePageLead({ proofs, at, now, form: { ours,
  reading }, ad })` → `{ verdict: 'take' }`, `{ verdict: 'drop', why: 'clock' | 'before_hold' | 'not_ours' | 'form_not_read' }`
  or `{ verdict: 'hold', why: 'newer_than_proof' | 'ad_unknown' }`. `proofs` has one entry, or two when a connected and a
  managed account of the tenant are on one Page: a time counts as signed when **either** chain covers it.
- In this order: more than 10 minutes after `now`: `clock`. Before every `from`: `before_hold`. Within a `signedFrom` to
  `until`: taken when the form is read (`reading`), else `form_not_read`. After every `until` while a sign-in proof exists:
  `newer_than_proof`. Any other time: only when the form is **ours** and the ad is **ours** is it taken; an own form with an
  unknown ad is held for 7 days from `at` and then dropped; everything else `not_ours`.
- **With `signedFrom` null no time is signed**, whatever `until` says: staff vouched, or an old port did not say. An empty list
  of proofs is a `TypeError`: the caller never judges without a proof.
- `nextChain(state, event)` with `state { chainFrom, chainUntil, missingSince }`: `{ kind: 'proved', at }` goes on, or begins a
  new chain when `chainUntil` is null, lies **more than 48 hours** back, or `missingSince` is set. `{ kind: 'lists', at,
  answers: ('has' | 'lacks' | 'broken')[] }`, one answer per working sign-in of the tenant on that platform: any `has` is a
  proof; **all `lacks`** (and at least one) sets `missingSince` the first time and ends the chain at once, and 60 minutes or
  more after it answers `lost: true`; anything else (one `broken` without a `has`, no sign-in at all) is unclear and changes
  nothing.
- So one person who lost the right never gives the Page up while another sign-in still lists it. Instants are ISO text in UTC,
  compared as times; an older event than the state is ignored. No clock, no database, no import but types.

## Rules that bind this step

- **Free**: only what `main` has on 22 December 2026 (`7cdb2546`). Nothing of TADK, TADH or TADS is imported, queried, copied,
  stubbed or named, not even in a comment: no `@erp/ads`, no file of `advertising/` outside `leads/`, no table `ads_settings`,
  `ads_accounts`, `ads_objects`, `ads_routes`, `ads_due`, `ads_platforms`, no feature key `advertising.*`. A platform is a plain
  string. Write "our id of the account", "the copy of the platform".
- Every function that decides takes `now` as ISO text in UTC. No file below `advertising/` calls `Date.now()` or `new Date()`
  without an argument: after the merge the server core's clock test reads this folder.
- Tenant data through `getTenantDb`, writes through `commitChange` (it wants an audit row and at least one event: ids, codes and
  counts only), records through the record store, ids from `newId()`. An id from outside is looked up in this tenant's rows;
  another tenant's reads as not found. **No value of a lead in any log line, error, event, audit row, alarm or job payload.**
- No call to a platform, no real credential, no deploy, no screen, no browser test, no feature switched on. Use what the
  repository has (builder rule 14): this brief names it; the report line `Rule 14:` says what was used or looked for.
- A choice of yours: one line `- TADIS10a: …` at the end of docs/DECISIONS.md under "## Final build, track TADI" (add the
  heading once), appended in one command. About 770 lines without tests are the aim; much more with a clean cut: report the cut,
  never drop a rule.

## Done when

- every row of `page-time.json` gives its verdict
- the attack cases of this step, among them the two sign-ins of which one still proves the Page
- 5,000 generated histories (seeded) against a slow reference in the test, written from the sentences of the spec minute by
  minute: a lead of a time in which nobody signed in is never taken without an own form and an own ad; order of equal events
  does not matter
- these pass: `pnpm test packages/server/test/advertising/leads/page-time.test.ts`
- `node autobuild/steps/tadi-checks.mjs free`, `node autobuild/steps/tadi-checks.mjs attacks TADIS10a`, `node
  autobuild/steps/tadi-checks.mjs scope TADIS10a` pass (each case of this step is called as `leadAttack('<id>')`, this literal
  form)
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0
- the full verify, **by the place you work in** (`git rev-parse --show-toplevel`). Below `/home/user/wt/` another step is built
  beside yours: do **not** run `pnpm verify`; leave your work uncommitted, write the line `Verify: joined run follows`, and the
  track session runs it once for the batch and puts its line in. In the main checkout: last and alone; first look that no other
  agent's tests run (`pgrep -af "[v]itest|[v]erify.mjs"`; wait until they ended), then `mkdir -p .tmp; nohup sh -c 'S=$(date
  +%s); pnpm verify; echo "exit $? after $(($(date +%s)-S)) s"' > .tmp/verify-TADIS10a.log 2>&1 &`. It takes 20 to 25 minutes,
  sometimes 32; wait in calls of under ten minutes and do not end your turn. The report gets the line `Verify: exit 0 (<seconds>
  s)` only when the log says so. A change of code after it: run it again. A red test outside this track: run it alone, write it
  into `autobuild/FINDINGS.md` (id `TADI-F<n>`), run again; a step never closes on a red run
- the report (`autobuild/reports/TADIS10a.md`) also has `Rule 14:`, `Provides:`, each at the start of a line with its text on
  that line or below it (`Provides:` = exported names with signatures), and under `Deviations:` every changed file that "Owns"
  does not name; see that `node autobuild/steps/tadi-checks.mjs report TADIS10a 'Rule 14:' 'Provides:'` finds nothing missing
  but the line `Verify:`

## Out of scope

- Reading lists, routes, rows, `giveUpPage` (TADIS09a); the order of checks around an answer (TADIS10c).

## Review

Check against the sentences of Q41.1615 and the frozen cases, not only the code against its test. The four late repairs nobody
re-read are in this file: only an unbroken chain of sign-in proofs counts; a gap is more than 48 hours, a complete round of
lists without the Page, or staff alone; outside the chain only an own form with an own ad; and giving up needs every sign-in,
twice, 60 minutes apart.

By an agent that did not see the work. **This wins over your prompt and over rule 4 for reviewers: do not run `pnpm verify`.**
Run this step's commands and the three phases of `tools/verify.mjs`. When you changed code, your report names every changed file
under `Changed after the full run:`; the next step's full run covers them.
