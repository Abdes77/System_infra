# TADCS02a · Attack cases first

- Mark: **free**: it uses only what `main` had on 23 December 2026, and leaves it green alone (section 2). It may be built
  beside TADCS02b; they own no file in common but `docs/DECISIONS.md` (from a worktree your lines stand in the report).
- Requirements: Q41.1728. Print them: `node autobuild/steps/tadc-checks.mjs req Q41.1728`

## Outcome

Every way we could think of to tell a platform something twice, too much, without consent, or about the wrong tenant stands as a
case with the answer that must follow, before any code. Later steps run the cases; at acceptance none is left unrun.

## Read

- the rules and types this step needs: `node autobuild/steps/tadc-checks.mjs part 1 2 3 4 5` (of
  `autobuild/steps/TADC-common.md`; "section" and "default" below mean its sections and the points of its section 4)
- with `req`: Q41.1705 to Q41.1719, Q41.1728; autobuild/SPEC.md "What the five wires do with results"
- docs/design/part-41.md lines 919 to 956 (10.1) and 967 to 985 (10.4)
- `node autobuild/steps/tadc-checks.mjs steps`: ids and titles; a star marks the steps whose gate runs `attacks <step>`
- `packages/server/test/isolation/part-14.test.ts` (how a suite of numbered attack cases reads)

## Owns

- `packages/server/test/advertising/results/attacks/*`
- `docs/DECISIONS.md` (lines at its end only)

## Do not change

- `packages/server/test/advertising/results/oracle.ts`, `oracle/`, `planted.json`: frozen, the second opinion
- what "Never edited" in section 3 lists, unless "Owns" names it; in `autobuild/` only your report, `FINDINGS.md` and what
  "Owns" names

## Interfaces and what is settled

- One file per point of Q41.1728, in its order, with these groups: `consent`, `twice`, `wrong-place`, `leaks`, `shape`,
  `same-person` (the "no", the kinds, the targets), `erasure`, `lying-platform`. Each `{ group, cases: [{ id, title, given,
  attempt, expect, step }] }`; `id` is `<group>-<n>`; `given`, `attempt`, `expect` are lists of single facts, concrete (tenants
  T1 and T2, platform, ids, instants, consent, country), so that a builder can set them up without asking. `expect` can be
  checked: state, reason, rows, requests, alarm.
- At least 110 cases; every half sentence of the eight points at least one, and one for each default 1 to 38 of TADC-common.md
  section 4 that an attacker or a chance could meet: the person record deleted and the sale edited afterwards; two origins that
  say no with one address, one taken back; `qualified` found after `won` was sent; an account connected again with a result in
  doubt; consent given while `won` waits; a feed that ran out while the people table was filled; a tenant restored; a "no" given
  while the feature was off; a `+44` number of Jersey; at LinkedIn an ad group made after the rule, a tie whose answer is lost,
  one that is refused, two workers that tie one pair, a result that would go out before its tie.
- **By name, from the review of the plan** (each at the step in brackets): the feed ran out while a lead that had said no with
  only a phone was given an e-mail: people table filled anew before any sale is judged (09d) and nothing claimed while the feed
  has a gap (12a); an imported old sale edited 35 days later (09d); won, lost and won again before anything was sent, with
  another advertisement between (13b); consent taken back when no role fits, the lead deleted after the role is mended (09c); a
  "no" on the person record's own website origin (09a, 09c); a sale made 120 days ago and won inside a gap (09b, 09d); an
  account connected again, through the real door, at Google and at LinkedIn (10b); a platform that is down for 12 hours and one
  that has no payment for two days, one case per platform with the end the table of default 31 gives (05a, 12b); a connected
  Google account with a conversion of the customer's own that no list shows (10a, 10b); an ad group at LinkedIn that is not ours
  yet, on day 2 (waits) and day 8 (ends `sent`, `untied`) (10a, 12a, 12b); a "no" that the same origin takes back, with a second
  lead that still says no (13a); a new binding and a new lead type (09d, 14a); the look of `won` due before the one of
  `qualified` (09d); two leads, one with a protected country, the newer one without (04); a late record of an older claim (12b);
  a foreign target that has our exact name (10a says take, 10b refuses it by its route); the person type of the binding changed
  from P1 to P2 and a P2 record had said no by phone (09d, 12a); a `qualified` that waits for staff to choose and one whose tie
  is refused, 23 and 25 hours after its `won` was due (11, 12a); a sale erased, restored to the day before it was won and won
  again by hand (09d, 13a); only a lead erased, 25 months later the sale lost and won again (13a); a second gap, and a new
  binding, while a full pass is not finished (09b, 09d); a deleted firm that only shared the phone (13a).
- **A case for a free step is complete**: its `given` names every member of the input type of the function it runs (section 5,
  or the step's brief), null and empty ones too, so that two builders would build the same input. Members the case does not turn
  on are named once per file under `base`.
- `step` is the **first** step that can really run the case, one of those with a star; each of them but TADCS15 gets at least
  one. What a pure function decides goes to the free steps (04 consent, country, payload, age, repeats, 05a answers, 06 shape
  and role, 09a the person, 09b instants and cursor, 10a targets and share); what needs a scan, a claim or a platform to the
  later ones. A case with two sides (rule and whole way) is two cases.
- `cases.ts` exports `resultAttack(id): ResultAttack` (an unknown id throws), `readAttacks(folders?)` over `attacks/` and
  `attacks-added/` (TADCS15 fills that one), and the types. An id that stands twice throws. When `TADC_ATTACK_LOG` is set,
  `resultAttack` appends each id it serves as a line to that file: the gate compares it after the run.

## Done when

- `cases.test.ts`: ids unique and well formed, each group there, every member filled, `resultAttack` throws for an unknown id
  and writes the log only when it is asked to
- the report lists per point of Q41.1728 and per default the ids of its cases, and under `Left out:` what was left out and why
- these pass: `node autobuild/steps/tadc-checks.mjs free`, `node autobuild/steps/tadc-checks.mjs tests
  packages/server/test/advertising/results/attacks/cases.test.ts`, `node autobuild/steps/tadc-checks.mjs attacks --complete`,
  `node autobuild/steps/tadc-checks.mjs scope TADCS02a`
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check` exit 0; the report has `Rule 14:`, `Provides:`,
  `Deviations:`, `Left out:`, and no line `Verify:`: **the full `pnpm verify` is made after you by the track session (section
  1), never by you**

## Out of scope

- Any product code. The oracle and the lists of faults (TADCS02b).

## Review

By an agent that did not see the work, on Opus at high effort. Write ten attacks of your own before you read the list, then
compare and add what is missing. Take every case of a free step and check it member by member against the input type of its
function (section 5): one that is missing is a guess for the builder. Check that every `step` can really run its case and that
`expect` follows from the spec and the defaults, not from a guess. Do not run the full `pnpm verify` (section 1).
