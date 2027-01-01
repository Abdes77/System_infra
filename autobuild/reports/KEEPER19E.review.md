# Review: customers' own domain names that end and change hands (keeper's repairs 19, part E)

Independent review by an agent that did not see the work, in two rounds: the change as first made (31 December 2026 and 1 January 2027), then the repairs made after it (1 January 2027). Subject: the uncommitted change on main 76bcacd23 (`git diff HEAD`): the proof for a name another workspace held before, the rules that end a name whatever the features are, and the request that fails after the hosting took the name. The reviewer acted as a company that tries to take a name it does not own, to hold a name for ever, or to make a stranger's name unusable.

This repository is public. The findings are named by area and severity only. The steps, the details and the proposed repairs were given to the coordinator, not written here.

## Verdict

**Ready to merge** (third look, 1 January 2027).

- First round: not ready. One finding was high, five were medium, and a required suite was red.
- Second round, after the repairs: one small repair short. The high finding was narrowed to one rarer form (K19E-18).
- Third round, the delta after that: K19E-18 is closed and has a test that fails without the repair. No fault that the change brought is open above low. What stays open is older than the change (K19E-5), a limit of goal 3 left open on purpose and no worse than before the change (K19E-3, K19E-4), or low; each is marked below and the coordinator has the details.

The heart of the change held in all rounds: no way was found to get a name that is noted as held by another workspace without the TXT record of the asking workspace. The proof is asked at the request and again before every activation (by a person and by the job), it is tied to the workspace and the name, the note is written before a name is released, and the kept row holds no name and loses the workspace's id at its deletion. Goal 1 is reached for every workspace the job visits. Goal 2 is reached in every order of calls that was tried.

## Findings

Final state of each. For a finding that is open, only its area is named here.

| Id | Area | Severity | Final state |
| --- | --- | --- | --- |
| K19E-1 | Requests and removals against the hosting: goal 2 was not reached in every case. | high | closed, with tests (its last form was K19E-18) |
| K19E-2 | The isolation suite: the new platform table had no entry in the fingerprint of a tenant. | medium | closed |
| K19E-3 | Which names are noted: narrower than goal 3 in its widest reading. | medium | open on purpose; not worse than before the change; kept with the keeper's chain |
| K19E-4 | What the proof covers in DNS. | medium | open on purpose; the owner's decision; kept with the keeper's chain |
| K19E-5 | Older fault, not from this change, in the life of a workspace's names. | medium | open; a piece of work of its own right after this one, with two conditions given to the coordinator |
| K19E-6 | The job's limit per call: names of a workspace could go without their turn. | medium if a company can cause it, else low | closed in both directions (with K19E-20), with tests |
| K19E-7 | Grants of the two new SQL functions: wider than the contract rows said. | low | closed, with a test |
| K19E-8 | The job and a change by hand at the same moment. | low | closed, with a test |
| K19E-9 | The key of the hash with more than one region, and its length. | low | closed for the regions (the documents name the key); no minimum length, on purpose (K19E-21) |
| K19E-10 | Cost of the proof lookup inside the shared sweep. | low | closed, with tests |
| K19E-11 | Two further, rarer ways for the hosting and our rows to differ. | low | open on purpose |
| K19E-12 | Tests: planted faults that no test caught. | low | closed |
| K19E-13 | Documents. | low | closed but for one recipe in `docs/RUNBOOK.md` that is older than the change |
| K19E-14 | Very long names cannot be proven. | low | open on purpose, written in PD-10 |
| K19E-15 | What the refusal reveals. | low | accepted in PD-10 |
| K19E-16 | The proof has no end. | low | open on purpose, written in PD-10 |
| K19E-17 | A workspace without the feature and its connected name. | low | as decided in `docs/DECISIONS.md` |
| K19E-18 | What was left of K19E-1: the clean-up of a request that fails. | medium | closed, with a test; two planted faults in the repair both fail it |
| K19E-19 | Two companies at the hosting in the same moment: availability only. The same as row PD-2 of `docs/THREAT_MODEL.md`, which is older than this change. | low | accepted as PD-2 has it |
| K19E-20 | The job's limit per call, the other way round. | low | closed, with a test; what is left needs the provider to fail twice over, and is older |
| K19E-21 | A key that is too short was found only at first use. | low | closed: the minimum length is gone again, so nothing can fail on it; a short key is the operator's risk, as for the secret it stands in for |
| K19E-22 | One read outside the part of a request that cleans up after a failure. | low | closed |
| K19E-23 | Tests of the repairs. | low | closed: five planted faults of the third round all fail a test |

## Changed tests

None was weakened, in any round. `custom-domains-safety.test.ts` (the order at an expiry), `domains/domains.test.ts` (a removed name now asks another workspace for the proof), `domains/portal-rules.test.ts` (names of a workspace without the feature end), `procedures/portal-domains.test.ts` (who may list and remove) and `regions/hosting.test.ts` (the provider is asked whether it holds the name before the add) assert the new behaviour where they asserted the old one, each with its line in `docs/DECISIONS.md`. The stand-in for the provider in `regions/hosting.test.ts` became stricter, not looser. The repairs added tests and changed none.

## Frozen contract

I reviewed the frozen contract file `docs/contracts/tenancy.md`, in every round. It did not change between the second and the third.

First round: its two new rows (section 3, `hostname_hold` and `hostname_held_by_other`) described the two functions correctly but for who may execute them (K19E-7).

