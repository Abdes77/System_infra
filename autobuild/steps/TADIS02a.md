# TADIS02a · Attack cases first

- Mark: free. Requirements: Q41.1662. Print them whole: `node autobuild/steps/tadi-checks.mjs req Q41.1662`

## Outcome

Every way we can think of to put a lead into the wrong tenant, to lose or double it, or to leak a person's data is written down
with the answer that must follow, before any code. Later steps run the cases and may not change them.

## Read

- autobuild/SPEC.md: "Words", Q41.1601, Q41.1604, Q41.1612 to Q41.1615, Q41.1622 to Q41.1632, Q41.1662
- `git show e70e7167819e1fcf0f18878b9468c0bb8173718f:autobuild/specs/TADM/SPEC.md` (`git fetch origin` first; the same text as
  autobuild/specs/TADM/SPEC.md once that says "one text with TADI's Q41.1615"), only Q41.1234 (the same Page proof, seen from
  the managed side)
- docs/design/part-41.md, section 10.1
- `packages/server/test/isolation/part-14.test.ts` (how numbered attack cases read)
- autobuild/plan.json: ids and titles of the steps

## Owns

- `packages/server/test/advertising/leads/attacks/*`
- `docs/DECISIONS.md` (lines at its end only)

## Do not change

- `autobuild/` but for your report and a line in `autobuild/FINDINGS.md`; `docs/design/`, `docs/plan/`; `packages/ads*`,
  `advertising/transport/`, `inbox/`, `packages/records/`, `connectors/`, `templates/crm/objects/`, `tools/checks/`; an applied
  migration of another track.

## Interfaces: what it gives and what is settled

- A file per group: `moves`, `page-proof`, `bells`, `answers`, `landing`, `foreign-ids`, `leaks`, `role`; each `{ group, cases:
  [{ id, title, given, attempt, expect, step }] }`. `given` and `attempt` are concrete (tenants T1 and T2, Pages, forms,
  accounts, instants in UTC) so that a builder can set them up without asking; `expect` is checkable (rows, state, alarm code,
  HTTP status, requests sent). At least 80 cases, and every item of the seven points of Q41.1662 at least one.
- **One case is asked for by name** (coordinator, 22 December 2026), and it stands **twice, with two ids**: once pure, through
  `nextChain` (`step` TADIS10a), and once whole, with routes, accounts and identities (`step` TADIS09a), so that the pure test
  cannot stand for the whole one. One tenant with two sign-ins on the platform; one of them loses the right to the Page; the
  other still lists it. Expected: the Page stays, no route is released, no identity is cleared, the tenant's leads go on
  arriving. Beside it: both give complete lists without the Page, twice, 60 minutes apart: given up; both lack it but only 59
  minutes apart: not yet; one lacks it and the other's list breaks off: unclear, nothing is given up; the second look finds it
  again: it stays, and the chain of proofs begins anew.
- The five cases and the three opposite ones ("A's leads must **not** be lost") at the end of TADM's Q41.1234, with a port of
  our own in place of TADM: among them "only staff vouched, sold on day 10, back on day 30, sign-in on day 35" and "40 days
  without a sign-in, sold and back in that time".
- `page-time.json` (group `page-proof`) is a table a program can read: besides the common members each case has `proofs` (`{
  from, signedFrom, until }[]`), `at`, `now`, `form` (`{ ours, reading }`), `ad` (`ours`, `foreign`, `unknown`, `none`) and
  `verdict` (`take`; `drop` with `clock`, `before_hold`, `not_ours`, `form_not_read`; `hold` with `newer_than_proof`,
  `ad_unknown`). Both sides of every border: 48 hours and one second more, 10 minutes in the future, `from`, `signedFrom`,
  `until`. Work each verdict out by hand from rules 2 to 6 of Q41.1615 and say why in `why`.
