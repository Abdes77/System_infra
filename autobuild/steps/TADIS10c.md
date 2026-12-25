# TADIS10c · Whose lead it is

- Mark: after TADS. Requirements: Q41.1615, Q41.1622, Q41.1623. Print them whole: `node autobuild/steps/tadi-checks.mjs req
  Q41.1615 Q41.1622 Q41.1623`

## Outcome

One function stands between a platform's answer and our database: a lead is stored only when this tenant held the Page or
account when it was sent and when it was answered, and the form is its own or confirmed.

## Read

- autobuild/SPEC.md: Q41.1601, Q41.1615 whole, Q41.1622, Q41.1623
- `packages/server/src/advertising/leads/{page-time,page-proof,forms,scopes,receipts,reads,rules}.ts`
- `readWire` in `packages/server/src/advertising/core/send.ts`; `core/owned.ts`; `mirrorOf`
- `packages/server/test/advertising/leads/attacks/{moves,page-proof,answers}.json`,
  `packages/server/test/advertising/sim/leads.ts`

## Owns

- `packages/server/src/advertising/leads/accept.ts`
- `packages/server/test/advertising/leads/accept.test.ts`
- `docs/DECISIONS.md` (lines at its end only)

## Do not change

- `packages/server/test/advertising/leads/attacks/`: the frozen attack cases of TADIS02a are the specification. A case this step
  cannot run yet: a line `Moved case: <id> to <later step>: <why>` in the report. A case that is wrong: `STATUS: BLOCKED` with
  the reason.
- `autobuild/` but for your report and a line in `autobuild/FINDINGS.md`; `docs/design/`, `docs/plan/`; `packages/ads*`,
  `advertising/transport/`, `inbox/`, `packages/records/`, `connectors/`, `templates/crm/objects/`, `tools/checks/`; an applied
  migration of another track.

## Interfaces: what it gives and what is settled

- `askLeads(env, read, now)` sends one request with `readWire` (at Meta with this Page's token) and hands the answer to
  `acceptLeads`, which stores; it answers `{ kind: 'stored', nextCursor, held, wantsNewerProof } | { kind: 'stale' |
  'route_gone' | 'no_proof' } | { kind: 'not_sent' | 'error' | 'lost', … }`, and the caller (TADIS11b) only loops. `now` is the
  real time, by which leads are judged; at LinkedIn the wire gets the end of the asked range as its `now` instead (TADIS11b).
  **No other code stores a receipt**; a test reads all imports of `storePage`.
- `acceptLeads`, **after the answer has arrived and before anything is stored**: 1 `ads_route_since` for the route `page` (Meta)
  or `account` (the others): null, or another instant than `hold_since` of the read: the whole answer is dropped and the read
  ends. A check before the request alone is not enough: the route can change hands while it waits. 2 The account is this
  tenant's own row and active or closing. 3 At a Page of a connected account first `notePageAnswer`, in its own transaction,
  then `proofsOf`; without the first the chain of a connected Page would end after 48 hours; none: answer and cursor dropped,
  `last_complete_at` stays, again after 15 minutes. For a managed account it is asked before the first request too, so that a
  Page without proof costs none. **With `signedFrom` null only our own forms are asked for at all.**
- Then for each lead: `formId` is the form asked for (else not stored, alarm `lead_foreign`, the page counts as failed); read by
  account, a form unknown or not confirmed: not stored, the form gets its row; at a Page `judgePageLead`; elsewhere `at` before
  `held_from` not taken, more than 10 minutes ahead `refused`, `clock`. A code the column cannot hold refuses the whole page
  (`storePage` writes it as given): give codes of your own in `a-z0-9_`, never a class of a wire. **`held_from` is the instant
  step 1 gave, never the time we first saw a form.**
- Held back: the earliest `at` into `held_back_at` in the transaction that moves the cursor; the structure read of the server
  core is made due for an unknown ad, at most once an hour (`structure_asked_at`); the result says whether a newer proof is
  wanted. `not_taken` counts a lead only when its `at` is not before the `last_complete_at` this read began from: reads overlap
  by hours, and staff would see a false number.
- No value of a lead, a bell or an address chooses a tenant, an account, a record type, a role or a record id. The proof call
  can send a request: outside every transaction.

## Rules that bind this step

- It needs TADS in `main` and `main` merged here. **This brief was written before that**: read docs/DECISIONS.md, "TADI: names
  that differ from the specs", first; TADIS01 corrects names in these briefs, and the merged code wins over both. A behaviour
  that is missing: `STATUS: BLOCKED` with the exact text, never a stand-in. `now` comes from `adsNow()` only.
- Tenant data through `getTenantDb`, writes through `commitChange` (it wants an audit row and at least one event: ids, codes and
  counts only), records through the record store, ids from `newId()`. An id from outside is looked up in this tenant's rows;
  another tenant's reads as not found. **No value of a lead in any log line, error, event, audit row, alarm or job payload.**
- No call to a platform, no real credential, no deploy, no screen, no browser test, no feature switched on. Use what the
  repository has (builder rule 14): this brief names it; the report line `Rule 14:` says what was used or looked for.
- A choice of yours: one line `- TADIS10c: …` at the end of docs/DECISIONS.md under "## Final build, track TADI" (add the
  heading once), appended in one command. About 770 lines without tests are the aim; much more with a clean cut: report the cut,
  never drop a rule.

## Done when

- each of the five points of Q41.1622 and the six rules of Q41.1615 has a test that fails when its line is taken out (say in the
  report how it was tried)
- every attack case of this step
- the route or the proof changes between request and answer, and between two pages of one read: nothing is stored
- a connected Page read every 5 minutes for 60 hours keeps one chain
- these pass: `pnpm test packages/server/test/advertising/leads/accept.test.ts`
- `node autobuild/steps/tadi-checks.mjs needs tads`, `node autobuild/steps/tadi-checks.mjs attacks TADIS10c`, `node
  autobuild/steps/tadi-checks.mjs scope TADIS10c` pass (each case of this step is called as `leadAttack('<id>')`, this literal
  form)
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0
- **last and alone**, the full verify: first look that no other agent's tests run (`pgrep -af "[v]itest|[v]erify.mjs"`; wait
  until they ended), then `mkdir -p .tmp; nohup sh -c 'S=$(date +%s); pnpm verify; echo "exit $? after $(($(date +%s)-S)) s"' >
  .tmp/verify-TADIS10c.log 2>&1 &`. It takes 20 to 25 minutes, sometimes 32; wait in calls of under ten minutes and do not end
  your turn. The report gets the line `Verify: exit 0 (<seconds> s)` only when the log says so. A change of code after it: run
  it again. A red test outside this track: run it alone, write it into `autobuild/FINDINGS.md` (id `TADI-F<n>`), run again; a
  step never closes on a red run
