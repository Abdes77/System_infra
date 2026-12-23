STATUS: DONE

# TADCS02a · Attack cases first

356 cases in eight files, each file one point of Q41.1728, in `packages/server/test/advertising/results/attacks/`.
Cases per step: 04 55, 05a 41, 06 16, 09a 18, 09b 24, 09c 10, 09d 22, 10a 28, 10b 16, 11 13, 12a 29, 12b 25, 12c 11, 13a 30, 13b 10, 14a 3, 14b 5.

## Done when

- **`cases.test.ts`** (ids unique, well formed and numbered without a gap; each group there; every member filled; an unknown id
  throws; the log written only when asked for): `node autobuild/steps/tadc-checks.mjs tests
  packages/server/test/advertising/results/attacks/cases.test.ts` -> `Tests 11 passed (11)`, `tadc-checks tests: ok`.
  The same test builds the input of the function each free case names and compares its members with a list written from section 5
  and the briefs: none is missing, none unknown.
- **The lists** per point, default and name stand below, and `Left out:`.
- `node autobuild/steps/tadc-checks.mjs free` -> `free: 2 files read`, `tadc-checks free: ok`
- `node autobuild/steps/tadc-checks.mjs attacks --complete` -> `tadc-checks attacks: ok`
- `node autobuild/steps/tadc-checks.mjs scope TADCS02a` -> `tadc-checks scope: ok`
- `node tools/verify.mjs --only typecheck` exit 0; `--only lint` exit 0; `--only check` exit 0 (it was red once, before
  `TADC_ATTACK_LOG` stood in `.env.example`).
- The full `pnpm verify` was not run: the track session makes it.

I also ran the expectations of 48 free cases (`mayLeave` 25, `resultMoments` 10, `personAround` 13) against a small throw-away
second reading of the rules, outside the repository: no `mayLeave` or `resultMoments` case differed, and the hits, the "no" and
the leads by e-mail it printed for `personAround` agree with what those cases say. The other cases were checked by reading only.

Rule 14: nothing to search for: the cases, their reader and its test are specific to this track, the reader is 108 lines on
`node:fs`. No package was added, nothing copied.

Provides: all from `packages/server/test/advertising/results/attacks/cases.ts`
- `resultAttack(id: string): ResultAttack`: throws for an unknown id; adds the id as a line to the file `TADC_ATTACK_LOG` names
- `readAttacks(folders: readonly string[] = ATTACK_FOLDERS): ResultAttack[]`: `attacks/` and `attacks-added/` (a folder that is
  missing counts as empty); an id twice throws
- `factsOf(attack: ResultAttack, name: string, call = 1): Record<string, unknown>`: the input of a function in a free case as one
  object, the facts of `base` under those of the case; `factsOf(a, 'readAnswer', 2)` is the second call; `factsOf(a,
  'OriginFacts')` the full origin that the origins of a case differ from
- `ATTACK_GROUPS`, `ATTACK_FOLDERS`; types `AttackGroup`, `AttackCase`, `AttackFile`, `ResultAttack` (a case with its `group` and
  `base`)

How a case reads:
- `base` of each file holds the same world (T1, T2, accounts, person, lead, origin, sale, clock), so a later case says only what
  differs.
- A free case gives `function.member: JSON`. `function#2.member` is the second call, `200 x {...}` that many entries.
- Where the plan names no members (`resultMoments`, `startOf`, `afterRead`, `onGap`, `afterPass`, `nextTargetStep`,
  `personAround` inside its tables), the names say which fact is meant and do not bind the builder.

Deviations:
- `factsOf` is an export the brief does not name. Without it each builder would write a reader of the facts, and the test could not
  prove that no member is missing.
- 356 cases, not about 110: the brief wants a rule and a whole way as two cases, one per platform for the two outages, and every
  half sentence, default and name. Steps 04 and 05a get 55 and 41; most are rows of one table there.
- Step of the kills: the stops in the scan are at 09d and those around a target or a tie at 10b, the first steps that can run them;
  those between claim and record are at 12c, which makes the seams.
