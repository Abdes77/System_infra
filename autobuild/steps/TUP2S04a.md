# TUP2S04a · The seven procedures in the list of what refuses an API key

## Gate note

You do not run `pnpm verify`, and the gate does not either: it takes 80 to 150 minutes here. One whole run is shared by the steps of a group; the track session starts it on the commit that holds them, and the last gate of a later step asks for its proof. Write exactly this line into the report, and no other line that starts with `Verify:`: `Verify: shared run of TUP2S04, not run yet`. The gate runs this step's own tests and `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check`; run them yourself first. **The proof files of the track session (`autobuild/reports/TUP2S*.verify.md`, `autobuild/reports/TUP2S09.where.md`) are not yours: neither builder nor reviewer creates, edits or deletes one, also not to repair a red gate; `whole` compares them with GitHub or with a log kept outside the tree.** 
Machine: 4 CPUs, 15 GB; `pg_ctlcluster 16 main start` first. Put all named test files with a database into one `pnpm test` call. Never **start** two commands at the same moment that run `tools/db/ensure.mjs` (`pnpm db:setup`, `pnpm test`, every `tools/verify.mjs --only ...`, `tools/kpi/*`): start the next once the first prints its own output. While a whole run or a measure of the track session goes on, start nothing heavy. No limit is raised; no test or check is removed, skipped, retried or loosened. A new test makes its own tenants, grants its own feature keys, passes alone and in any order, and counts work (statements, rows, calls) rather than time.
Report `autobuild/reports/TUP2S04a.md` (`autobuild/RULES.md` rule 13): first line `STATUS: DONE` or `STATUS: BLOCKED`, each "Done when" item with its command and output, `Deviations:`, `Skipped:`. Labels stand at the start of a line, no bullet, no bold, content on the same line: `Rule 14:`, `Joins:`. `Rule 14:` says what was looked for and reused. No private detail, account name or model name in reports, code or documents. When you find a fault that `main` has already, write only that there is one and where; its way of attack goes into your last message, not into a file. No process you started runs when you finish; you never commit or push.

## Outcome

The whole run of TUP2S03 and TUP2S04 was red in one case: packages/server/test/api-keys/access.test.ts, "no private handler of scope tenant answers a key’s context". It calls every private procedure with an API key's context and lists, by name, each that refuses with another message than the common one. The seven procedures of TUP2S04 refuse a key by their own first line, `personalCaller`, with `FORBIDDEN` ("Not allowed"): right behaviour, not yet in the list. After this step the list names them and the case is green.

## Read

- packages/server/test/api-keys/access.test.ts, the case above; packages/server/src/personal/caller.ts (`memberContext`, `callingMember`, `refusal`); packages/server/src/procedures/personal/fields.ts (that `personalCaller` is the first line of all seven)
- the same repair of the neighbour track, the form to follow: `git diff origin/main...origin/claude/final-build-tup3-f -- packages/server/test/api-keys/access.test.ts`

## Owns

- packages/server/test/api-keys/access.test.ts: seven entries, by full name (`personal.fields.create`, `.list`, `.remove`, `.restore`, `.update`, `personal.values.get`, `.set`), in the order of the key, each with the exact message, under one comment that says why (worded so that it holds for own pages too, as the neighbour adds five beside them). No prefix, no pattern, no filter: a new procedure must go red here until somebody has looked.
- autobuild/reports/TUP2S04a.md. No product code.

`Joins:` says that TUP3 adds five entries at the same place and that whoever lands second keeps both and one comment.

## Done when

- `pnpm test packages/server/test/api-keys` passes; typecheck, then lint, then check pass

## For the reviewer

You did not see the work. **This replaces reviewer rule 4 of `autobuild/RULES.md` and point 4 of your prompt: you run no whole run.** A review that ran nothing is done again. (1) Run the step's named tests. (2) Plant the faults below and one of your own in the code, one at a time; a named test or check must go red for each; one that stays green is a finding: add the missing case. Put the code back after each; at the end `git diff --stat` is what it was. (3) Follow each new or changed export to all its callers. (4) Repair what is small, with a case that was red before; a larger one goes back with its case. Run typecheck, lint, check only when you changed a file they cover: the gate runs them after you. (5) `autobuild/reports/TUP2S04a.review.md` has these lines, each with its content on the same line: `Ran:`, `Planted:`, `Callers:`, `Read:`; then each finding with its severity and what you changed, or what must change first.
Faults: `personalCaller` left out of `personal.values.get`; `ctx.apiKey` left out of `memberContext` (say what still refuses the key then, if the case stays green, and whether that is enough).

## Out of scope

- Every other file.
