# TADRS01d · [free] Cases first: capacity, and the facts about money

## Outcome

The expected answers of the two rules this track adds to the running product, as tables: how many accounts a platform may hold, who gets the last place, what a broken setting means, and which change passes while a fact about money is unconfirmed.

## Read

- `autobuild/steps/TADR-common.md`; `C req Q41.1502 Q41.2202 Q41.2208 Q41.2209 Q41.2210 Q41.2211 Q41.2212 Q41.2213 Q41.2214`
- `packages/ads/src/change.ts` lines 25 to 60 (`ChangeAction`); `packages/ads/src/guard.ts` from `function judge(` (rules 1 and 2: what passes under a stop); `packages/ads/test/guard-inputs.ts` (how an input is made)

## Owns

- `CT/cases.ts`, `CT/cases.test.ts`, `CT/cases/limit.json`, `CT/cases/places.json`
- `PS/facts-cases.ts`, `PS/facts-cases.test.ts`, `PS/cases-facts/live-file.json`, `PS/cases-facts/claim.json`

## Interfaces and what is settled

- **`limit.json`**: a stored value and the platform → the limit, the setting in force and the keys that were broken. The table of defaults of Q41.2209 with its limits (200, 1,200, 1,215, 3,370, 1,150); `dailyRequests / perAccountDaily` rounded down (15,000 / 75; 15,074 / 75; 74 / 75 is 0); one of the two missing: it does not narrow; each member broken alone (a text, a fraction, below 0, above 1,000,000,
  a further member, `passes` with 101 entries or no id): that member has its default, the others stay; the whole value broken: all defaults; `perAccountDaily` 0 is broken, never a division.
- **`places.json`**: a list of calls `take` and `free` with their time, and the answer of each (`taken`, `wait` with the number waiting): the last place; the oldest first; `asked_at` that never moves; a waiting row that is 36 hours old and one a minute older; a renewal at a full and at a lowered limit; a live route of the same tenant (no row); a route of **another** tenant for the same account; a hold that ended; `passes`;
  `on: false` (still counted); a limit below what runs. Times and numbers are written out.
- **`live-file.json`**: a file, the wire's version, local or not → may register, the facts hold, or the refusal with the member's name: everything of Q41.2202; `everPassed` true with an open money point; a point added; a new version; `differs`; **a point id may hold a dot** (`wire_manager.createAccount`) and is at most 80 characters of `[A-Za-z0-9_.]`, beginning with a letter; six digits in a row and 41 characters are refused in every text
  but `apiVersion`; `money` empty: refused (a platform without any money point has not been thought about).
- **`claim.json`**: facts gone × each change × `effect` (`lowers`, `raises`, `neither`, null: the core's word, handed in; no row works it out) → passes or waits (`account`, one hour): `set_status` `active` waits whatever `effect` says; `set_budget`, `set_end_day` and `set_account_cap` wait unless it is exactly `lowers`, so `neither` and null wait; pauses, removals, creates, `set_bid`, keywords and lead forms pass whatever it says. Beside it: money into TikTok waits, money back and the look-up after a lost answer pass; 5,000 waiting changes are one alert.
- **A cap that lowers passes**, against the letter of Q41.2208, 1 ("every cap waits"): the core asks no check at all for what lowers, and a held-back lower cap would leave the higher one standing. An end day later than that of *one* of the campaign's ad groups comes with null and waits. Both get a row and one line in `docs/DECISIONS.md`.
- `CT/cases.ts` and `PS/facts-cases.ts` read and check the form, as `PS/cases.ts` does; nothing imports code of the rules, which do not exist yet.
- **The kernel is asked too**: the kernel exports no word for it yet, but under `stopped: true` `guardChanges` lets exactly what lowers pass. The test runs each change through it with a target of one or several ad groups: what passes there is `lowers`, and its row must be "passes"; what does not is one of the other two, and both rows exist. A cap is not asked there: its word is the server's, not the kernel's. TADS will export `spendEffect`; TADRS04 then compares. A change the kernel cannot be given (it lacks an object) is named.

## Done when

- both tests read every file and refuse an unknown member; every sentence of Q41.2202, Q41.2208 (1, 2, 4, 7), Q41.2209, Q41.2210 (1 to 3) and Q41.2212 has a case, and the tests name them
- `C quick PS/ CT/`, `C types`, `C free`, `C scope TADRS01d` pass; the full verify ended with exit 0
- the report has `Verify: exit 0`, `Rule 14:`, `Provides:`, `Not clear in the spec:`

## Out of scope

- The code: TADRS02a (pure), TADRS09, TADRS10, TADRS11a, TADRS11b.

## Review

By an agent that did not see the work: play `places.json` with pencil and paper against Q41.2210 and Q41.2211 and compare each answer.
