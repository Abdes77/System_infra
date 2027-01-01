# TOF1S03 · Start values: the first trial

Depends on: nothing. Requirements Q42.104 (the trial only) and Q42.106 of `autobuild/SPEC.md`.

## Outcome

`pnpm seed:platform --start-values` gives a hosted installation its first trial offer, once, and never touches what staff made or changed. Without the option the seed does exactly what it does today.

## How this step is worked

- **When a permission check refuses a command, that is the end of that action.** Never make the same change by a second tool or in another shape; name the refusal in the report. Edit and Write change source files; no script writes source text.
- **Everybody can read this repository.** Keep secrets, addresses of people and any hint how a limit could be passed out of code, tests, reports and commit messages.
- **These values are a first offer to test**, not a rule. They stand in the seed and nowhere else; no code asks for "the trial" or "the free version" by name.
- **Nothing here talks to Stripe** and nothing is bought; the stand-in is all a test may use. Ask for no key.
- **Detached and patient:** what takes over five minutes runs in the background with its output in `.tmp/`; no looking every few minutes. No whole `pnpm verify` in this step, by the builder or the reviewer; the reviewer keeps to this step's own checks. After the build the gate runs all tests of `packages/server`, `packages/server-admin`, `packages/api-contract` and `packages/db` in six parts (`autobuild/steps/tof1-gate.mjs`; its header says what runs after a review), so you do not run them all. Your own runs are `pnpm test tools/seed/` and `pnpm test packages/server/test/signup/`.
- **They/them** for any person in a text or report.
- Your gate is `autobuild/plan.json`; leave it and the checks it calls as they are.
- **Never a hosted database.** Only the local ones. The command for the live one goes into `docs/HUMAN_TODO.md`.

## Read

