# Review of the plan of track TIMPP

One planning agent wrote the plan; three critics that did not write it read it (completeness, step design, cost). This file says what became of each finding. The plan now has 16 steps (15 before): 04a and 09 were
split in two each, 08a was dissolved into 05 and 07a.

## Not applied, or applied otherwise

- **C13, half:** no further export or file in `packages/intake`: the chain session fixed our surface at three functions and their types. TIMPPS10 looks for TIMPS1's `// TIMPP` line and names it as a follow-up with an owner.
- **D11, one difference:** TIMPPS07a also depends on TIMPPS06, not only on 04c and 05: since K4 it proves that **all** profiles are there and tell each other apart, which needs Salesforce's and Zoho's.
- **C1, the figure only:** a trial with rough bindings and an invented user table gave contact 0.41, company 0.25, lead 0.25, not 0.57 (the real bindings do not exist yet). Contact is still clearly first, so the finding holds and is applied.

## Completeness

| Finding | Applied | What changed |
| --- | --- | --- |
| C1 tables left out | yes | `leaveOut: true` with a reason in the format (DETAILS B5); entries for users, cases, events, tickets and the others the notes name; fixture tables for them; `left out:` test in 08b; tables over the 50 limit are listed as open (02b rule 7) |
| C2 owner | yes | Checked in part-40-core C13 and part-40-settings 5.2: both fields are needed. Section D, `ExportColumn.to`, expected values, title `owner: <profile>` |
| C3 won and lost | yes | `override` as a list, first hit wins (Salesforce needs two columns); one `choice` over the joined columns, map from the distinct combinations, at most 500; over it the field is open; a doubtful key gives a coded issue, never a wrong result |
| C4 empty required field | yes | `missingRequired` on each expected row, printed per system, key `missing-required` in `Limits:`, fallback on the chain-session list |
| C5 columns without a home | yes | New fields in D; a group without a field only as `system`, `duplicate`, `private` or `scale`, tested against the README |
| C6 stage and industry | yes | Checked in part-40-settings P6 and P8. Equal labels, won, lost; the rest new. Fixed words of a vendor (priorities, `Completed`) keep their map: no customer can rename them |
| C7 alternatives | yes | DETAILS B6, rule 2 of 02b; `profileIssues` builds one plan for each alternative, since `planIssues` calls two fields with one target an error |
| C8 zone of unknown columns | yes | Rule 6 of 02b, with a case |
| C9 rows of known limits | yes | `limit` on the row; counted and printed beside KIMP1a; still inside the figure for rows that end somewhere |
| C10 `converted`, `private` | yes | New fields, both kinds in the fixtures, key `row-filter` |
| C11 split exports | yes | Key `split-parent`, a case in 02b, chain-session list |
| C12 `company` on task | yes | New field; key `mixed-ids` for the false notices |
| C13 further surface | half | see above |
| C14 currency | yes | Usual headers as aliases, key `currency`, chain-session list |

## Step design

| Finding | Applied | What changed |
| --- | --- | --- |
| D1 fixture test | yes | Rules apply only where the export has the matter; `expected` defined for tables without records; 8 `broken:` titles |
| D2 wrong fixture or test | yes | DETAILS A: a finding while the checks stay green, else BLOCKED with file, row, expected, actual |
| D3 form of values | yes | Table in DETAILS E, read from TIMPKS07 (built) and TIMPKS08 (brief) |
| D4 surface test | yes | The test stays outside the protected globs; a check compares it, without our names, with its state before the step; tried on a good and on bad changes |
| D5 scorer early | yes | `crm-exports-score.ts` with its tests in 04a1, protected from 05 on |
| D6 split 04a | yes | 04a1 (frame, test, scorer, hubspot-en), 04a2 (hubspot-sv, pipedrive-en) |
| D7 missing protect paths | yes | Added in 08b and 02b. A path that matches nothing switches the guard off, so each names only what a true dependency has made |
| D8 reading list of 04a | yes | `template-intake.ts` and `types.ts` in 04a1 |
| D9 phones | yes | Column in the table of section D |
| D10 speed | yes | 100 tables of 500 columns, 40 profiles just under 262,144 bytes, 2 s |
| D11 dependencies | yes, one more | see above. `ab.mjs` takes the first unfinished step of the list, so the waiting steps stand last |

## Cost

| Finding | Applied | What changed |
| --- | --- | --- |
| K1 models | yes | haiku, sonnet, opus; the note corrected |
| K2 reviewer without full verify | yes | DETAILS A; the gate runs typecheck, lint and check only when a reviewer changed a file; exception 09b |
| K3 fixture steps | yes | No full verify in 04a1 to 04c; 05 runs it |
| K4 08a dissolved | yes | `apart:`, `subset:`, `none:`, `broken:` in 05; `complete:`, the table and `Plan changes needed:` in 07a; Q40.44 covered by 05, 07a, 09a |
| K5 sonnet builders | yes | 02a, 04c, 06, 07b; reviews opus high, 07b medium |
| K6 split 09 | yes | 09a vendor facts before the waiting steps, 09b hostile input |
| K7 three rounds | yes | DETAILS A and the steps that measure |
| K9 one test run per gate | yes | One vitest run with both reporters; labels counted from its JSON; tried |
| K10 step 10 | yes | Tests run in the full verify and once in the gate |
| K11 waiting | yes | 23 to 27 minutes, `timeout 270`, only the last line |
