# TUP1S09 · The independent review of the whole track, and hardening

## Outcome

An agent that wrote nothing of the track has attacked the whole of it before it ships: tenant and user walls, what a layer can bring in, what must stay. What it found is repaired with a case each, or written down with a reason. docs/REQUIREMENTS.md section 12 asks this for a change of permissions.

## Gate and speed

- The gate runs the checks of this step in autobuild/plan.json. **You do not start `pnpm verify` and wait for none**: GitHub runs everything once more on the commit of TUP1S10, and the last gate of TUP1S10 asks for it. `whole` in your gate is about TUP1S06 to TUP1S08, which share one run; what it says is red is repaired by the reviewer of this step, with a case and an `Also changed:` line. **This line wins** over "run `pnpm verify`" in CLAUDE.md, over builder rule 7 and reviewer rule 4 of autobuild/RULES.md, and over the line on `pnpm verify` in your prompt: that whole run stands in their place.
- Start `pg_ctlcluster 16 main start` before anything that uses the database. Name the test files, never a whole package, and put files of several packages into **one** `pnpm test` command. Beside it at most `pnpm typecheck` or `pnpm lint`. Never two at the same moment of these, for each prepares the databases: `pnpm test`, `tup1-checks.mjs cases`, `tools/kpi/personal.mjs`, `tools/verify.mjs --only ..`, `pnpm db:setup`.
- A script you write to measure or try something ends in about a minute, unless its reading needs longer. Tests measure work (calls, statements, passes), not time, wherever they can. No test is skipped, loosened, retried or run less often than this page says, and no limit is raised.
- Labels of the report (`Rule 14:` and the others) stand at the start of a line, no bullet, no bold, their content on the same line. A path outside "Owns" that the work needs: a line `Also changed: <path>: <why, a full sentence>`. An open point: a line `- TUP1S09: ..` at the end of docs/DECISIONS.md. Every process you started is ended. Files under autobuild/ other than your report and those under "Owns" are not yours.

## Read

You have not seen the work. Read the code first, the reports of the steps last.

- autobuild/SPEC.md whole, "Independent review" above all; docs/design/part-47.md sections 3 to 6 and 9 (the numbers of the attacks are those of its table); docs/REQUIREMENTS.md section 21
- the whole range of the track: `git log --oneline 44b7b2e62c..HEAD` and `git diff 44b7b2e62c..HEAD -- packages apps tools` (commits of a merge of `main` are not the track's)
- the company's export: `ABOUT_PERSONAL.feed` and `ROWS_KEPT_OUT` in packages/server-admin/src/lifecycle/export.ts (TUP1S05 closed a hole there: a member's `personal` rows of the change feed went into the download). Look for any other way out of the same facts
- the start of the client with the lazily loaded layer code: apps/client/src/page-data.ts and device.ts, packages/runtime/src/personal/usePersonal.ts and laying.ts. The review of TUP1S07 found there that another user signing in during the wait got the runtime client of the one before, and repaired it (`client 10`); nobody has looked at that repair since. Attack it: change of user, of workspace and sign-out at every point of the wait
- whether the admin's reset (TUP1S06a) tells by its time whether there was an arrangement: its time was never measured
- docs/THREAT_MODEL.md, "The personal layer: one member's own app"; packages/server/test/personal/attacks.test.ts (the form of an attack case); the row files in packages/server/test/personal/rows/
- autobuild/FINDINGS.md (its form), autobuild/FABLE_OWED.md (its form), then `grep -h '^Interfaces kept:\|^Also changed:\|^Attack rows:' autobuild/reports/TUP1S0?.md autobuild/reports/TUP1S06a.md`

## Owns

- every path the steps before own (the map `OWNS` in autobuild/steps/tup1-checks.mjs), for repairs
- packages/server/test/personal/layout-attacks.test.ts (new); docs/THREAT_MODEL.md (rows of this track, and the sentence that calls TUP5-F6 open); autobuild/FINDINGS.md, autobuild/FABLE_OWED.md (lines added, none changed); docs/DECISIONS.md (`- TUP1S09:` lines)

## Do not change

The `protect` list. No assertion is weakened. A repair that needs a frozen test, another track's code or a new rule for users is written down, not made.

## What to do

