# TS6BS14b · Repairs of the security review: making and removing a database, the hosts

## Outcome

The third and last repair step. autobuild/reports/TS6B-security-review.md holds the findings; the reports of TS6BS14 and TS6BS14a name with `F<n>: TS6BS14b | <file>` the ones handed to this step (the table of the split stands in autobuild/steps/TS6BS14.md). Each is repaired here with a test that fails without the repair, or answered with the reason why not. After this step no finding of the review is without an answer, and nothing critical or high is open (docs/REQUIREMENTS.md section 12). You did not write the code and you do not judge the report in your own favour: the reviewer decides on a finding you call wrong.

## What the points were on 25 December 2026

Read in the code, by reading only, but for A6, which a scratch script showed. The review's verdict wins over this list; a point it did not accept is not built. Sequence, test and smallest repair of each stand in the two lists; **in TS6B-isolation-candidates.md a line "Corrected on 25 December 2026" wins over the test and the repair idea above it** (C9 and C11 changed most: read them whole).

- **The removal deletes what it did not look at.** **C9** a run that finds its mark `removing` skips every look and drops, also when the project is still there and has come into use by another platform meanwhile: this is the one path found that deletes live data. The mark is needed only for "the host holds nothing any more"; whenever `find` still answers something, the looks are made again, those of a migrated database too (its credentials are deleted only after the drop). The same on host `local`: the owner check of `find` before the drop. The case "removes a creation stopped at "host" …" (a removal that stopped after the host had dropped) must still finish. **And a refused removal has an end:** when the new look shows for certain that the host holds something that is not ours to drop, the refusing run takes the mark out, under the lock; the row stays `retired` with its reference and is looked at anew by the next run. A look that could not be made leaves the mark. The host `postgres` drops nothing, so a marked row there goes on. The entry says what a marked row whose credential no longer opens gets.
- **The removal forgets.** **C10** the last transaction leaves a row that looks like a creation that broke off, so a later run looks for `erp-<id>` by name again and deletes an unused project; **C6** the same row can go back from `retired` to `preparing`, and an id is used twice. One lasting mark of a finished removal, which keeps the project's id, may close both: weigh it, prove it with a test for each, give it a sentence of its own ("finish the removal" is wrong for a finished one), and let `setDatabase` and the newest body of `platform.databases_state_guard` (TS6BS14 may have replaced it) hold it as they hold `removing`. A removal that found nothing at all is not such a removal: the case "removes a creation stopped at "registered", with and without a project" stays as it is.
- **C11** one 404 by project id counts as "gone": the stored `projectId` is overwritten, or the credentials go, and the command says "removed" while the project is still there. A stored `projectId` is never overwritten by less. **The key's own list of projects proves nothing**: a foreign key sees neither the id nor the project in its list. "Gone" is believed when an earlier run of this removal noted, after its looks, that it asks for the deletion, and the stored migrator credential reaches this database no more; or when the operator says it with an option that repeats the project id. Anything else is refused. The tests hide the project in the list too, and "goes on after a stop when the project is gone, and takes no later one of its name" still ends `hostRemoved: true`. What Neon answers a key that cannot see a project is not known here: say so in the report under `For HUMAN_TODO:`.
- **A2** `requireNoTenants` walks the rows of `hosting.tenants`; a row of schema `tenant` whose tenant has no row there is dropped unseen.
- **Making.** **C7** a reseal of the keys during a creation leaves its credentials under the old key: `reseal` names the `preparing` ids in one line and refuses nothing, or an emergency rotation would wait for a broken creation; the runbook (report, for TS6BS16) says to run it again before the old key goes out. **C8** two creations at once with one hand-made server: `left` with prepared line P8 when the review calls it low. **C23** `pnpm db:create` stores a `dispatch` credential, which track TS6C (pull request 220) makes openable for every client process: while `dispatch` has no key ring of its own, a server that is not a loopback one gets the role but no stored credential, and the command says in one line what the operator does: first set the role's password as the owner (`alter role erp_dispatch password …`; the random one is shown to nobody), then `set-credential` (docs/HOWTO.md "Register a database and its credentials", as TS6C wrote it, when it is merged here). **Going on must still work:** `erp_dispatch` stays `required`, so `stands` in create.ts treats exactly this left-out credential as expected; a case "goes on without the owner URL" on a server that is not a loopback one, and `skippedRoles` does not name a role that was made. autobuild/steps/TS6B-dispatch-keys.md, when it became a step, takes that exception out again. C23 is repaired in this step whatever verdict the review gives it (decision of chain F's chain session, 25 December 2026); its red test comes first like the others. **A6** the command prints "the owner URL must start with <url> or <url>": reword the sentence of hosts/postgres.ts without the slashes; the scrubber stays.

## Read

