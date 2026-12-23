# TLFCS14 · Norway's register

## Outcome

For a Norwegian business the platform can ask the state's register which form it has (a limited company, a sole trader), because the law treats them differently. One answer, or null; never a guess.

## Read

- **A draft of this step is already in the working tree** (made in `/home/user/tlfc-prep/S14`; its note is `/home/user/tlfc-prep/S14/.tmp/draft-note.md`). Take over only `register.ts`, `register.test.ts`, the line in packages/server/package.json and its entry in pnpm-lock.yaml: its copies of TLFCS03's files are older. Its name search does not follow the rule below yet. Check it against this brief, which is newer, complete it, and run everything yourself; nothing in the note counts as proven.

- autobuild/SPEC.md Q39.208; packages/egress/src/types.ts; packages/server/src/adapters/egress.ts lines 200 to 250; docs/HOWTO.md "Call an outside system"
- packages/server/src/finder/catalogue/format.ts, `foldText`; packages/server/test/schedule/calendly-support.ts (a stand-in gate through `setEgressForTests`)
- The register's own documentation, `https://data.brreg.no/enhetsregisteret/api/dokumentasjon/no/index.html` (it answered 200 on 23 December 2026). Read the page only; **do not call the register itself**.

## Contract

`packages/server/src/finder/catalogue/register.ts`:

```ts
/** The register's code of the form (`AS`, `ENK`, …), or null: not Norway, not found, more than one, no answer. Never throws. */
export function registerFormOf(country: string, business: { name: string; postalCode: string | null; number: string | null }): Promise<string | null>;
```

- Only `NO`; every other country is null without a call. The code goes to TLFK's `legalFormOf({ registerForm })`, which decides what it means; nothing here says "sole trader".
- `number` (nine digits after spaces are removed, with a correct modulus 11 check digit, by `participantOf('NO', number, null)` of `@erp/einvoice`, which the layer rules allow the server package to use): one request for that unit. A number that is malformed is not asked; then name and postal code decide.
- Else name with postal code (four digits; without one: null, no call): **two searches at once**, because the register has a filter for the business address and one for the postal address, and both together would ask for both: `navn` with `forretningsadresse.postnummer`, and `navn` with `postadresse.postnummer`, each with
  `navnMetodeForSoek=FORTLOEPENDE` and `size=100`, all built with `URLSearchParams`. The hits are put together by `organisasjonsnummer`. The answer is the form of the one unit with the same folded name; none or more than one: null. **Both answers must be complete** (`totalElements` equals the units received): if one fails,
  is cut or refused, the answer is null, because a second unit of the same name could be in it. Rejected: the business address alone (it misses units, and answers for the wrong one of two); the name alone with the filter here (a common name has more hits than one answer may hold).
- A unit that is deleted, or whose form is missing or not `^[A-ZÆØÅ]{2,10}$`: null.
- Through `egress()` alone: hosts `['data.brreg.no']`, `timeoutMs` 5,000 for each request, and as the two of a name run side by side also for the whole, no redirect, answer at most 262,144 bytes, `GET`, no secret. One request for a number, two for a name, never more. An `EgressError`, any other status, text that is not JSON: null.
- Nothing is logged with the name or number, and nothing is stored here.
- The paths and field names come from the documentation; the test's answers are written from it with invented units, and name page and day. What the page does not settle is said in the report under `Not confirmed:` and gets a line in docs/HUMAN_TODO.md (written by TLFCS16: hand it over in the report).

## Owns

- packages/server/src/finder/catalogue/register.ts, packages/server/test/finder/catalogue/register.test.ts
- packages/server/package.json (the one line `"@erp/einvoice": "workspace:*"`) and its entry in pnpm-lock.yaml by `pnpm install`; no other line of the lockfile changes
- Not `packages/server/src/finder/catalogue/index.ts` (TLFCS08 and TLFCS09): TLFW imports `register.ts` itself

## Rules of this track

- What wins: design section 9 (quoted here), then `autobuild/SPEC.md`, then this brief. If the code differs from what this
  brief says about it, do the closest correct thing and write it under `Deviations:`.
