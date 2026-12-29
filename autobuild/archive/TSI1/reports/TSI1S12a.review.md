# TSI1S12a: review

Three ways were found in which a text could run without having been judged by the definition that runs it. All three are repaired, each with a test that fails on the code as built.
None can be reached today: rows and contents come from parsed JSON, and the only definition registered is made by `defineAutomation`. The kernel is the last check before a customer and says it trusts nothing else, so they count. The target is met with room and the measurement was not touched.

## Problems found and repaired

1. **Medium: `read` in `packages/automations/src/choose.ts` read `version.content` twice**, once to ask `isJudged` and once to give it out. A row with a getter could answer first with a judged object and then with an unjudged text, which then ran. Before this step the content was read once.
   Now it is read once again. Test: "is not given out when its row answers with a judged one first".
2. **Minor: `hasFixedRules` in `packages/automations/src/content.ts` was asked after the content was read.** A content with a getter or proxy could change a definition that is not frozen yet and freeze it while it was judged; the answer by the old rules was then remembered for the new ones. Now it is asked before anything of the content is read.
   Test: "is not trusted when it was changed and frozen while it judged".
3. **Minor: `isFixed` did not look at symbol keys.** A frozen list `parts` with an iterator of its own counted as fixed, although it can give other parts each time. A value with a symbol key is now not fixed.
   Test: "is not trusted when its frozen list of parts has an iterator of its own".

## Known and left

- A definition that is itself a `Proxy` around a frozen object can still answer differently for a member it does not have (`toolNames`, `placeholders`). Plain JavaScript cannot recognise a proxy, and `define.ts`, where the definitions it made could be noted instead, is not this step's. Definitions are code and `defineAutomation` answers a plain copy, so no such object comes from there.
- A cold pick is slower than in S12 (p95 10.3 to 11.6 ms here), as the build report says. It has no target.

## What was checked and is right

- **The object of `checkContent`** is new, frozen, and holds only primitives and one new frozen list per `texts` part. Nothing in it can change.
- **A definition made twice, or another with the same key:** the memory compares the definition object. On the server the contents are kept by key and number, but the kernel judges again when the definition is another object.
- **A row written anew under the same number:** `filled` still compares the hash, and the new row is judged when it arrives. A remembered state holds the object judged for its own row, as before.
- **A refused content** is kept as it was read, so the kernel refuses it in every run, with no log line, as before.
- **Memory:** a `WeakMap` and a `WeakSet`; the contents on the server stay limited to 200 and the states to 10,000.
- **The same answers as before:** 200,000 random states were given to the kernel of fa6d8c9e8 (raw contents) and to this one (contents judged by the same or by another definition). No answer differed, compared as JSON with -0 kept apart. About 41,000 of them gave out the content of a version; the others gave the base. The script was a throw-away and is not kept.
- **Test seams:** `isJudged` is not exported from `index.ts`, and no way to mark an object as judged exists.
- No secret, no copied file, no stub; no existing test was changed or weakened. No tenant or permission border is touched.

## Commands, on the repaired tree

| Command | Result |
| --- | --- |
| `node autobuild/steps/tsi1-checks.mjs tests packages/automations/test packages/server/test/automations packages/server-admin/test/automations` | exit 0, 1,261 tests in 37 files |
| `node tools/kpi/automations-server.mjs --gate`, three times in a row, all readings taken | exit 0 each; KSI5-pick p95 4.02, 4.45, 4.83 ms (this step asks 8); KSI11 0 of 1,007 differ; KSI3-units 500 of 500 |
| `node tools/kpi/automations-kernel.mjs --gate-known` | exit 0, 0 problems; KSI2 105 cells missed of 484, as in `autobuild/kpi.json` |
| `node autobuild/steps/tsi1-checks.mjs static` | exit 0 (typecheck, lint, check) |
| `node autobuild/steps/tsi1-checks.mjs verified TSI1S12a` and `fixtures` | exit 0 each |
| planted, tried, undone (the two `judged.test.ts`): any frozen object is trusted | 8 tests fail |
| planted, tried, undone (the two `judged.test.ts`): trusted by the key of the definition | 2 tests fail |

The full `pnpm verify` was not run after the repair: TSI1-common.md forbids it to reviewers. The builder's green full run is of the commit before the repair; the commands above cover what changed.

Files changed: `packages/automations/src/choose.ts`, `packages/automations/src/content.ts`, `packages/automations/test/judged.test.ts`. Frozen contract files changed: none.
