# TADMS16b · The proof of a Page

- Mark: after TADS, TADH. All of them must be in `origin/main`, and `main` merged into this branch, before this step starts. Read
  the lines "TADM: names that differ from the specs" in docs/DECISIONS.md first: the merged code wins over this brief.
- Requirements: Q41.1234. Print them in full: `node autobuild/steps/tadm-checks.mjs req Q41.1234`.

## Outcome

It is proved again and again that a managed tenant still controls its Page; a lost Page is given up at once and everywhere; and TADI
can ask from when to when a sign-in, or only a person's word, stands for it.

## Read

- the parts of autobuild/steps/TADM-contract.md this step needs, by `node autobuild/steps/tadm-checks.mjs part 1 2 4 6.3 6.4 6.5
  6.10 6.18 6.22 6.27 6.39 7.page-proof-rules 7.identity-store 8`
- with `req`: Q41.1234 in full, twice; Q41.1231, Q41.1232
- autobuild/specs/TADI/SPEC.md, Q41.1604, Q41.1613 to Q41.1615; when Q41.1615 is not in that file: `git show
  origin/claude/friendly-knuth-ssi1kl:autobuild/specs/TADI/SPEC.md`
- `packages/server/src/advertising/managed/{identity,identity-store,page-proof-rules,open,job,tasks}.ts`;
  autobuild/reports/TADMS16c.review.md, "What TADMS16b must hold"
- `packages/server/src/advertising/transport/discovery.ts` and `packages/server/src/advertising/accounts/discover.ts`
  (`sendDiscovery`, `listIdentities`), `packages/server/src/advertising/accounts/{routes,life,managed}.ts`,
  `packages/server/src/advertising/changes/stop.ts`
- `packages/server/test/advertising/managed/attacks/pages.json`

## Owns

- `packages/server/src/advertising/managed/{page-proof,page-lost}.ts`,
  `packages/server/src/advertising/managed/{identity,identity-store,open,job,index}.ts`
- `packages/server/test/advertising/managed/{page-proof,page-lost,page-proof-leads}.test.ts`
- where TADI is in `main`: the line that registers the port (`packages/server/src/jobs/index.ts` or where TADI's file says)

## Do not change

- `autobuild/` but for your report and `FINDINGS.md`; `docs/design/`, `docs/plan/`; what "Owns" does not name, unless it had to
  change and the report says so (`Also changed:`).

## Interfaces and what is settled

- `page-proof-rules.ts` is built (TADMS16c) and used unchanged: `afterSignIn`, `afterStaff`, `afterListWithout`, `afterChange`,
  `proofOf`, `nextProof`. The chain, the gap of 48 hours and "each proof is judged alone" stand there and nowhere else; this step
  writes the columns it answers, `{}` being nothing to write.
- **The rules hold for answers in any order only when each is applied to the row as it stands**: read the row, one `after…`
  function and the write, all under the row's lock; never on columns read before the list was sent.
- `askedAt` is taken **before the first request** of a list leaves. **One list at a time** (the lease), and `lost` is decided
  under the same lock, or a proof still under way comes too late and the Page is given up.
- The facts of `nextProof` are read here: `lastCompleteWithoutAt` only from a list that came whole from **every** working
  connection; `lastTriedAt` also from one that broke off; `refusedAt` only of the hold that stands: of a `page_check` that was
  opened for it (naming a Page ends an open one), else a Page named anew would be lost at once. **When to ask comes from
  `nextProof`**, never from `identity_changed_at` alone, which a later list without the Page moves too.
- **A proof is written only `where identity_id =` the id the list was asked for**: a Page replaced while the list was read gets no
  proof of the old one.
- `page-proof.ts`: `pageProof(db, input)` word for word, with `after`; the lease (`identity_lease_until`), the 17 seconds, never
  inside a transaction; all working connections, the one of `identity_signed_by` first; a list that breaks off makes the whole
  answer unclear. The job: every 20 hours, hourly after a failure, at once after a change, before the first use.
- `page-lost.ts`: `losePage(db, { platform, cause })` in the order of "Lost"; a step that fails does not keep the later ones from
  being done, and the job repeats what is missing. The stop of the account is `stopIn` with a cause `system_…`, ended only by the
  job through `endSystemStop`. Now `refuse` on `page_check` is accepted.
- **Without TADI in `main`** (as the spec says): `ads_route_remove` for `page` with its claim id, the clearing in every account with
  `setManagedFacts` and in the connected ones, the need `page_choose`, by one function `giveUpPageHere`; the line of TADMS01 in
  `docs/DECISIONS.md` is made exact, so that TADI replaces that one function by its `giveUpPage`, registers `pageProof` and
  `pageHolders` and writes the test through both.
- **With TADI in `main`**: `giveUpPageHere` is not written; "Lost" calls `giveUpPage`; `registerPageProof({ pageProof, pageHolders
  })` runs where the server starts; `page-proof-leads.test.ts` holds the five cases and the three further ones of "Who connects it",
  each with a form that A's admin confirmed.
- Every route here, given back or looked for, is `routeText` (contract section 6, point 27), `pageHolders` included.
- The daily look finds a Page whose route this tenant no longer holds (`ads_routes_of`, or TADI's `ads_route_since`) and does the
  rest of "Lost". Nothing puts that route back.

## Done when

- `page-proof-rules.test.ts` (TADMS16c) passes unchanged; the eight cases of "Who connects it" run through the database
- `page-proof.test.ts`: `the newer list wins`: a list with the Page and a later one without it end at once on two connections,
  in both orders: `pageProof` is null; `the instant of asking`: the Page is sold while a slow list is read; `two callers, one
  list`; `refused, named anew, proved: not lost`; two sign-ins, one breaks off, one loses the Page; staff first and a sign-in
  later; the Page replaced while its list is read; 30 and 14 days
- `a lost Page is given up in every stage` (contract section 6, point 39; through the runner); `a proof that comes back starts
  nothing while unpaid`: the stop is ended only in `ok` or `past_due`
- `page-lost.test.ts`: each step failing alone; another account of the tenant names the Page; the Page named anew opens the
  account again, a stop by staff stays; `released twice on one day`: lost and back, lost and back, and the campaigns run after
  each (contract section 6, point 32)
- `attacks --step TADMS16b` and `connects tadi` pass
- the plan's commands for this step pass: `node autobuild/steps/tadm-checks.mjs needs tads tadh`, `node
  autobuild/steps/tadm-checks.mjs contract`, `node autobuild/steps/tadm-checks.mjs tests
  packages/server/test/advertising/managed/page-proof-rules.test.ts packages/server/test/advertising/managed/page-proof.test.ts
  packages/server/test/advertising/managed/page-lost.test.ts packages/server/test/advertising/managed`, `node
  autobuild/steps/tadm-checks.mjs attacks --step TADMS16b`, `node autobuild/steps/tadm-checks.mjs connects tadi`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` and `node autobuild/steps/tadm-checks.mjs scope TADMS16b`
  exit 0; last, **builder only**, `node autobuild/steps/tadm-checks.mjs save TADMS16b` (the full `pnpm verify`, contract section 1)
  ends with exit 0, and the report has its line `Verify: exit 0 in <s> s` and the lines `Rule 14:`, `Provides:`, `TADI:`

## Out of scope

- Reading leads (TADI).

## Review

By an agent that did not see the work, on Opus at high effort. Draw the times of a Page that is sold and comes back in six ways and
compare `pageProof` with what a person would say. Then read "Lost" against the spec word by word. A reviewer does not run the full
`pnpm verify` (contract section 1).
