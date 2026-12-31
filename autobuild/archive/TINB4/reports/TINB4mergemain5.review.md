# Review of the merge d2d9bbe429 (main b7b7de539b into TINB4)

VERDICT: PASS, with one SHOULD outside the product. No MUST. Read only: nothing was run.

Independent: N1 to N3 were written before the builder's report was opened, S1 after it.

## Findings

- S1 (SHOULD). `autobuild/kpi.json` is the track's side whole. Nine readings that only main has are gone from the merged
  tree: `KSI3-units`, `KSI5-pick`, `KSI9`, `KSI11`, `TIP1-KIP1`, `TIP1-KIP2`, `TSI1-browser`, `TSI1-builds`,
  `TSI1-unreadable`; and `K1`, `K2`, `K4`, `K6`, `KB1`, `KB2`, `KB3`, `KTB10` are not main's. What goes wrong: the track
  measures its own again, never those nine, and its merge takes them out of main. Put main's nine entries back.

## Notes (no change asked for)

- N1. `packages/server/src/automations/exceptions.json`, schedules: `inbox.sweep` stands under "housekeeping: decides
  nothing about a customer". That was written for main's sweep. The track's sweep also queues automatic merges of leads
  again, drops or repeats an assessment's write and tells staff of meetings nobody was told of. It starts these again and
  does not judge anew, so the reason still holds, but TSI5 should read it with that in mind. The jobs `inbox.leads.assess`
  and `inbox.leads.merge` run on events, which the check does not see (its own head comment says so).
- N2. `packages/server/test/sites/door/review-order41.test.ts`: the track's version also proved that a challenge with a
  wrong signature, a raised cost or no key signature starts no derivation. Main's version proves it only for a wrong
  proof. `proof.test.ts` still proves that altered challenges are refused, not what refusing costs.
- N3. `tools/test/count-baseline.json` is main's: 32 of the 33 new test files of the track are not named in it.
  Nothing is red by that; the track's closing should add them.

## What was checked

1. **The merge made again** (`git merge-tree --write-tree`, tree 04a1af159c). Outside `autobuild/` nine files differ from
   the committed tree: eight resolved conflicts and `exceptions.json`. Each was read.
   - Every line of the files both sides changed was counted in the base, both sides and the merge. The only lines missing
     are the replaced titles and counts, the door case (N2) and repairs both sides made alike; those four files are main's,
     byte for byte.
   - Feature keys: main's five, then `inbox.ai.leads`, the same order in the keys, the list and the contract test. The key
     is off, and the test plans leave out `inbox.*` and `automations.*`.
   - Tenant tables, counted in the joined source: 67 restore, 76 keep, 9 transient, 7 guard, 2 counter, as the test says.
     98 + 100 - 97 = 101 open owner questions.
   - The 54 frozen files have the hashes of the manifest. No JSON file has a key twice, no conflict mark is left.
   - Under `autobuild/` the track's own plan, state and specification stand. In `FINDINGS.md` only the three conflict marks
     went, by the size of the difference; its text was not read.
2. **Silent conflicts.** Main changed no source of the inbox, schedule, limits, notifications, records, permissions,
   scheduling, the settings registry or the job runner. Where the track meets code main did change:
   - `middleware/allowance.ts`: a trial's damaged limits now give the guards. `inbox/storage.ts` asks through
     `tenantAllowance`, with the same signature, for the tenant of its own `db`; still right, and stricter.
   - `connectors/call.ts`: the bytes of a download (`raw`) are answered as before; `inbox/media.ts` is unaffected.
   - The model calls and the AI allowance the inbox uses (`refuseAiCall`, `runModelSteps`) did not change.
   - `quoteIsOnPage` got an optional argument from the track; main's extraction calls it with the default of three words.
   - Lists of blocks rose to version 2; version 1, which the track's test of shared leads makes, is still read.
   - Migrations: tenant 3630 to 3638 and 3734 against 4402; no number twice. Export columns, restore kinds, row factories,
     client-role rights, job accounts and isolation inputs hold both sides.
   - Main's new check `neutral-words`: the lines the track added to the code, catalogs, templates and migrations it reads
     hold none of its words, by a search.
3. **The row in `exceptions.json`** is honest: the file calls `inboxModelTurn`, the row has a reason and the track, and
   the owner's plan and design part 44 give qualification to TSI5. The two other model files of the inbox stand there alike.
4. **`review-order41.test.ts`** is main's file. The claim of its title is proved: 200 questions make 200 derivations, 200
   checks of a wrong proof make none, and take less processor time. What is no longer proved is N2.
5. **Red by chance:** no test of the track was found that needs `withoutChance`. Nearest: `inbox/leads/lead-fields.test.ts`
   (`4417`, in a prompt that holds no id and times to the minute) and `share/shared-get.test.ts` (six digits beside ids,
   far below one in a thousand runs). The rest look for words, whole ids or marks no random text can make.

## Compared with the builder's report

It agrees with what was found here, the loss in the door's test and the baseline included. It says that `kpi.json` is the
track's, and not that nine readings of main went with that (S1). It left the search for tests red by chance open; point 5
closes it.

## What a run must still show

The whole `pnpm verify` (or GitHub's run on this head), `pnpm kpi:k1 --gate`, `pnpm kpi:k2 --gate`, the browser suites and
`pnpm test:a11y`. The builder's test results were read, not repeated.

**S1 settled by the session (30 December):** main's nine readings are back in `autobuild/kpi.json`; the readings both sides have are measured anew at the closing. N1 goes to TSI5 and N3 to the closing.