- `docs/design/part-42.md` 4.2; `autobuild/SPEC.md` Q42.104, Q42.106 and "Where the track starts"
- `tools/seed/platform.mjs`, `tools/seed/platform.test.ts`; `packages/config/src/trial-defaults.ts`
- `packages/db/migrations/platform/0640_billing_plans.sql` (table `trial_offers`, its checks and unique indexes)
- `tools/staff/owner.mjs:1-60` and the table `staff."user"` (columns `role_key`, `banned`, `created_at`)
- `packages/server/src/procedures/members.ts:345-385` (`members.invite`); `packages/server/test/procedures/members-seats-race.test.ts:1-92`, `packages/server/test/signup/{support,trial-cardless.test}.ts`, `packages/server/src/auth/seats.ts`
- `packages/server-admin/src/procedures/trials.ts:200-225` (the lock of a plan's offer)
- `tools/finder/test/database.ts` (a database of a test's own: the example); `packages/db/src/env.ts:215-256` (`localDbEnv`)
- `docs/HUMAN_TODO.md` items 6.2 and 7.1

## Owns

- `tools/seed/start-values.mjs`, `tools/seed/start-values.test.ts` (new); `tools/seed/platform.mjs` (the option and the header comment); `tools/seed/platform.test.ts` additively
- `packages/server/test/signup/start-values.test.ts` (new)
- `docs/HUMAN_TODO.md`: one item, `7.TOF1-1`, right after 7.1. Lines at the end of `docs/DECISIONS.md`

## Do not change

- `STANDARD_PLAN`, `seedPlatform` and what `pnpm seed` makes; any limit of a plan; any product code.

## Interfaces

- `START_OFFERS`: a list (the second half adds a second entry) with, for now, one: scope `plan`, plan `standard`, no code, 14 days, no card, features off `TRIAL_DEFAULTS.featuresOff`, limits `withTrialGuards({ seats: 10, 'records.count': 10000 })`. The guards are taken from `TRIAL_DEFAULTS`, not typed again. The limit that switches enforcement on for a company is in no entry, not even in a comment of the file.
- `seedStartOffers(tx, offers, newId)` answers per offer `added` or `kept`, or `{ noOwner: true }`. `tx` is anything with `.unsafe`, as in `seedPlan`, so tests use an own plan and can roll back. The file imports only `trial-defaults.ts`: a browser test (S04) reads `START_OFFERS` from it.
- **Creator:** the first staff member with the role `owner` that is not banned, by `created_at`, then id. Without one: the command says in one sentence that a staff owner is needed first and which command makes one, writes nothing at all (not the ordinary seed either) and ends with exit code 1.
- **Twice is once; staff win:** if the plan has any offer of scope `plan`, in whatever status, the entry is `kept` and no column changes. Before looking, in the same transaction as the write: `select pg_advisory_xact_lock(hashtext($1))` with `trial_offer_plan:<plan>`, the lock `trials.offers.save` takes. So two runs at one moment give one offer, and a run beside a save of staff waits for it.
- `trial_offers.id` has no default: ids come from `newId()` of `packages/db/src/id.ts`, which `platform.mjs` hands to `seedStartOffers` as its third argument, so the values file stays free of it.
- An option the command does not know is refused with the list of known ones.
- **Tests never give the plan `standard` of the shared test database an offer**: other files sign up on it and would get a trial. Use an own plan, or a database of the test's own.
- **A database of its own** for everything about `standard`, the owner and the command (`tools/seed/start-values.test.ts`), as `tools/finder/test/database.ts` makes one:
  1. name `erp_seed_<12 hex digits>`; `createFromScratchTemplate(name, psql)`, and when it answers false `create database ... owner erp_migrator` and `migrate({ env, migrationsDir: defaultMigrationsDir })`;
  2. `env` is `localDbEnv('test')` with the path of every URL replaced by the name; the command is started as a process of its own, `tsx tools/seed/platform.mjs --start-values`, with that `env`;
  3. the staff owner: first `pnpm seed:platform` (it writes the staff roles), then `tsx tools/staff/owner.mjs --email <unique>@seed.test --name Owner` with the same `env`, `ADMIN_AUTH_SECRET` from `LOCAL_ADMIN_AUTH_SECRET` of `tools/dev/lib.mjs` and `APP_DOMAIN=localhost:3000`; a second one with `--another`;
  4. dropped at the end, also after a failure: `drop database if exists ... with (force)`.

**`docs/HUMAN_TODO.md`, `7.TOF1-1`** (Claude Code, once, after 7.1, because the offer needs a staff owner): the command with the two variables of 6.2, what it does in two plain sentences (whoever signs up without a code gets 14 days without a card, 10 users, 10,000 records), "Confirm:" with the line it prints and the offer on `/trials`, and that staff change the values there. The publishing of a free version is not mentioned: it belongs to the second half.

## Done when

- `tools/seed/start-values.test.ts` proves: the stored row, value by value, with exactly the limits above and no other key; a second run changes nothing; two runs at once; a run that waits for a save that holds the lock; an offer staff changed, and one they ended, stay; no owner, a banned owner; the first of two owners is taken
- `platform.test.ts` proves that without the option no offer is written
- `packages/server/test/signup/start-values.test.ts` walks, with these values on an own plan, a signup without a card into a workspace: the founder and nine invitations fit, for an open invitation counts as a user, and `members.invite` refuses the 11th with `SEAT_LIMIT` and both numbers (`used`, `limit`), also when several are invited at once, with `LIMITS_ENFORCE` unset; the workspace's limit of records is 10,000 and enforcement is not switched on
- the command, run twice by the test on its own database, prints `added`, then `kept`; both outputs stand in the report. It never runs on the shared test database or on `erp_e2e`, and no database is left behind
- the item `7.TOF1-1` is in `docs/HUMAN_TODO.md`
- every short command of this step in `autobuild/plan.json` exits 0; the gate runs the long ones
- the report `autobuild/reports/TOF1S03.md` holds the line `Whole run: owed until TOF1S03b`, `Deploy:` (nothing by the release itself; the command once, by hand) and `## Closing block` with the exported names

## Out of scope

- The plan and draft of the free version, what staff do to publish it, the staff page (second half). A stop at 10,000 records: today the count warns, it does not refuse; do not write that it does.
