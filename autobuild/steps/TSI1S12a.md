# TSI1S12a · A content is checked once

## Outcome

Picking a version costs no second look at a text that was judged already. KSI5-pick is under its target with room, not on it, and the check before a version acts is exactly as strict as before.

## Why

S12 measured it: `read` in packages/automations/src/choose.ts runs `checkContent` over the whole content in every pick, about 0.05 ms per KB, although a content never changes. 9 of 13 readings of KSI5-pick were over 10 ms (up to 12.34). With the check remembered the same measurement gave about 5 ms.
This step may change packages/automations, against the common rule, only as far as "Owns" says.

## Read

- autobuild/steps/TSI1-common.md; autobuild/reports/TSI1S12.md ("Plan changes needed") and TSI1S12.review.md
- packages/automations/src/: `content.ts` (`checkContent`), `choose.ts` (`read`), `define.ts` (what a definition is once defined); packages/automations/test/ (the tests of both)
- packages/server/src/automations/: `memory.ts` (`fetchContent`, `filled`), `with-version.ts` (who calls them); packages/server/test/automations/unreadable.test.ts and with-version.test.ts

## Owns

- packages/automations/src/content.ts, choose.ts and their tests; nothing else of that package, no change of its exported types
- packages/server/src/automations/memory.ts, with-version.ts and their tests

## Rules

1. **Only what `checkContent` itself made is trusted.** Its answer with `ok: true` is a new object, frozen with everything in it. The kernel remembers that very object together with the definition it was judged by, weakly (`WeakMap`, `WeakSet`; nothing that grows). `read` takes such an object for the same definition as judged; every other object goes through `checkContent` as today: a copy, a spread, a parsed text, an object of another definition, one that only looks frozen.
   No memory by hash, number or key in the kernel: a wrong hash would then let an unjudged text through.
2. The process keeps the judged object: `fetchContent` (or the place that knows the definition) judges a content once when it arrives and keeps the object `checkContent` made. One that is refused is kept as it was read, so that the kernel refuses it in every run as before, with the same `why` and the same log line.
3. Nothing else changes: the same version, `why`, `counted`, content and log lines for every input; the recorded requests of S02 stay equal byte for byte; formats, `isOut`, the hash comparison of `filled` and the limits stay as they are.
4. Prove first that what `checkContent` returns cannot be changed afterwards, for every kind of part (texts, lists, tool texts, numbers, choices, switches), by a test that tries. If one can, freeze it there.

## Done when

- `node autobuild/steps/tsi1-checks.mjs tests packages/automations/test packages/server/test/automations` passes, with new cases: a judged object is not judged again (count the calls or the time by a seam of the test, not by a clock); a copy of it with one part changed is refused; the object of definition A handed to definition B is judged; a content that is refused is refused in the second and the hundredth run as well; a content changed in the database under the same number with another hash is judged anew
- `node tools/kpi/automations-server.mjs --gate` exits 0 three times in a row with KSI5-pick p95 at most 8 ms in each; the readings are in the report, also any that is higher. The workload of S12 (1.5 to 8 KB) is not touched
- `node tools/kpi/automations-kernel.mjs --gate-known` exits 0, its figures are those of `autobuild/kpi.json`
- planted, tried and undone: the kernel trusts any frozen object; the kernel trusts by definition key instead of the definition itself. Each fails a test
- `node tools/verify.mjs --only typecheck`, `--only lint` and `--only check` exit 0; the report has the line `Verify: exit 0 in <seconds> s`

## For the reviewer (a guard of part 44: the check before a version acts)

You did not see the work. Find a content that reaches a run without having been judged by the definition that runs it: through a mutated object, a definition made twice, a getter or proxy, a row written anew under the same number, a remembered state, a test seam. Then: can memory grow without end? Does any answer of `choose` differ from before for the same input? A target met by a smaller measurement is a fault.

## Out of scope

- `platform_api.automation_state` as `plpgsql` (the smaller cause S12 names): the first repair is enough for the target. It stands in S14's text as a known possibility.
