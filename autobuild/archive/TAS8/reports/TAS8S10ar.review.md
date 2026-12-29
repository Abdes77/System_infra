# Review of TAS8S10ar: both doors compared (KAS1), and the attack cases

No defect in product code, and none was changed. Four assertions said less than they seemed to; all four are repaired in the tests.

## Found and changed

1. **Low, honest test.** `packages/server/test/isolation/assistant.test.ts`, attack 10: `decide` was asked with `rule?.class ?? 'never'`, so its part passed without any row for `assistant.settingsSet`. It now demands a row of class `never` and uses that class. With the row deleted from `rules/assistant.ts` the case fails.
2. **Low, honest test.** Same file, attack 2: for the procedure whose row is taken away (`comments.list`) the text that must not appear was "Lists comments.", which no row contains, so that check could not fail. It now uses the `about` of the real row. The check that the path is never named was already sound.
3. **Low, missing assertion.** Same file, attack 4: the colleague is answered `FORBIDDEN` and `unclear`, not "not found". The report says this is the same for every id, but no test showed it. For both B's owner and the colleague, `records.get` and `resolveName` are now also asked for an id and a name nobody has, and must answer the same as for A's record.
4. **Low, missing assertion.** `packages/server/test/assistant/parity.test.ts`: a cell checked its stage but not its features. Each cell now asserts that the context has exactly every tenant feature, or exactly `core`.

For 2, 3 and 4 I saw the new assertions pass, but did not break product code to see each one fail.

## Checked, no change needed

- **Two doors, not one with itself:** door 1 is HTTP through `testApp` and `rpcStage`; door 2 is `runAction`. They share the stub handlers and the context door 1 built, as the brief asks.
- **What the stub hides:** no procedure adds middleware (`.use(`) on `impl`, so only checks inside a handler are outside KAS1. Seven real reads are compared with real handlers.
- **Nothing skipped silently:** 225 procedures, 16 cells, 6416 answers; the exception list is empty; the test compares the paths of each cell with the contract.
- **Minimum numbers:** admin must reach every `tenant` procedure with normal access. The others must reach 60; the builder counted 90, which I did not count again.
- **KPI reader:** other than 16 cells, or fewer answers than procedures times cells, is no reading.
- No frozen contract file was changed, no file was copied from elsewhere, and there is no duplicate implementation.

Guards I broke myself, one at a time, each put back (`git diff -- packages/server/src` is empty):

| Broken | Failed |
| --- | --- |
| `run.ts`: scope and lazy access test | attack 1 (KAS1 does not see it, as the builder's report says) |
| `run.ts`: class `never` | attacks 2, 4, 10 and KAS1 |
| `run.ts`: the gate's refusal ignored | KAS1 |
| `procedures/assistant.ts`: `user_id = $2` | attacks 4, 10 |
| `resolve.ts`: equal made "contains" | attack 17 |
| `resolve.ts`: two of one name accepted | attack 17 |
| `rules/assistant.ts`: row of `settingsSet` deleted | attack 10 |
| `rpc.ts`: data of a refusal dropped | KAS1 |
| `rpc.ts`: address not checked | KAS1 |

Note, left as it is: the `report` that throws in `compare` of the parity test cannot fail a test, because `runAction` swallows what a reporter throws. An `INTERNAL` of an offered action still fails the last case, which lists the exact codes.

## Commands, after the last edit

- `KAS_STEP=TAS8S10ar pnpm kpi:assistant --gate`: exit 0; KAS1 6416 of 6416 in 16 cells, KAS2 0 of 12000, KTAS8F 1.22 ms.
- `pnpm test packages/server/test/assistant tools/kpi/test/assistant.test.ts`: 524 passed.
- `pnpm kpi:k1 --gate`: exit 0 in 247 s; 2531 cases, 0 failed.
- `node tools/verify.mjs --only typecheck`, `--only lint`, `--only check`: exit 0 each.
- No full `pnpm verify`: only tests changed, and the brief asks for it only after a change of product code.

One departure from the brief: I opened the builder's report together with the diff, and its first lines (status, seconds, "no product code was changed") were shown before I had findings of my own. I read the rest only after reading the code and noting findings 1 and 4.
