# TADIS09a · The proof of a Page, and giving it up

- Mark: after TADS. Requirements: Q41.1615, Q41.1613. Print them whole: `node autobuild/steps/tadi-checks.mjs req Q41.1615
  Q41.1613`

## Outcome

For every Page the server can say with what proof and since when this tenant controls it, and one function ends the hold
everywhere when it does not.

## Read

- autobuild/SPEC.md: Q41.1604, Q41.1613 (last paragraph), Q41.1615 whole
- `git show e70e7167819e1fcf0f18878b9468c0bb8173718f:autobuild/specs/TADM/SPEC.md` (`git fetch origin` first; the same text as
  autobuild/specs/TADM/SPEC.md once that says "one text with TADI's Q41.1615"), only Q41.1234: what "a complete list without the
  Page" means
- `packages/server/src/advertising/leads/page-time.ts` and its frozen cases
- `packages/server/src/advertising/accounts/{routes,rows,life,identity,discover}.ts`; `registerNeeds`
- `packages/server/test/advertising/leads/attacks/page-proof.json`

## Owns

- `packages/server/src/advertising/leads/page-proof.ts`
- `packages/server/src/advertising/leads/give-up-page.ts`
- `packages/server/src/advertising/accounts/*.ts`
- `packages/server/test/advertising/leads/page-proof.test.ts`
- `packages/server/test/advertising/leads/give-up-page.test.ts`
- `docs/DECISIONS.md` (lines at its end only)

## Do not change

- `packages/server/test/advertising/leads/attacks/`: the frozen attack cases of TADIS02a are the specification. A case this step
  cannot run yet: a line `Moved case: <id> to <later step>: <why>` in the report. A case that is wrong: `STATUS: BLOCKED` with
  the reason.
- `autobuild/` but for your report and a line in `autobuild/FINDINGS.md`; `docs/design/`, `docs/plan/`; `packages/ads*`,
  `advertising/transport/`, `inbox/`, `packages/records/`, `connectors/`, `templates/crm/objects/`, `tools/checks/`; an applied
  migration of another track.

## Interfaces: what it gives and what is settled

- `page-proof.ts`: `PageProof` (from `page-time.ts`), `PageProofPort`, `registerPageProof` word for word as Q41.1615. **Without
  a registered port the answer for a managed account is "no"**; a port without `signedFrom` counts as null; with `after`, an
  `until` before it is no newer proof. The port's call can send a request: never inside a transaction.