1. **Attack as the user who writes the layout** (Q47.103 to Q47.106): what can a request or a stored row bring on screen, or hide, that it must not? Go through `apply`, `ops`, `stay`, `places` and the lists line by line; write layouts by hand that the generator of TUP1S04 cannot make.
2. **No access decision and no server lookup of a page uses the layer.** Follow every reader of `tenant.personal_layouts`, of `personal` in the answer of `config.resolved` and of `personalRoot` to all callers. Print, export, reports, actions, search, assistant, share links and the public API must not see it.
3. **Whose rows**: each statement on the table goes by `ownRows` or `ownColumns`; the first line of each handler; `resetUser` and its one importer; the lock order against a forgetting, and that `forget` marks nobody; the limits under two requests at once and by way of undo. Read the additions to matrix.test.ts and rows/types.ts (`sameAnswer`): is any row's proof weaker than it was?
4. **What is told**: answer, error, audit row, event, feed, log line, archive, restore, the assistant's rows. Can an admin, a colleague or staff learn that somebody arranged something, or what?
5. **The attack rows** of design section 9 that are this track's, each with two new cases of your own in layout-attacks.test.ts, not copies of TUP1S06's: titles `attack row 2 1: ..`, `attack row 2 2: ..` (a colleague uses the id of my field or page in `place`), and the same for `4` (a user names an id they do not see, guessed or of a former role), `5` (a crafted layout: containers that do not exist, an id in two places, a parent as its own child, `__proto__`, 10,000 ids) and `7` (hiding used to escape a required field or a notice). Say on the line `Existing case:` which case covers 1, 13 and 16 already. Beside them, without a number: two members in one warm process, previews and support sessions (`guard` of layout.test.ts).
6. Plant at least eight faults of your own over the five packages; each must turn a test red; a fault that stays green gets a case.
7. **Repair** what you find, with a case that is red before. Write each finding as a new line `- TUP1-F<n>, <date> (TUP1S09; <high|middle|low>, REPAIRED|OPEN|KEPT): ..` in autobuild/FINDINGS.md. TUP5-F6 gets a **new** line that begins `- TUP5-F6, <date> (TUP1S05; REPAIRED for a member who changes something): ..`, after you have seen its cases fail with the repair taken back. It goes on with what **stays open**: somebody who was noted, came back, arranged nothing and left again before the next sweep is still counted from the first date, so their things go earlier than 30 days after they left; say why it is kept or, when it is a small change of the sweep's own query, name it for the chain session. The old line stays.
8. autobuild/FABLE_OWED.md: under a heading `## Track TUP1: order and hiding`, with the table head the other tracks have, the row `| TUP1 | TUP1S09 (review) | <what: the whole range, the walls, what a layer can bring in> | git log --oneline --grep '^TUP1S' |`.

## Done when

- `node autobuild/steps/tup1-checks.mjs cases packages/server/test/personal/layout-attacks.test.ts 'attack row 2=2' 'attack row 4=2' 'attack row 5=2' 'attack row 7=2'` passes
- `pnpm test packages/server/test/personal packages/db/test/personal-layouts-table.test.ts packages/db/test/personal-users-table.test.ts packages/db/test/tenant-tables.test.ts packages/server-admin/test/restore/record-version.test.ts tools/checks/test/personal-tables.test.ts` passes
- the test files of TUP1S01 to TUP1S04 and TUP1S07 pass, by name as in autobuild/plan.json
- `node tools/checks/frozen.mjs --reviewed` passes; typecheck, lint and check pass (`node tools/verify.mjs --only ..`, one after the other)
- `node autobuild/steps/tup1-checks.mjs surface track`, `node autobuild/steps/tup1-checks.mjs surface TUP1S09` and `node autobuild/steps/tup1-checks.mjs owed` pass; so does `node autobuild/steps/tup1-checks.mjs reviewed --control` with the ids TUP1S01 to TUP1S08, TUP1S06a among them
- The report has `Range read:` (first and last commit, files read whole), `Findings:` (each with its id, or "none" and what was tried), `Existing case:`, `Callers:` and `For the chain session:` (what it must know before the merge, "nothing" when so)

## For the reviewer

You did not see the work. **Reading is not enough**: a review that ran nothing is done again. (1) Run the commands under "Done when". (2) Plant each fault below, and one of your own, and see a test go red for each; one that stays green is a finding: add the missing case. Restore the code after each; at the end `git diff --stat` is what it was. (3) Follow each new or changed exported function to **all** its callers (`grep -rn`). (4) Repair what is wrong; a protected file only with the reason. (5) Write into your report, each at the start of a line with its content on that line: `Ran:` (commands and results), `Planted:` (each fault and the case that went red), `Callers:`, `Read:` (files read whole). `node autobuild/steps/tup1-checks.mjs reviewed TUP1S09` checks these lines. The speed rules above are yours too; you start no whole run.

Faults: take back each repair of this step, one after the other; `ownRows` replaced by the tenant alone in `readLayouts`; the layer handed to `openablePages`.

Ask: is a finding called KEPT or OPEN one that lets somebody see or change what is not theirs? Then it is repaired now. Were all five packages read, or only the server? You judge the repairs and the attack cases; you do not repeat the whole review.

## Out of scope

- New features; the documents of the last step; findings of other tracks (a line in autobuild/FINDINGS.md at most).