Second round: the row of `hostname_hold` changed, the row of `hostname_held_by_other` did not. `hostname_hold` now has a third argument, `as_of`, and the row says what it does: a null means now, and a row another tenant wrote after that moment stays as it is. That is what the function of migration `2090` does. "`erp_client` only" is now true of both functions: the migration takes the right from the staff role, and a test reads the refusal. The function has one signature, as the rules for definer functions ask. Both rows are right. The recorded hash (`6dd864d2…`) is equal in the file, in `tools/contract-frozen.json` and in the `CONTRACT` line of `docs/DECISIONS.md`. The change to the contract is justified by the work.

## What was read

First round: `CLAUDE.md`; `docs/HOWTO.md` ("How to add a definer function"); the whole of `packages/server/src/custom-domains.ts`, `domain-proof.ts`, `domain-rules.ts`, `adapters/hosting.ts`, `procedures/domains.ts`, `procedures/portal-domains.ts`, `cron.ts`, `routes/cron.ts`, `email/dmarc.ts` (the lookup), `auth/instance.ts` (the secret); `packages/api-contract/src/contract/portal-domains.ts`, `domains.ts`, `errors.ts`; the diff of `apps/client/src/views/settings/domain-page.tsx` and of the text catalogs; `packages/server-admin/src/lifecycle/delete.ts` (the deletion), `procedures/tenants.ts` (closing), `restore/outside.ts`; migrations `0001`, `0104`, `0126`, `2002`, `2004`, `3111` (their domain functions and grants), `2090`, and `4579` for the way a function is kept from staff; the new and changed tests; `docs/THREAT_MODEL.md` row PD-10, the domain parts of `docs/RUNBOOK.md`, `docs/ARCHITECTURE.md`, the last lines of `docs/DECISIONS.md`, `docs/contracts/tenancy.md` sections 1 and 3.

Second round: migration `2090` again, `domain-proof.ts` again, the request, the activation, the removal and the whole job of `custom-domains.ts` again, the wrapper in `packages/db/src/platform-api.ts`, the fingerprint entry in `isolation/world.ts`, the new tests, row PD-10, the changed parts of `docs/RUNBOOK.md`, `.env.example`, the new lines of `docs/DECISIONS.md`, the two contract rows.

## What was run

Named files only, on the shared test database.

First round: `names-change-hands`, `names-end`, `portal-rules`, `domains`, `clocks`, `deactivation`, `hosting` (all under `packages/server/test/domains/`), `custom-domains-safety`, `procedures/portal-domains`, `regions/hosting`, `isolation/portal-domains`, `tenant-domain/hosts`, `packages/db/test/security/definer-functions`, `packages/db/test/contract/client-role`, `packages/api-contract/test/contract`: all passed. `isolation/client-functions` and `isolation/limits` failed before their first case (K19E-2); `isolation/whole` passed.

Second round: `names-change-hands`, `names-end`, `portal-rules`, `domains`, `custom-domains-safety`, `procedures/portal-domains`, `regions/hosting`, `isolation/client-functions`, `isolation/limits`, `isolation/platform-api`, `definer-functions`, `client-role`, `api-contract/test/contract`: all pass.

Third round: `names-end`, `names-change-hands`, `portal-rules`, `domains`, `custom-domains-safety`, `isolation/client-functions`: all pass.

Throw-away tests (`zz-review-*`, deleted). First round: the grants read from the catalog and tried as each role; requests and removals against a stand-in for the provider, for both kinds of names; the names of a workspace through its life; the job's limit per call; the job together with changes by hand; a deletion by the staff role and the kept row. Second round: further orders of requests and removals against the stand-in, for both kinds of names and for two companies; the job's limit in the other direction.

## What was planted

In a copy of the tree outside the repository (deleted each time), one fault at a time.

First round, 15 faults: no proof at the activation; no proof at the request; any proof value counts; a proof not tied to the workspace; no note at the removal, at the activation, at the disconnection by the job, at the hourly check; the portal rules only with the feature; the job activating without the feature; `list` and `remove` behind the feature again; a failed request that leaves the hosting alone; a request that takes off what stood at the hosting before; an expiry that swallows the hosting's error; a pending removal that ignores the hosting. Thirteen made a test fail; the two that did not (K19E-12) do now.

Second round, 15 faults: four of the first round again (all caught now), and eleven in the repairs. Caught: a request that answers without its row; no second step of the removal; the job without its second read; the moment of the caller never passed on; the old order within the limit; a key of any length. Not caught (K19E-23): a looser comparison in the request's second look; the proof looked up before the hosting is asked; the re-check that ignores the time of the call; the second step of the removal for old names too; the job's note without the moment it saw the name.

Third round, 5 faults in the last repairs (the clean-up of a failed request, two ways; the place kept within the limit, two ways; the time of the call): all caught.

No fault was planted in the SQL functions, because the copy shares the database.

## What was not looked at

- The hosting provider itself: no call was made. What it answers to an add, a removal and a question for a name, and in which order it carries out two calls, is taken from the code's comments and was not verified. The severity of K19E-6 and K19E-20 depended on it.
- Real DNS: only the mock lookup was used.
- `pnpm verify` as a whole, the browser suites, the tests of `apps/client` and of `packages/server-admin`, the pseudo-locale, the OpenAPI file.
- The order of migration `2090` against migration `4500` of track TWS1; that the local databases hold the changed `2090` was taken from the passing tests, not read from every database.
- Main beyond what the change touches; older faults are named where met (K19E-5, parts of K19E-1, K19E-8, K19E-11 and K19E-19).
- The working tree changed while the first round ran (`packages/db/test/client-role.extras.json`, `packages/i18n/locales/ar-XB.json` and a table in `docs/ARCHITECTURE.md` came later). The core files were the same at its end as at its start.