- Tests use stand-ins only. Never run: the import against a real bucket or a hosted database, a hosted migration, a call to
  Norway's register. Such a command goes to docs/HUMAN_TODO.md. No key is printed or committed.
- `pnpm check` refuses the words company, companies, contact and deal in code and strings of `packages/*/src` (JSON files
  are not read): write `business`, `legal_person`, `approach`.
- The database `erp_test` is shared by every test file. A test that commits a row in `platform.finder_catalogues` or
  `platform.finder_changes` there holds the lock of `packages/db/test/finder-catalogue.ts` (made in TLFCS05) for that one case,
  at most 1 second; better is a transaction that is rolled back. Tests of the import use a database of their own.
- Test limits are vitest's own: 5 s a case, 10 s a hook. Everything runs two to three times slower in a full verify, so plan for
  at most 2 s; only the creation of a database may set its hook's timeout (180 s, as `tools/perf/test/resplit.test.ts` does).
- Decisions: lines `- <step id>: ...` at the end of the section `## Final build, track TLFC` of docs/DECISIONS.md. The section is
  there and holds what was settled while planning: read it, do not repeat it. No other line of that file changes.
- No screen, no browser test, no new package beyond what this brief names, no limit raised, no test loosened. Use code of
  the repository before writing your own (builder rules 14 and 15); the report says what was reused.

## Interfaces

- Used by TLFW. Consumes `foldText` (TLFCS03).

## Commands

First `pg_ctlcluster 16 main start` (already running is fine), then
`pnpm test packages/server/test/finder`, `node tools/checks/egress-only.mjs`,
`pnpm exec biome check --write <your files>`, then `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`.
Last, when every file is final, one full verify to its end, in the background, with the container to itself and nothing
edited meanwhile (15 to 25 minutes here):

```sh
mkdir -p .tmp/tlfc; cat > .tmp/tlfc/verify.sh <<'SH'
L=.tmp/tlfc/verify-$1.log; s=$(date +%s); pnpm verify > $L 2>&1; c=$?
echo "VERIFY-END exit $c in $(( $(date +%s) - s )) s" >> $L
SH
nohup setsid bash .tmp/tlfc/verify.sh TLFCS14 > /dev/null 2>&1 &
timeout 580 bash -c 'until grep -q "^VERIFY-END" .tmp/tlfc/verify-TLFCS14.log 2>/dev/null; do sleep 10; done'; tail -n 3 .tmp/tlfc/verify-TLFCS14.log
```

Repeat the last line until `VERIFY-END` shows (delete the log before a new run). Only after `VERIFY-END exit 0` the report
gets the line `Verify: exit 0`, alone on its line; the next line gives the seconds. The gate refuses a log that is older than a
changed file outside `autobuild/` and `docs/`: edit after the run means run again. A red test outside this step: write it
to the report (file, test, that it passes alone) and run the full verify again; never close on a red run, never touch that
test.

## Done when

- cases: `SE` makes no call; a good number; a wrong check digit falls back to the name; one match by the business address; **one by the postal address alone; one unit found by both searches (counted once); two units of the name, one by each address (null)**; one search good and the other failed, cut or late (null); same name with another postal code; `æ`, `ø`, `å` and capitals; a deleted unit; 404, 500, a timeout, a redirect, text instead of JSON, an answer over the limit
- each case checks the request the stand-in saw: host, path, query, method, the policy, and that there were exactly one for a number and two for a name
- a name with `&`, `#`, `%` and a line break changes only the value of its own query parameter
- the three phases exit 0, the full verify ran, the report has `Verify: exit 0` and `Not confirmed:`

## For the reviewer

You did not see the work. Compare path, parameters and field names with the register's page yourself. Look for a case that answers a form for the wrong business.
If you changed a file, run the step's tests and the three `--only` phases again; the full verify is run again by TLFCS17
(this replaces "keep pnpm verify passing" of your prompt).

## Out of scope

- The meaning of a form (TLFK), any other register, storing the answer (TLFW).
