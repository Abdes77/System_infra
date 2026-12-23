STATUS: DONE

# TIMPVMS03 · The connector `microsoft_contacts`, its feature key and labels

Verify: exit 0 in 2963 s

New: `packages/server/src/connectors/types/microsoft.ts`, `packages/server/test/intake/sources/microsoft-connector.test.ts`. Lines added in `connectors/types/index.ts`, `packages/config/src/features.ts`, `contract.test.ts`, `connectors/registry.test.ts`, `en.json`, `ar-XB.json` (by `pnpm i18n:test-language`), `.env.example` and docs/DECISIONS.md. Everything was tested against our own fake only; nothing called Microsoft.

## Done when

- **The step's three test files.** `pnpm exec vitest run packages/server/test/intake/sources/microsoft-connector.test.ts packages/server/test/connectors/registry.test.ts packages/api-contract/test/contract.test.ts` with the gate's reader: exit 0; 153 passed, 0 failed, 0 skipped, 0 todo (125 of them in the connector's file).
- **Real gate against the fake; exact address, headers and output per operation; no placeholder in `output`:** one describe per operation. The helper `output` refuses any `{{` in every output it reads.
- **Each refused input makes no request:** describe `refuses`, more than 250 inputs, each with its code and input name, then each through `callConnector`: no request, no call record.
- **`links`:** both links of the fake, `%2B` and `+`, upper-case and encoded names; every bad link the brief lists, and more, is `bad_answer` for the next link, the delta link and the lists.
- **Empty 204 and 304:** a test in the describe of each of the nine operations.
- **`sign-in`:** the gate is wrapped as described, and the whole token address is asserted before the path becomes `/token`. Two refreshes in a row: the second uses the refresh token of the first, and the fake has forgotten the older one. `invalid_grant` and `interaction_required` give `signed_out`; no token and no text of the vendor in the result, call records, audit or events. `invalid_grant` was also given by the fake itself; the answer with Microsoft's wording, and all of `interaction_required`, are written by the test in place of the fake's answer.
- **Describes:** all sixteen the gate names have a passing test. The feature off, and `connectors.oauth` or `connectors.core` off, give `connector_off`.
- **Line counts:** contract.test.ts 2 added, 1 removed; registry.test.ts 2 added, 0 removed (`git diff --numstat`; the gate's own two commands exit 0).
- **Type check of the test file:** `pnpm exec tsc --noEmit -p .tmp/ms-ts-TIMPVMS03.json`: no output, exit 0.
- **Three phases:** typecheck and lint at once, exit 0; `node tools/verify.mjs --only check`: exit 0, `verify: ok in 97.8 s`.
- **Full run,** by the commands of the gate note, once: exit 0, `Test Files 1799 passed | 28 skipped (1827)`, `Tests 73134 passed | 51 skipped (73185)`, none failed. The skipped ones are not in this step's files. Copy in `.tmp/ms-verify-TIMPVMS03.json`. The shared files still have the hashes noted before the run. After it only the gate's commands for this step were run and this report was written.
- The gate's command that reads the full run was tried before this file existed and failed on the missing report only (`ENOENT ... TIMPVMS03.md`); it was not run again, since this report is the last action.

Fake changes: none.

## Choices (docs/DECISIONS.md)

- A link must name exactly one of `$skiptoken`, `$deltatoken`, `$skip`; a written `:443` or an empty user is refused; a link that is `null` is `bad_answer`.
- A 200 whose body is the word `null` is `bad_answer`, not `empty`: `readAnswer` alone does not tell the two apart.
- The test of the connection counts status 200 only (Pipedrive: every 2xx).
- `only`, `whole` and `textLike` are written again in `microsoft.ts`: `pipedrive.ts` does not export them and is frozen here.

## For later steps

- `import_person`, `import_folder` and `import_group` take the id `delta`, which fits the pattern of the brief: `/me/contacts/delta` is then read as if it were a person. It is still a GET, and the object has no `id`; the source must check the id of what it looked up (TIMPVMS06, TIMPVMS07).
- `next` of a list may be `0` or a number already used, as the brief allows; the source must see that it moves on (TIMPVMS04, TIMPVMS05).
- `ConnectorOperation` has no member `sources` today, so none is set.

Existing code (rule 14): the Graph packages were searched and left out in TIMPVMS01 (they make their own HTTP calls); no new search. Used: `readAnswer`, the platform's OAuth code, the pattern of `pipedrive.ts`. Nothing copied from outside, no dependency added.

UI (rule 16): no screen built or changed.

Deviations:

- none from the interfaces of the brief; the choices above fill what it leaves open.

Skipped:

- The live check is TIMPVMS08, and its lines in docs/HUMAN_TODO.md are TIMPVMS09's; this step may not edit that file.