- Cases that no half sentence of Q41.1728 names stand where they fit best: gaps, cursor and the full pass in `shape`; outages, old
  results and repeats in `twice`; ties and bidding in `same-person` (its "Targets").

Also changed: `.env.example`: `TADC_ATTACK_LOG`, because `pnpm check` (env-example) wants every variable that is read there.

Readings taken where the text leaves two (for the reviewer):
- The account went to another tenant and T1 has none with that id: `waiting`, `account` until `too_old` (wrong-place-1, -7), as the
  brief of TADCS02b says, not `skipped`; `account_moved` only when T1 holds the route, but later than the click.
- A row in question whose consent was taken back ends `unsure` with the reason `denied` (consent-3, -4). Q41.1713 gives the state,
  not the reason.
- `not_processed` on every entry with none named (twice-65): only that such a send cannot repeat for ever uncounted is asked for;
  default 20 does not say which wait follows.
- An answer that comes after the erasure (erasure-16): asked for is that nothing of the person comes back and nothing more is sent,
  not whether the state stays `unsure`.

Left out:
- Default 19 (in which file the feature key stands): nobody can attack the place of a line.
- An e-mail address encoded twice (`%2540`) as click id: Q41.1711 names `@` and `%40` only, so an expected answer would be a guess.
  The review of TADCS04 is asked to try it.
- Which alarm code goes with eight attempts and with `wrong_account` in `BatchAnswer.alarms`: the plan names none; the cases ask
  only that there is one.
- The other columns of default 6: they have no behaviour of their own; the ones that have (claim id, alarm once a day) have cases.
- Numbers at scale (5,000 tenants, 10,000 sales): KAD5, KAD36 to KAD38 measure them.

Skipped: none; no step of this kind has a live check.

Lines for docs/DECISIONS.md:
- TADCS02a: an attack case of a free step gives the input of its function as facts `function.member: JSON`, and `factsOf` in `attacks/cases.ts` puts them together; so two builders build the same input, and a test proves that no member is missing.
- TADCS02a: 356 attack cases; kills in the scan are run at TADCS09d, around targets and ties at TADCS10b, between claim and record at TADCS12c, the first steps that have those seams.
- TADCS02a: when the account of a click now belongs to another tenant and ours has none with that id, the row waits (`account`) until it is too old; `account_moved` is kept for a route our tenant holds since later than the click.

## Cases per point of Q41.1728

- **1 Consent** (`consent.json`)
  - denied after the scan: consent-1 to 2
  - denied after the claim: consent-3
  - denied between two tries: consent-4
  - one of two leads denied: consent-5 to 7
  - a German number with the country US: consent-8 to 9, 12 to 13
  - no country anywhere: consent-14 to 16, 27 to 29
  - a Swiss person: consent-17, 22
  - a Norwegian person: consent-18
  - a British person: consent-19 to 21
  - a Spanish campaign of an American firm: consent-23 to 25
  - granted later: consent-30 to 32, 34 to 35, 39
- **2 Twice** (`twice.json`)
  - two workers: twice-1 to 3
  - a kill at each point: twice-4 to 17, 61, 64
  - won, lost and won again: twice-20, 23 to 24
  - a second binding: twice-25
  - the same person with two leads: twice-26 to 27
  - an account closed and connected again between two tries: twice-28 to 30
  - a target or account gone between two tries: twice-31, 38 to 39, 48 to 49
  - a target made twice after a lost answer: twice-32 to 33
  - a repeat after 41 hours: twice-34 to 37, 40 to 45, 47
  - a correction to 0: twice-50, 52 to 54
  - a correction that consent stops: twice-51
  - 200 rows with one bad one: twice-55 to 60, 62 to 63
  - an old sale edited: twice-67 to 68
  - a sale edited three years later: twice-69
- **3 The wrong place** (`wrong-place.json`)
  - an account that moved to tenant B between click and sale: wrong-place-1 to 2
  - an account that moved between claim and answer: wrong-place-3
  - lost and got back: wrong-place-4 to 5
  - two accounts of one tenant on one platform: wrong-place-6 to 8
  - a sale, a lead, an origin and a target of B: wrong-place-9 to 16
  - a click id of Meta in a result for Google: wrong-place-17 to 19
