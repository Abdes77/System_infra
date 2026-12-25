# TADRS01e · [free] Cases first: errors, the live check, leads, results

## Outcome

The last part of the shared cases, in the form of TADRS01b: what the core does for each class of error, what the live check may and may not do, and what goes in and comes out for leads and results.

## Read

- `autobuild/steps/TADR-common.md` (section 1, "five facts"); `PS/cases.ts` and one file of `PS/cases/`; `PS/speaker.ts` (`SayResult`), `PS/kit.ts` (traits)
- `C req Q41.1510 Q41.1511 Q41.1513 Q41.1519.3 Q41.1519.7`; `autobuild/specs/TADS/SPEC.md` Q41.1154, Q41.1155 (`grep -n "^\*\*Q41.115[45]"`)

## Owns

- `PS/cases/errors.json`, `PS/cases/live.json`, `PS/cases/leads/*.json`, `PS/cases/results/*.json`
- `PS/cases.ts`, `PS/cases.test.ts` (added words and their tests only, and the word for alarms below)
- `PS/cases/attacks.json`, `PS/cases/managed.json`, `PS/cases/switching-off.json`: only the two corrections below

## Interfaces and what is settled

**Two corrections to the cases of TADRS01b, nothing else in them:**

1. **End days.** The kernel refuses a raise of a campaign that ends more than 35 days after the account's today (`MOST_DAYS_AHEAD` in `packages/ads/src/spend.ts`). `one_tenant_on_again`, `platform_on_again`, `campaign_of_another_tenant_started` and `campaign_with_the_budget_of_another` have ends 121 days ahead, and three attacks use `set_end_day` to 2027-04-15 (45 days ahead). Look at every case of the three files that raises: bring such an end day inside the 35 days, in the world, the change and the expected end alike, so that a case meets what it is about and not this refusal. A test holds it for every case of all files: no raising change has an end day beyond the limit, unless the case is about that refusal.
2. **The alarm.** The door itself notes `wrong_account`, once for each request it refuses with that answer (`sendForAccount` in `packages/server/src/advertising/transport/index.ts`, `noteWrongAccount` in `connected.ts`: platform, tenant, code; no name of the operation, no account id). The core notes no second one; the change ends failed and never counts as sent. The cases say `times: "some"`, which also passes with two. Give `times` a word that means exactly one for each refused request, and use it where the door refuses. Where the alarm comes from an answer and not from a refused request, read who notes it and keep the word that is right.

- **`errors.json`** (Q41.1510): one case for each class of `WireErrorClass`, for a create, a pause and a read where they differ; a limit of one object while a pause of the same account leaves; pauses before anything else; `quota` at the platform's limit. **What an error says beside its class**: one that names a wait (it is waited for that long, no shorter), one that names none, one that blames a field (the need names the field in our words). The platform's own message stands in no text for a tenant, no notification and no log.
- **`live.json`** (Q41.1511): `--send` missing; every point confirmed; one that differs; a kill half-way and the tidy-up of the next run; an attempt of each forbidden operation; an account with a stranger's campaign. **An object that comes out active although it was asked for paused**: it is paused, removed, its point is `differs`, and the run stops.
- **`leads/`, `results/`** (Q41.1513): as its two lists say, with the traits `batchNamesNothing` and `repeatCountsTwice`, and a count for the whole request that differs from what was sent (`received`).
- Not in a case: whether the core has these behaviours today. They are planned by TADS, TADI and TADC; TADRS04 compares.

## Done when

- `PS/cases.test.ts` reads all files; every point of Q41.1510, Q41.1511 and Q41.1513 has a case, and the test names the points it looked for
- each error case says class **and** outcome, and what the core does; no case lets a lost answer be sent again without a look
- of TADRS01b's cases only the two corrections changed, of TADRS01c's nothing; the report lists each changed case by id under `Corrected:`
- `C quick PS/`, `C types`, `C free`, `C scope TADRS01e` pass; the full verify ended with exit 0
- the report has `Verify: exit 0`, `Rule 14:`, `Provides:`, `Not clear in the spec:`

## Out of scope

- Playing them (TADRS03 the live cases, TADRS06d the others). Codes of one platform.

## Review

By an agent that did not see the work: for each class of error write down what the core must do for a create, a pause and a read before you open `errors.json`, and compare; look for a result or a lead that would be sent or stored twice.
