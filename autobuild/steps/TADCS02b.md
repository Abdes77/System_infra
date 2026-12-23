# TADCS02b · The oracle, the planted faults, and the words of the wire

- Mark: **free**: it uses only what `main` had on 23 December 2026, and leaves it green alone (section 2). It may be built
  beside TADCS02a; they own no file in common but `docs/DECISIONS.md` (from a worktree your lines stand in the report).
- Requirements: Q41.1729, Q41.1730. Print them: `node autobuild/steps/tadc-checks.mjs req Q41.1729 Q41.1730`

## Outcome

There is a second opinion, made without the code, on whether a result may leave, with what, to which place, and when a doubt is
allowed; and a list of the faults the measurements must find.

## Read

- the rules and types this step needs: `node autobuild/steps/tadc-checks.mjs part 1 2 3 4 5.wire-shape 5.consent` (of
  `autobuild/steps/TADC-common.md`; "section" and "default" below mean its sections and the points of its section 4)
- with `req`: Q41.1708, Q41.1709, Q41.1710, Q41.1711, Q41.1713 (the paragraph on `ready_at` and age), Q41.1714, Q41.1715,
  Q41.1717, Q41.1729, Q41.1730
- `autobuild/specs/part-41/wire.ts.txt` lines 1 to 60 and 280 to 310
- `packages/tax/src/countries.ts` (the 27 states, to compare by hand; do not import it)

## Owns

- `packages/server/src/advertising/results/wire-shape.ts`
- `packages/server/test/advertising/results/oracle.ts`
- `packages/server/test/advertising/results/oracle/*.json`
- `packages/server/test/advertising/results/oracle.test.ts`
- `packages/server/test/advertising/results/wire-shape.test.ts`
- `packages/server/test/advertising/results/planted.json`
- `docs/DECISIONS.md` (lines at its end only)

## Do not change

- `packages/server/test/advertising/results/attacks/`: frozen, written before the code; the specification of every later step
- what "Never edited" in section 3 lists, unless "Owns" names it; in `autobuild/` only your report, `FINDINGS.md` and what
  "Owns" names

## Interfaces and what is settled

- **Data first.** `oracle/consent.json`: a row for each combination of consent of the origin (3), a "no" of the same person
  (none, another origin of the same lead, another lead, the person record, the sale's own origin, kept), country of the chosen
  origin (none, protected, not), countries of the other origins of the person (none, one protected, none protected: default 37),
  phone (none, protected, not, without `+`, written with `00`, several of which one is protected), country of the firm, places
  of the campaign (unknown, none, protected, elsewhere), platform where it matters, with the answer `{ leaves, hashes, consent,
  reason }` written by hand from the table of Q41.1710 and its sentences. A group may be written once with `any`, as long as
  every combination hits exactly one row. `oracle/place.json`: for the origin's account (none, active, closed, connected again,
  another tenant's), the hold (before the origin, after it, none), the target (ours, both kinds, gone, held by another tenant,
  none because staff must choose: default 32) and the `qualified` before it: which account and target, or `{ waits: 'account' |
  'target' }`, or which end: `no_account`, `account_moved`; `account_gone` and `target_gone` **only for a `won` that follows or
  a row in question**: any other result waits for the account to come back or the next target to be made. Default 38 is in it: a
  `qualified` that waits for staff or a refused tie, and what its `won` does before and after 24 hours. `oracle/doubt.json`: per
  platform, what was in the first send, how long ago, **how the first send ended (lost, a kill, an answer with outcome
  `unknown`: transient, billing at Meta), the number of attempts (1 to 8)**, and what changed: again, or `unsure`, with its
  cause (Q41.1717, Q41.1729, default 11), and `decidedBy`: `rules` (platform, time, ids, **another** target or account than the
  first send: what `mayRepeat` of TADCS04 sees) or `claim` (consent, age, erased, not won, less in it, attempts, **no** account
  or target there any more: what only TADCS12a sees). One row says: the account connected again with the same `external_id` is
  the same account: again, where the platform allows it. Both steps count their rows, so that none is left to nobody.
- `oracle.ts` reads the data and knows no rule of its own: `oracleLeaves(facts)`, `oraclePlace(facts)`, `oracleDoubt(facts)`; no
  hit or two hits throw. **It imports nothing of `results/`** and is never changed to fit the code: from now on it is frozen
  (`protect`).
- `planted.json`: `{ "KAD5": [...], "KAD36": [...] }`, one entry for each fault that Q41.1729 (16) and Q41.1730 (13) name, and
  `send_untied` in KAD5 (default 25: a result at LinkedIn before its pair is tied): `{ name, breaks: the rule and its
  requirement, what: the change of behaviour in one sentence, file: the file of results/ it sits in, foundBy: the count that
  must not be 0 }`. TADCS16a and 16b build the seams from it.
- `wire-shape.ts`: the types TADC-common.md section 5 names, word for word from `wire.ts.txt` with their comments, plus
  `ResultPlatform` and `ResultKind`. The test reads both files and compares each declaration as text. TADCS07 replaces the file
  by TADS's copy.

## Done when

- `oracle.test.ts`: every combination of the listed facts hits exactly one row (counted, none skipped); the number of rows that
  let hashes leave with `unknown` is 0; a "no" never leaves; an account that is not the click's is never answered
- `planted.json` holds exactly the 29 names of the spec and `send_untied`, each with all members; every row of `doubt.json` has
  its `decidedBy`
- under `Not settled by the spec:` every combination where the spec leaves two readings, with the strictest one taken
- these pass: `node autobuild/steps/tadc-checks.mjs free`, `node autobuild/steps/tadc-checks.mjs tests
  packages/server/test/advertising/results/oracle.test.ts packages/server/test/advertising/results/wire-shape.test.ts`, `node
  autobuild/steps/tadc-checks.mjs scope TADCS02b`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0; the report has `Rule 14:`, `Provides:`,
  `Deviations:`, `Not settled by the spec:`, and no line `Verify:`: **the full `pnpm verify` is made after you by the track
  session (section 1), never by you**

## Out of scope

- The rules themselves (TADCS04), the simulated platform (TADCS08), the measurements (TADCS16a, 16b).

## Review

By an agent that did not see the work, on Opus at high effort. Fill in twenty combinations yourself from the text of Q41.1710
and Q41.1714 before you open the data, among them: no country anywhere with an American firm; country US with a German number;
`granted` with a "no" of another lead; the newest origin without a country and an older one from Spain; an account closed and
connected again. Do not run the full `pnpm verify` (section 1).