- **4 Leaks** (`leaks.json`)
  - an e-mail address as click id: leaks-1 to 3
  - a phone number as msclkid and li_fat_id: leaks-4 to 8
  - every place searched: leaks-9 to 11
  - a name in an amount's field: leaks-12 to 16
  - every place searched: error: leaks-17, 24
  - every place searched: log line: leaks-18
  - every place searched: event: leaks-19
  - every place searched: audit row: leaks-20
  - every place searched: job payload: leaks-21
  - every place searched: alarm: leaks-22
  - every place searched: staff answer: leaks-23
  - every place searched: hash: leaks-25
- **5 Shape** (`shape.json`)
  - two types with a won: shape-1 to 3
  - a reference loop: shape-4 to 5
  - an option won renamed or removed: shape-6, 20 to 22
  - a type with 60,000 records without an index: shape-7 to 8
  - the role widened, narrowed or deleted: shape-12 to 19, 23
  - an old sale edited: shape-36 to 38
- **6 A "no" of the same person, kinds, targets** (`same-person.json`)
  - a no on a website form without a platform: same-person-1, 15, 24
  - a no on a lead that shares only the phone with another lead: same-person-2, 9
  - a no on a lead that is deleted afterwards: same-person-3, 20
  - a no on a sixth lead of a shared address: same-person-4 to 6
  - a no on a lead whose address was added later: same-person-10, 22
  - qualified by one platform's advertisement and won after another's: same-person-16 to 17, 43
  - won without qualified: same-person-18, 36, 38 to 39, 41 to 42
  - consent taken back a moment before the deletion: same-person-19
  - the same with eraseOrigins: same-person-21
  - a no on a lead made between the match and the claim: same-person-26 to 27
  - qualified, lost, won: same-person-37
  - a binding without the rule: same-person-40
  - the first account or target gone by then: same-person-44 to 46
  - both rows while the first is in doubt: same-person-47
  - a target made twice after a lost answer: same-person-55 to 58
  - a dataset of an agency: same-person-61, 68, 70
- **7 Erasure** (`erasure.json`)
  - in each state: waiting: erasure-1
  - in each state: ready: erasure-2, 20
  - in each state: ready for a second try: erasure-3
  - in each state: sending: erasure-4
  - in each state: doubt: erasure-5
  - in each state: sent: erasure-6
  - in each state: unsure: erasure-7
  - in each state: refused: erasure-8
  - in each state: skipped: erasure-9
  - the person record: erasure-10, 23, 25
  - a second matched lead: erasure-11 to 13
  - at the moment of the claim: erasure-14 to 16
  - the lead but not the sale: erasure-17 to 18, 26
  - with results switched off: erasure-19
- **8 A platform that lies** (`lying-platform.json`)
  - fewer answers than entries: lying-platform-1 to 2, 6
  - foreign keys: lying-platform-3 to 4, 21
  - another order: lying-platform-5
  - 200 with an error: lying-platform-7 to 9, 11 to 13
  - a target or account gone between two tries: lying-platform-16
  - an account that moved between claim and answer: lying-platform-17
  - a name of ours on a foreign target: lying-platform-19 to 20

## Cases per default of TADC-common.md section 4