- autobuild/reports/TS6B-security-review.md; autobuild/reports/TS6BS14.md and TS6BS14a.md (the lines handed to this step, "Design" of TS6BS14) and their reviews
- for each finding: its files and tests, and the entry in autobuild/reports/TS6B-hardening-list.md (A…) or TS6B-isolation-candidates.md (C…); line numbers there are of 484b13803 or 3c9b4882b, as the list says
- docs/DECISIONS.md, the lines that start `- TS6BS10a`: what a removal may skip, and why

## Owns

- packages/db/src/create.ts, packages/db/src/hosts/** but roles.ts, `resealCredentials` and the marks of `provider_ref` in packages/db/src/registry-write.ts, tools/db/create.mjs; packages/db/migrations/platform/3016 to 3019 (new, additive); every other file a line handed to this step names; their tests; docs/DECISIONS.md (new lines at the end: where a line of TS6BS10a no longer holds, say so there)

## Do not change

- autobuild/reports/TS6B-security-review.md and the two lists; packages/*/test/contract/**, docs/contracts/**; an assertion is never loosened (C23: the case that lists the stored roles keeps its loopback server); no feature is added

## Rules

- **The test first**: write the test that shows the finding, run it on the unrepaired code (the report gives the failing line), then repair. One that cannot be shown after a real attempt is `not reproduced`, and no code is changed for it; a critical or high one cannot end so.
- The case named for a repair is **new or changed in this step**: the check compares it with the commit the step began at.
- One line per finding handed to this step: `F<n>: repaired | <file> | <test file> | <title of the case>`, for a low one without behaviour `F<n>: repaired | <file> | no test: <why>`; `F<n>: wrong | <file:line>`; for medium and low only `F<n>: not reproduced | <what was tried>` or `F<n>: left | <why, and where it goes>`. Nothing is handed on or back. **Each accepted point of this step's row in the table of TS6BS14.md gets a line of its own beside it** (`C9: repaired | <file> | <test file> | <title>`), also when several points are one finding; no two points name the same case. `C23: repaired | …` is there in any case.
- Critical and high are repaired. One that cannot be: `STATUS: BLOCKED`, naming it.
- With nothing to repair, change no code and write `Verify: not needed, no code changed` in place of the full run.
- `For HUMAN_TODO:`, `For THREAT_MODEL:` and `For FINDINGS:` as in TS6BS14 (TS6BS16 writes them). Under `For FINDINGS:` always the line for tracks TS6D and TS6E: a move or a restore that fills a database tests `state = 'active'` and the marks in its own statement, or holds `erp:db-create:<id>`, because a removal does not look at `hosting.tenants` again before it drops.
- Nothing is created or deleted at a real host and no live key is used: unset `NEON_API_KEY` in every command. The stand-in is tools/neon-mock; a change of its answers is said in the report.
- A removal refuses rather than guesses, and a refusal changes nothing: no mark set, no row, no credential. The one exception is C9's: a run that finds for certain that a marked row's database is not ours takes that mark out.
- A new test file that creates or migrates a database is named `*.slow.test.ts`; a case that proves a repair stands in a file this step's gate names in autobuild/plan.json or, when it is not a slow one, in any file the full `pnpm verify` runs.
- No message, log line, thrown error or stack carries a URL, a password or a key; an error is a fixed sentence with ids, role names and an SQLSTATE or HTTP status at most, without `cause`.

## Done when

- `node autobuild/steps/ts6b-checks.mjs findings TS6BS14b` prints ok: together the three reports answer every finding
- `node autobuild/steps/ts6b-checks.mjs frozen` prints ok
- the files of this step's gate pass: `node autobuild/steps/ts6b-checks.mjs tests <files>`
- `pnpm verify` exits 0: one full run to its end (about 30 minutes here: start it in the background with its output in `.tmp/`, wait for it), and the report has the line `Verify: exit 0 in <seconds> s` (or `Verify: not needed, no code changed`, which the gate accepts only when that is so). A reviewer who changed anything does the same and writes that line into the review report; one who changed nothing starts it with `No changes needed.`

## Out of scope

Findings of your own beyond the report (a serious one: repair it and add it as `N1: …`); the key ring of `dispatch`; the code of other tracks in main: `left` with the track's name; documents (TS6BS16). `pnpm kpi:k1` and `pnpm kpi:k2` are run by TS6BS15 on the final code.

## For the reviewer

Read the security review first, then this diff. Take each way a removal can stop (before the mark, after it, after the drop, before the last transaction) and run it again in your head: is the database that is dropped always one that was looked at in the same run, does a removal that lost its answer still finish, and can every refused one be ended? Can a foreign project, or a foreign key, still end in "removed"? Does each test fail without its repair (take one out and see)? Is every `wrong` and `not reproduced` really so?