- the report (`autobuild/reports/TADIS10c.md`) also has `Rule 14:`, `Provides:`, each at the start of a line with its text on
  that line or below it (`Provides:` = exported names with signatures), and under `Deviations:` every changed file that "Owns"
  does not name; see that `node autobuild/steps/tadi-checks.mjs report TADIS10c 'Rule 14:' 'Provides:'` finds nothing missing
  but the line `Verify:`

## Out of scope

- When to read, the loop, retries (TADIS11b). TADM's port (TADIS10d): the tests use one of their own.

## Review

**Which tenant, by what proof.** You get this brief, the diff and the attack cases, not the builder's report. The files under
"Files of this review" decide the same question; of a file TADS wrote read only this track's diff (`git log --format=%h --grep
'^TADIS' -- <file>`).
Check them **against the sentences of Q41.1604, Q41.1612 to Q41.1615 and Q41.1622 and the frozen attack cases**, not only the
code against its tests. The spec's last repairs of the Page proof were re-read by nobody; judge the text too, and write a fault
of the spec into your report: (1) only an unbroken chain of sign-in proofs counts, so a later sign-in never proves the time
before it; (2) a gap is more than 48 hours without a proof, a complete round of lists without the Page, or a time in which only
staff vouched; (3) outside the chain a lead is taken only from the tenant's own form with the tenant's own ad, for connected
accounts too; (4) `giveUpPage` ends the hold, gives the form routes back and clears the Page in every account of the tenant. And
the change of 22 December 2026: with several sign-ins the Page is given up only when **every** working connection gave a
complete list and none had it, twice, 60 minutes apart; one tenant with two sign-ins of which one lost the right keeps the Page.
Then write six histories of your own with two tenants and one Page and run them.

**Files of this review** (`since-review` compares them with what this review saw):

- `packages/server/src/advertising/leads/accept.ts`
- `packages/server/src/advertising/leads/page-time.ts`
- `packages/server/src/advertising/leads/page-proof.ts`
- `packages/server/src/advertising/leads/give-up-page.ts`
- `packages/server/src/advertising/leads/*form*.ts`
- `packages/server/src/advertising/leads/scopes.ts`
- `packages/server/src/advertising/leads/match-routes.ts`
- `packages/server/src/advertising/leads/closing.ts`
- `packages/server/src/advertising/leads/sweep.ts`
- `packages/server/src/advertising/leads/receipts.ts`
- `packages/server/src/advertising/leads/reads.ts`
- `packages/server/src/advertising/accounts/*.ts`
- `packages/server/src/origins/keep.ts`
- `packages/server-admin/src/procedures/tenants.ts`
- `packages/db/migrations/platform/4153_ads_leads.sql`

This step is on the Fable list of autobuild/PLAN_NOTES.md. The review report has the line `Reviewed on: <fable or opus>`, the
model you really run on. Not Fable: you also add one line at the end of autobuild/FABLE_OWED.md, `| TADI | TADIS10c | second
look at whose lead it is (independent review done on Opus at high) | git log --oneline --grep '^TADIS10c'; the files named in
its brief |`.

By an agent that did not see the work. **This wins over your prompt and over rule 4 for reviewers: do not run `pnpm verify`.**
Run this step's commands and the three phases of `tools/verify.mjs`. When you changed code, your report names every changed file
under `Changed after the full run:`; the next step's full run covers them.