- 1: erasure-10, 17 to 18, 21, 24
- 2: shape-40; erasure-21 to 22
- 3: erasure-1 to 9, 15, 23
- 4: consent-36; same-person-14
- 5: shape-10, 24 to 31, 35; same-person-28 to 29
- 6: twice-18 to 19; leaks-22
- 7: twice-70 to 71; same-person-36, 38 to 39, 42, 52
- 8: wrong-place-19; same-person-43 to 46; erasure-26
- 9: twice-46
- 10: twice-6, 19; lying-platform-18
- 11: consent-4; twice-30 to 31, 48 to 49, 62, 64, 76 to 77; same-person-34; erasure-15
- 12: consent-9 to 11
- 13: same-person-7 to 8, 34 to 35
- 14: consent-37 to 38; same-person-23
- 15: twice-28 to 30; wrong-place-5
- 16: same-person-87 to 92
- 17: lying-platform-10
- 18: lying-platform-14 to 15
- 19: none, see "Left out:"
- 20: twice-65 to 66
- 21: same-person-66
- 22: same-person-59 to 61, 63 to 65
- 23: consent-33 to 34
- 24: same-person-25
- 25: same-person-67, 71, 78 to 79, 83; lying-platform-22
- 26: twice-17; same-person-53, 72 to 74, 78, 80 to 83, 86; lying-platform-22
- 27: shape-9 to 11, 32 to 34
- 28: twice-68; shape-38 to 39; same-person-39; erasure-27
- 29: twice-21 to 23
- 30: same-person-11 to 12, 23, 30; erasure-13
- 31: twice-72 to 92
- 32: same-person-62 to 64, 69
- 33: same-person-75 to 77, 84 to 85
- 34: consent-34 to 36
- 35: twice-25; shape-11, 33 to 34; same-person-30 to 33
- 36: same-person-54
- 37: consent-26; same-person-13
- 38: same-person-47 to 53

## Cases the brief asks for by name

- a +44 number of Jersey: consent-10
- two leads, one with a protected country, the newer one without: consent-26; same-person-13
- consent given while won waits: consent-33
- a no that the same origin takes back, with a second lead that still says no: consent-36
- consent taken back when no role fits, the lead deleted after the role is mended: consent-37
- a no given while the feature was off: consent-38
- a late record of an older claim: twice-18
- won, lost and won again before anything was sent, with another advertisement between: twice-21
- an account connected again, through the real door, at Google: twice-28
- an account connected again with a result in doubt: twice-28
- an account connected again, through the real door, at LinkedIn: twice-29
- an imported old sale edited 35 days later: twice-68; erasure-27
- qualified found after won was sent: twice-70
- a platform that is down for 12 hours: twice-72 to 77, 83 to 87
- one that has no payment for two days: twice-78 to 82, 88 to 92
- a sale made 120 days ago and won inside a gap: shape-9 to 10
- a tenant restored: shape-26, 40; erasure-22
- a second gap while a full pass is not finished: shape-32
- a new binding while a full pass is not finished: shape-33
- a second gap, and a new binding, while a full pass is not finished: shape-34
- a no on the person record's own website origin: same-person-11, 23
- two origins that say no with one address, one taken back: same-person-14
- the feed ran out while a lead that had said no with only a phone was given an e-mail: same-person-28 to 29
- the person type of the binding changed from P1 to P2 and a P2 record had said no by phone: same-person-30 to 31
- a new binding and a new lead type: same-person-32 to 33
- a qualified that waits for staff to choose, 23 and 25 hours after its won was due: same-person-48, 50, 52
- one whose tie is refused, 23 and 25 hours after its won was due: same-person-49, 51, 53
- the look of won due before the one of qualified: same-person-54
- a connected Google account with a conversion of the customer's own that no list shows: same-person-62, 69
- at LinkedIn an ad group made after the rule: same-person-71, 79
- a tie whose answer is lost: same-person-72 to 73, 80
- a tie that is refused: same-person-74, 81
- an ad group at LinkedIn that is not ours yet, on day 2 and day 8: same-person-75 to 76, 84 to 85
- two workers that tie one pair: same-person-82
- a result that would go out before its tie: same-person-83
- the person record deleted and the sale edited afterwards: erasure-10
- a deleted firm that only shared the phone: erasure-13
- only a lead erased, 25 months later the sale lost and won again: erasure-18
- a sale erased, restored to the day before it was won and won again by hand: erasure-21 to 22
- a foreign target that has our exact name: lying-platform-19 to 20

Verify: exit 0 in 1229 s (1617 test files, 62972 tests; joined run of TADCS02a, TADCS02b, TADCS03, TADCS04, TADCS05a, TADCS06, TADCS09b, TADCS10a)