- `proofsOf(db, scope, { after?, now })` answers the proofs for `judgePageLead`: the connected account's own chain
  (`chain_from`, `chain_until`) and, when a managed account of the tenant is on the same Page, the port's. `notePageAnswer(db,
  scope, askedAt)`: a good answer to a request **with the Page's own token of a connected account** is a proof, dated with the
  instant the request was **sent** (as TADM dates its lists: what the platform knew then, not what may have changed while it
  answered). TADIS10c calls it after each such answer. The chain begins with the naming of the Page, when the sign-in's own list
  had it.
- **When a Page is refused while the sign-in works** (`lookForPage(db, scope, now)` → `{ state: 'proved' | 'missing' | 'lost'
  | 'unclear'; nextLookAt }`; TADIS11b and TADIS11c call it): `listIdentities` is read to its end for **every working
  connection of the tenant on that platform**, not only the one that was refused. The lists are read through
  `accounts/discover.ts`, the only file that may ask with a connection alone (an import test of TADS). The answers go into
  `nextChain` as one round. All three members of its state are stored after every event. Only `chain_from` says whether there
  is a chain: while it is null `chain_until` is the last round of lists without the Page and proves nothing. `giveUpPage`
  follows only when **each of them gave a complete list and none had the Page, twice, 60 minutes apart** (`missing_since`).
  One person who lost the right does not give the Page up while another sign-in still proves it; then the account goes on with
  the connection that has the Page. A list that breaks off: unclear, asked again.
- `giveUpPage(db, { platform, scopeId, cause })`, one function for all: no last read (what comes in now may be the next
  owner's); `ads_route_remove` with `p_lost` for the Page **and for the `form` routes of that Page**; the identity cleared in
  **every** account of the tenant that names it, else something claims it back; chain and hold of the scope ended
  (`chain_from`, `chain_until` and `missing_since` all cleared); need `page_choose`. The claim ids come from `ads_routes_of`.
  Repeating it changes nothing; a stop between two of its parts is finished by the repeat.
- The edits in `accounts/` are the smallest that work: a new naming begins a new hold and chain.

## Rules that bind this step

- It needs TADS in `main` and `main` merged here. **This brief was written before that**: read docs/DECISIONS.md, "TADI: names
  that differ from the specs", first; TADIS01 corrects names in these briefs, and the merged code wins over both. A behaviour
  that is missing: `STATUS: BLOCKED` with the exact text, never a stand-in. `now` comes from `adsNow()` only.
- Tenant data through `getTenantDb`, writes through `commitChange` (it wants an audit row and at least one event: ids, codes and
  counts only), records through the record store, ids from `newId()`. An id from outside is looked up in this tenant's rows;
  another tenant's reads as not found. **No value of a lead in any log line, error, event, audit row, alarm or job payload.**
- No call to a platform, no real credential, no deploy, no screen, no browser test, no feature switched on. Use what the
  repository has (builder rule 14): this brief names it; the report line `Rule 14:` says what was used or looked for.
- A choice of yours: one line `- TADIS09a: …` at the end of docs/DECISIONS.md under "## Final build, track TADI" (add the
  heading once), appended in one command. About 770 lines without tests are the aim; much more with a clean cut: report the cut,
  never drop a rule.

## Done when

- `page-proof.test.ts`: no port; a port that throws, that has no `signedFrom`, whose proof ends between request and answer; both
  accounts on one Page
- `give-up-page.test.ts`: **two sign-ins, one loses the right, the other still lists the Page: it stays, no route is released,
  no identity cleared**; both lose it, twice; the second round 59 minutes later; one list breaks off; a stop between each two
  parts; the tenant names it anew: a new hold
- the attack cases of this step
- these pass: `pnpm test packages/server/test/advertising/leads/page-proof.test.ts
  packages/server/test/advertising/leads/give-up-page.test.ts`
- `node autobuild/steps/tadi-checks.mjs needs tads`, `node autobuild/steps/tadi-checks.mjs attacks TADIS09a`, `node
  autobuild/steps/tadi-checks.mjs scope TADIS09a` pass (each case of this step is called as `leadAttack('<id>')`, this literal
  form)
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0
- the full verify, **by the place you work in** (`git rev-parse --show-toplevel`). Below `/home/user/wt/` another step is built
  beside yours: do **not** run `pnpm verify`; leave your work uncommitted, write the line `Verify: joined run follows`, and the
  track session runs it once for the batch and puts its line in. In the main checkout: last and alone; first look that no other
  agent's tests run (`pgrep -af "[v]itest|[v]erify.mjs"`; wait until they ended), then `mkdir -p .tmp; nohup sh -c 'S=$(date
  +%s); pnpm verify; echo "exit $? after $(($(date +%s)-S)) s"' > .tmp/verify-TADIS09a.log 2>&1 &`. It takes 20 to 25 minutes,
  sometimes 32; wait in calls of under ten minutes and do not end your turn. The report gets the line `Verify: exit 0 (<seconds>
  s)` only when the log says so. A change of code after it: run it again. A red test outside this track: run it alone, write it
  into `autobuild/FINDINGS.md` (id `TADI-F<n>`), run again; a step never closes on a red run
- the report (`autobuild/reports/TADIS09a.md`) also has `Rule 14:`, `Provides:`, each at the start of a line with its text on
  that line or below it (`Provides:` = exported names with signatures), and under `Deviations:` every changed file that "Owns"
  does not name; see that `node autobuild/steps/tadi-checks.mjs report TADIS09a 'Rule 14:' 'Provides:'` finds nothing missing
  but the line `Verify:`

## Out of scope

- Which leads are taken (TADIS10c); the last read before closing and the sweep (TADIS09c); TADM's side (TADIS10d).

## Review

Check against the sentences of Q41.1615, not only the code against its tests. Can a hold survive a loss, or a Page be lost to
one person's missing right? The Fable review of TADIS10c reads both files again.

By an agent that did not see the work. **This wins over your prompt and over rule 4 for reviewers: do not run `pnpm verify`.**
Run this step's commands and the three phases of `tools/verify.mjs`. When you changed code, your report names every changed file
under `Changed after the full run:`; the next step's full run covers them.