- `step` is the first step of the plan that can really run the case. A **free** step has no route, no account row, no copy of
  the platform and no job of the server core: pure time to TADIS10a; rows of receipts and the cursor to TADIS10b; a landing
  address that needs no parser of click ids, and a record of another tenant, to TADIS05a; the role's rights to TADIS07a; a
  receipt between the steps of its writing to TADIS12a. Routes to TADIS04a; sign-in lists and giving up to TADIS09a; forms to
  TADIS09b; closing and the sweep to TADIS09c; whose lead to TADIS10c; the ad of a landing address to TADIS05c; bells to
  TADIS13a; `leads.origin` to TADIS15a; staff to TADIS15b; what is left to TADIS16. **Each of these steps gets at least one case
  too**, because its gate asks for it: TADIS05b (a person deleted, then the same lead read again; a record made, the receipt
  parked, the record deleted, the reason ended), TADIS06a (a name that is a formula or a script, two e-mail addresses), TADIS04b
  (leads off for all while a read runs), TADIS07b (role or type of another tenant, a role changed between storing and use),
  TADIS08 (a lost answer and a second form with one marker), TADIS12b (a receipt id of another tenant in a job), TADIS14a (a
  lead counted twice, or under two ads).
- `cases.ts` exports `leadAttack(id): LeadAttack` (an unknown id throws). **It reads `attacks/*.json` and, when that folder
  exists, `../attacks-added/*.json`**: TADIS16 adds cases there and may not change this file. Tests call it with the **literal**
  id: the gate looks for `leadAttack('<id>')`. Ids: `<group>-<n>`.

## Rules that bind this step

- **Free**: only what `main` has on 22 December 2026 (`7cdb2546`). Nothing of TADK, TADH or TADS is imported, queried, copied,
  stubbed or named, not even in a comment: no `@erp/ads`, no file of `advertising/` outside `leads/`, no table `ads_settings`,
  `ads_accounts`, `ads_objects`, `ads_routes`, `ads_due`, `ads_platforms`, no feature key `advertising.*`. A platform is a plain
  string. Write "our id of the account", "the copy of the platform".
- Tenant data through `getTenantDb`, writes through `commitChange` (it wants an audit row and at least one event: ids, codes and
  counts only), records through the record store, ids from `newId()`. An id from outside is looked up in this tenant's rows;
  another tenant's reads as not found. **No value of a lead in any log line, error, event, audit row, alarm or job payload.**
- No call to a platform, no real credential, no deploy, no screen, no browser test, no feature switched on. Use what the
  repository has (builder rule 14): this brief names it; the report line `Rule 14:` says what was used or looked for.
- A choice of yours: one line `- TADIS02a: …` at the end of docs/DECISIONS.md under "## Final build, track TADI" (add the
  heading once), appended in one command. About 770 lines without tests are the aim; much more with a clean cut: report the cut,
  never drop a rule.

## Done when

- `cases.test.ts`: ids unique and well formed, each group there, every member filled, `leadAttack` throws for an unknown id,
  every row of `page-time.json` has a verdict of the closed list
- these pass: `pnpm test packages/server/test/advertising/leads/attacks/cases.test.ts`, `node autobuild/steps/tadi-checks.mjs
  attacks --complete`
- `node autobuild/steps/tadi-checks.mjs free`, `node autobuild/steps/tadi-checks.mjs scope TADIS02a` pass
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0
- no full `pnpm verify` in this step, whatever builder rule 7 says: the full run of the next step covers it
- the report (`autobuild/reports/TADIS02a.md`) also has `Rule 14:`, `Provides:`, `Left out:`, each at the start of a line with
  its text on that line or below it (`Provides:` = exported names with signatures), and under `Deviations:` every changed file
  that "Owns" does not name; see that `node autobuild/steps/tadi-checks.mjs report TADIS02a --no-verify 'Rule 14:' 'Provides:'
  'Left out:'` finds nothing missing

## Out of scope

- Any product code. The leads of the platforms and what must come out of them: TADIS02b.

## Review

Do not begin with the builder's list. Write twelve attacks of your own from Q41.1615 and Q41.1622 first, then compare and add
what is missing. Recompute ten verdicts of `page-time.json` by hand. Check that no case is given to a step that cannot run it: a
wrong `step` blocks that step later, because the files are frozen from here on.

By an agent that did not see the work. **This wins over your prompt and over rule 4 for reviewers: do not run `pnpm verify`.**
Run this step's commands and the three phases of `tools/verify.mjs`. When you changed code, your report names every changed file
under `Changed after the full run:`; the next step's full run covers them.
