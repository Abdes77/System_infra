STATUS: DONE

TUP5S08: `tools/checks/personal-tables.mjs` holds the wall in the code. No violation was found in product code, and no product code changed.

## Done when

1. `node tools/checks/personal-tables.mjs` passes on the repository: `personal-tables ok: 5325 files`, about 0.4 s. `pnpm check:selftest`: `selftest ok: 221 fixtures of 41 checks`; the nine `personal-tables/*` fixtures fail as expected.
2. `node autobuild/steps/tup5-checks.mjs cases tools/checks/test/personal-tables.test.ts 'personal tables=20'`: `23 cases ... passed; personal tables=20`.
3. `node autobuild/steps/tup5-checks.mjs surface`: `163 path(s) changed by this track since 640ee88df: none it must not touch, nothing deleted outside autobuild/, no new environment read`.

Also run: `node tools/verify.mjs --only lint`, `--only typecheck`, `--only check`, each `verify: ok`.

The reviewer's faults were planted once in product code by script, and the check exited 1 for each: a select from `tenant.personal_users` in `reports/`; `personalUsers` in `procedures/`; `personalUser` imported by `personal/load.ts`; `ownRows`'s text taken out of a statement of `load.ts` and of `forget.ts`; `loadPersonal` imported in `context.ts` and in `assistant/`; `db.personalUser` through a namespace; `forgetUser` imported by `load.ts`; a `personal.changed` webhook event in `webhooks/events.ts`. The files were restored.

Rule 14: used `sourceFiles`, `isTestPath`, `finish`, `read`, `lineOf`, `codeExtensions` of `tools/checks/lib.mjs`; nothing was searched or added from npm (platform-specific code). `tokens` of lib.mjs is not used, see Deviations.

Selftest: 19.4 s before, 20.0 s after (`time pnpm check:selftest`, limit 70 s).

Verify: exit 0 in 2615 s

## Deviations

- The check has a small tokenizer of its own instead of `tokens` of lib.mjs, which drops punctuation and ends a template at a nested backtick. The statement rule and the import forms need both. No dependency and no parser was added. It was run once over all 5,419 code files of apps, packages, tools and templates: the braces balanced in every one.
- A Drizzle name of a personal table inside the two personal folders is refused too (makers.ts and person.ts aside): a query builder cannot take `ownRows`.
- `personalUser` is found by its name in code, so a variable of that name outside the allowed places fails too. A namespace, star or dynamic import of makers.ts is refused outright.
- Access code may not import personal code even as a type.
- The listed places must exist only where `pnpm-workspace.yaml` stands, so that fixtures and test trees are judged by their rules alone.
- Each of these has its `- TUP5S08:` line in `docs/DECISIONS.md` (the tokenizer, the Drizzle names, the names of the makers, the types and places).

What the check cannot see stands in its head comment.

Skipped: none.
