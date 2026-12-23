# TADCS10b · Targets at the platform, and the tie at LinkedIn

- Mark: **after TADI** (with TADS, TADK, TADH) in `main`, merged here. It may be built beside TADCS09d (it registers no job, so
  it does not touch `jobs.ts`); they own no file in common but `docs/DECISIONS.md`. **Written before that merge**: first run
  `node autobuild/steps/tadc-checks.mjs names`: it prints what TADCS01 found to differ; the merged code wins over this brief. A
  behaviour that is missing: `STATUS: BLOCKED` with the exact text, never a stand-in.
- Requirements: Q41.1715. Print them: `node autobuild/steps/tadc-checks.mjs req Q41.1715`

## Outcome

Each account that has a first result to send gets its place for results, once, ours, held by this tenant alone, and at LinkedIn
the campaign of a result is tied to it first; where the platform will not make one, staff are asked and nothing is sent.

## Read

- the rules and types this step needs: `node autobuild/steps/tadc-checks.mjs part 1 3 4.8 4.15 4.21 4.22 4.25 4.26 4.32 4.33`
  (of `autobuild/steps/TADC-common.md`; "section" and "default" below mean its sections and the points of its section 4)
- with `req`: Q41.1715 (first part, to "What TADA may bid on"; its paragraph on LinkedIn is replaced by defaults 25 and 26)
- `packages/server/src/advertising/results/{targets-rules,rules,switch}.ts`
- `packages/server/src/advertising/core/{send,assets}.ts` (`readWire`, `callWire`, `noteAsset`), `accounts/routes.ts`,
  `sync/pages.ts`
- `packages/server/test/advertising/sim/{results,linkedin}.ts`

## Owns

- `packages/server/src/advertising/results/targets.ts`
- `packages/server/src/advertising/results/ties.ts`
- `packages/server/test/advertising/results/targets.test.ts`
- `packages/server/test/advertising/results/ties.test.ts`
- `docs/DECISIONS.md` (lines at its end only)

## Do not change

- `packages/server/test/advertising/results/attacks/`: frozen, written before the code; the specification of every later step
- `packages/server/test/advertising/results/oracle.ts`, `oracle/`, `planted.json`: frozen, the second opinion
- what "Never edited" in section 3 lists, unless "Owns" names it; in `autobuild/` only your report, `FINDINGS.md` and what
  "Owns" names

## Interfaces and what is settled

- `ensureTarget(env, { accountId, kind })` → `{ ready: target } | { waits: nextAt } | { choose: true }`. It asks
  `nextTargetStep` and does **one** step with one request at most; no transaction is open meanwhile. State `making` is committed
  before `createConversion` goes out. All pages of `listConversions`; one that breaks off counts for nothing. A target is made
  only when the first row of that account and kind is ready. **One per kind and account, at LinkedIn too**: never one more
  because an ad group is newer.
- **The tie** (defaults 25, 26, 33), `ensureTie(env, { target, adGroupId, adGroupUnknown, originAt })` → `{ tied: true } | {
  waits: nextAt }`: LinkedIn only, after the target is ready and its route held, before the first claim of a row of that pair.
  `nextTie` decides; the row `tying` with `next_at` 5 minutes on is committed first, then `callWire(env, 'tieConversion', {
  adGroupId, conversionId }, …)` with the platform's ids read from our rows of this tenant and account; then `tieAfter`. One tie
  is one request of the run. Two workers: the second finds `tying` and waits; were it sent twice nothing is harmed.
  `tieHolds(tx, target, platform, adGroupId)` reads the row in the claim's transaction. A binding without the extra: `waits`, no
  request.
- A target that is replaced has no ties: each pair is tied anew to the new one.
- **The route**: before the first request to a target `ads_route_put(platform, 'target', routeIdOf(…), tenant, account, …)`;
  `taken`: state `choose`, alarm `results_target`, nothing is sent. `holdsTarget(db, target)` for the claim: whether this tenant
  holds it **now**; not held: put again when free, else `waiting`, `target`. Two accounts of one tenant may share a dataset; the
  route goes back when no open account uses the target any more, or staff chose another (`tidyTargets`, called daily by
  TADCS13a).
- **An account connected again takes over the targets of the closed row** with the same platform and `external_id`, in one
  transaction, before a list is read (default 15), **with `noteAsset` for each target under the new account and its route put
  again**; the ties stay with the targets, and the platform's id of an ad group of the closed row is looked up among the new
  account's objects by its external id. A row in question can then still go to the very same target.
- `chooseTarget(tx, { accountId, kind, platformId, by })`: only one of the stored `choices` of this tenant's row, or `new` (make
  ours, defaults 22 and 32); the route decides; `ours` false for a foreign one. A connected Google account never gets a
  `qualified` target by itself.
- Gone (`markGone`): state `gone`, the route back, a new one at the next number, one a day and 20 in all (`mayMakeTarget`).
- The id is made known to the door with `noteAsset(tx, { accountId, kind: 'dataset', key: 'results:<kind>:<number>', … })`;
  TADL2 reads these keys to tie campaigns it makes.
- **Verify again once merged**: the arguments of the routes with their claim id, `objectMarker`, whether the door takes
  Microsoft's name as an id, how `callWire` reports a missing extra. Once TADL2 is in `main`: the real `tieConversion` and the
  door's entry for it.

- **From the review of TADCS03.** `choices` is cut by size as well as by number: 50 entries with the longest ids and four-byte names pass the 64 KiB
  limit of the column and would be refused; a test.

- **From the review of TADCS10a.** `nextTargetStep` reads `TargetRow.nextAt`: this step fills it after a refusal or a timed hold and clears it when a
  request goes out. The name looked for in the list and sent is the row's (`row.name`), never one made anew from today's account. The list
  handed over was read after the last request, lost or refused, never before it. When staff choose "make ours" after a taken name while
  the list holds other targets, the next number is taken. Tests for each.

## Done when

- `targets.test.ts` at all five simulated platforms: made once; the answer lost, killed after the request arrived, two workers:
  one target; a conflict; a name taken by nobody we can see; a paused goal; no request when the switch is off or without a
  result
- a dataset of an agency in two tenants' accounts, chosen by staff for both: the second gets nothing; a route given back and
  taken by another tenant after 2 minutes; **an account closed and connected again, through the real door, at Google and at
  LinkedIn: the same target and ties, no `wrong_account`**
- a foreign target with exactly our name that another tenant holds: refused by the route; a connected Google account:
  `qualified` is not made until staff choose `new`, `won` is
- `ties.test.ts`: a pair tied once for many results; an ad group made after the rule: tied, no second rule; the answer lost, a
  kill before and after the request arrived, two workers; each class of refusal; a rate; 250 campaigns; a rule that is gone; no
  extra in the binding; an ad group or rule of tenant B: no request
- at every moment of these tests LinkedIn has at most one rule per kind that is not gone
- these pass: `node autobuild/steps/tadc-checks.mjs needs tadi tie-call`, `node autobuild/steps/tadc-checks.mjs tests
  packages/server/test/advertising/results/targets.test.ts packages/server/test/advertising/results/ties.test.ts`, `pnpm kpi:k1
  --gate`, `node autobuild/steps/tadc-checks.mjs attacks TADCS10b`, `node autobuild/steps/tadc-checks.mjs scope TADCS10b`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0; the report has `Rule 14:`, `Provides:`,
  `Deviations:`, and no line `Verify:`: **the full `pnpm verify` is made after you by the track session (section 1), never by
  you**

## Out of scope

- Bidding (TADCS11), the claim that asks `tieHolds` (TADCS12a), the staff procedure (TADCS14b).

## Review

By an agent that did not see the work, on Opus at high effort. Can a result reach a target another tenant uses, through a shared
dataset, a released route, a reconnected account? Can two targets of ours stand for one kind, so that a customer counts twice?
Can `tied` be written although LinkedIn never tied? Do not run the full `pnpm verify` (section 1).
