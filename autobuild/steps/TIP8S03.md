# TIP8S03: Manifest and sample modules

## Outcome

`parseModule` reads a `module.json` with its objects and answers every fault with a path and a code, and `parseBaseManifest` reads the `when` of a base. Two sample modules, `alpha` and `beta`, stand in `packages/config/fixtures/modules/` and are used by every later test of this track.

Needs of a later part of TIP1: none; what is held in this branch (TIP1S01 to S07, S15, S16) is enough.

## Read

- `autobuild/RULES.md`; `autobuild/SPEC.md`: "Rules that hold for every step" and Q48.802 and Q48.812
- `docs/design/part-48.md` lines 611 to 633 (10.3), 40 to 80 (D2 to D7), 323 to 334 (4.2), 845 to 854 (section 18, the `module.json` point)
- `packages/config/src/contract.ts` (`ModuleFile`, `LayerManifest`, `BaseManifest`, from TIP8S01); `packages/config/src/portal.ts` (`isPortalRole`), `packages/config/src/portal-policy.ts`, `packages/permissions/src/vars.ts` (`PORTAL_RECORD_VARIABLE`), `packages/config/src/features.ts` (`FEATURES`) and `feature-keys.ts` (`FEATURE_KEYS`, `isFeatureKey`)
- `packages/config/src/format/{schema,document,stack}.ts` (`parseConfigDoc`, `stackIssues`)
- `packages/industry-packs/src/lists.ts` (`MODULE_RANKS`), `src/words/resolve.ts` (`wordsIn`), `src/words/index.ts` (`WORDS`)
- `templates/crm/template.json` and one file of `templates/crm/objects` (the form of an objects file); `packages/db/migrations/tenant/0004_records.sql` (`rt_sample`); `packages/db/src/tenant-tables.ts`

## Owns

New `packages/config/src/module-file.ts` with its lines in `src/index.ts`; `packages/config/fixtures/modules/{alpha,beta}/{module.json,objects/*.json}`; `packages/config/test/layers/{module-file.test.ts,support.ts}`.

## Do not change

No file of TIP1 (the list in `autobuild/SPEC.md`, "What TIP1 owns"): a fault there is a finding for the chain session. Everything under `protect` of this step in `autobuild/plan.json`; existing tests and checks; nothing in `templates/crm`.

## Interfaces and rules

- `parseModule(input: { file: unknown; objects: unknown }, refs: ModuleRefs): { module: ModuleFile; doc: ConfigDoc; words: boolean } | { faults: ModuleFault[] }`, pure, never throws, all faults at once, sorted by path. `ModuleRefs = { ranks: Record<string, number>; features: readonly string[]; tables: readonly string[]; requires: Record<string, Record<string, number>> }`; the caller gives `MODULE_RANKS`, `FEATURE_KEYS` (the names; `FEATURES` is a list of objects) and the keys of `TENANT_TABLES`, tests give their own, so `alpha` (rank 11) and `beta` (rank 12) need no line in a real list. `ModuleFault = { path, code, message? }` with a closed list `MODULE_FAULT_CODES`.
- **`MODULE_FAULT_CODES`, the whole list (20)**: `unknown_member`, `invalid_shape`, `invalid_object`, `rank_changed`, `duplicate_rank`, `unknown_feature`, `unknown_table`, `missing_ref`, `unknown_list`, `invalid_options`, `circular`, `invalid_base`, `reserved_key`, `role_grant`, `foreign_type`, `audience_mismatch`, `portal_rule_open`, `word_out_of_place`, `unknown_word`, `too_long`. No other code; `invalid_shape` is a member of the wrong type or size, `invalid_object` an object `parseConfigDoc` refuses, its code in `message`.
- Refused: a member that is not in the schema (`unknown_member`, strict Zod schema); a rank that differs from `refs.ranks[key]` (`rank_changed`) or used by two keys there (`duplicate_rank`); a feature key that does not exist (`unknown_feature`); a table that is not one word of `^[a-z][a-z0-9_]{0,62}$` and a key of `refs.tables` (`unknown_table`: TIP8S06 puts it into SQL); `when`, `types`, `options`, `roles`, `extensible` that name nothing of the layer (`missing_ref`); a list of the pack that is not `unit.classes` or `unit.states` (`unknown_list`); a field under `options` that is no `choice` or has no options of its own (`invalid_options`: its own are the neutral ones); `requires` in a circle, itself included (`circular`); an object with `base` or `removed` (`invalid_base`); a key beginning with `x_` (`reserved_key`).
- Roles: `grants` present in the file (`role_grant`), whatever it holds; the document `parseModule` answers carries `grants: {}` on each role, since `RoleBody` needs the member (contract permissions.md 1.1); `for: "admins"` with a rule for a type not in `types`, or a rule for a tag that no own field carries (`foreign_type`); a role object without its entry in `roles`, or the other way round (`missing_ref`); `for: "portal"` without `audience: "portal"` or the other way round (`audience_mismatch`).
- **Portal roles** (T20B is in `main`, so the full rules hold and there is no `portal_not_available`): rules only for types of this file (`foreign_type`); every rule that allows is tied to `user.portalRecord`: its `when` is `eq` of one of the type's reference fields with it, or an `and` with such a comparison among its direct parts, or it has no `when` and only `via` entries whose types have, in the same role, a read rule that meets this (a circle of `via` alone does not). Anything else, an `or` around it, a `not`, or `when` beside `via`, is `portal_rule_open`. The operand is `PORTAL_RECORD_VARIABLE` of `packages/permissions/src/vars.ts`; `portal-policy.ts` shows its use. An entry of `via` is a field id or `{ field, action }` (`docs/contracts/permissions.md` 1.3): read both; the target's rule that must be tied is that of the entry's action.
- `$t(words:` anywhere but in a language map or the strings inside a page's `settings` is `word_out_of_place`; a word or form that does not exist is `unknown_word`; a text of a language map that has more than 200 characters when each word counts 40 is `too_long`. `words` of the answer is true when any stands in the layer.
- `parseBaseManifest(file, doc)` checks `{ when }` of a base's `template.json` by the same rules for `when`; keys `<role id>:<type id>` are for a base only.
- The samples, made for the tests that follow: `alpha` has a record type in JSON storage, a reference to a contact-like type of the base left out (it needs nothing), pages with a node under `when: ["beta"]`, a field with `options` `unit.classes` and one with `unit.states`, texts with words in every place where they may stand, a menu item, a workflow, a view, `extensible` with the field of the class, an `admins` role with a tag rule, a `choose` role that also names a type of `beta`. `beta` has a typed table (`rt_sample`, storage `table`, with its columns as `packages/records/src/testing.ts` describes that type), `requires: { alpha: 1 }`, a `portal` role with one direct rule and one by `via`, and `tables: ["rt_sample"]`. Ids once from `newId()`, then permanent. Keys begin with the module's key.
- `support.ts`: `sampleModule(name)`, `sampleRaw(name, version?)` as `RawLayer`, `sampleRefs`, and a change helper that clones a sample and changes one thing.
- Reuse: `FEATURE_KEYS` for the feature keys, `TENANT_TABLES` (`packages/db/src/tenant-tables.ts`), `wordsIn`, `MODULE_RANKS`, and `samplePack()` with `sampleModules()` of `@erp/industry-packs/testing`. `packObjects(pack, modules)` puts the fields of `samplePack()` on the types whose neutral key is `unit` and `work_order`: so `types` of `alpha` names one of its types `unit`, with its class field under `extensible` (`{ "unit": { "class": "<key of the field>" } }`, the shape of `ModuleRef`), and the fields for `work_order` stay without a type, which is the case "a type that is not there".
- Panels on a record's page (TIP14) are code (`registerRecordPanel`), not configuration: `module.json` has no member for them. A page of a layer may hold the block `module_panels` like any other block.
- `rt_sample` (`packages/records/src/model/typed-tables/sample.ts`) is a typed table without `mapAll`. The case with `mapAll` uses `invoiceDoc` of `packages/records/test/documents/support.ts`, as `packages/config/test/typed-tables.test.ts` does; `beta` keeps `rt_sample`.
- **One function for the rule of `for: "admins"` roles**, exported from `module-file.ts`: `adminsRoleFaults(role, { ownTypeIds, taggedTypes })`: no `grants`, rules only for the manifest's own types, a tag only when every field that carries it is on one of them. `parseModule` uses it on the file; TIP8S09 and S10 use the same one on the role as it is **published and effective** (a company may have changed it), before the system gives it.

## Tests, by title

The titles are the text of the `it`, not of its `describe`; the counts are minimums the gate counts. A test file stays at most at 1.5 s per test alone.

- `sound:` 4 (alpha, beta, beta with alpha's list, a base manifest)
- `refused: <code> …` 26: one for each of the 20 codes, and six more: `missing_ref` for a role object without its entry, for an entry without its object, and in `extensible`; `foreign_type` for a tag; `audience_mismatch` the other way round; `unknown_table` for a name with a quote. `every code has a case` 1
- `portal:` 12 (direct `eq`; `and` with it; `or` around it; `not`; `ne`; the operand on the other side; `via` whose type is tied; `via` whose type is open; a circle of `via`; allow without any condition; a foreign type; a `false` rule passes)
- `admins rule:` 4 (the shared function on an effective role: sound; with `grants`; with a rule on another type; with a tag that also stands on a field of another type)
- `admins:` 5 (own type; foreign type; tag on an own field; tag of no own field; a tag rule on a foreign type)
- `word:` 6 (a workflow's text, a number pattern, a page's setting, a nav label, unknown form, 201 characters with words counted)
- `never throws:` 1 (property: 300 changed samples, any JSON in any place)

## Working on this machine

- `pg_ctlcluster 16 main start` first. The gate's checks are printed by `node -e "for(const c of require('./autobuild/plan.json').steps.find(s=>s.id==='TIP8S03').checks)console.log(c.cmd||c)"`.
- Before the whole verify: `node tools/db/ensure.mjs`, then `pnpm typecheck`, `pnpm lint` and `pnpm check` side by side (one command each, in the background, each with its log); after them, alone, this step's tests in one vitest run and its small checks, once. A vitest or KPI run never stands beside those three or beside another one: tests that measure time go red that way. Never drop a test to be faster. After the verify: the report. The checks that read the report or the log are the gate's, not yours.
- Last of all one whole verify, started detached: `mkdir -p .tmp && rm -f .tmp/tip8s03-verify.log && nohup setsid sh -c 'pnpm verify; echo "TIP8S03 verify exit $?"' > .tmp/tip8s03-verify.log 2>&1 < /dev/null &`. It took about 88 minutes here on 29 and 30 December 2026. Wait with **one** command run in the background (it may last longer than the ten minutes of a command in front; give it two hours) and do nothing until it ends: `until tail -n 1 .tmp/tip8s03-verify.log | grep -q "^TIP8S03 verify exit "; do sleep 15; done; tail -n 3 .tmp/tip8s03-verify.log`.
- **While the whole verify runs, start nothing that uses the processors and change no file.** Only after exit 0 write `Verify: exit 0` alone on a line and `Verify time: <s> s` into the report. A change of any file outside `autobuild/` and `docs/` after it needs a new one: the gate compares the times.
- When it fails: in your own work, repair it. Elsewhere, run that file alone; if it passes alone, run the whole verify again, three full runs in all at most (exit 0 of a whole run stays required); name each red file and its run in the report. After the third red run, or when the file fails alone too, the report ends with `STATUS: BLOCKED` and the reason. Never skip, retry in code, raise a limit or loosen a test or check. Stop only processes you started.
- Under `autobuild/` write only `autobuild/reports/TIP8S03.md`, with a line `Rule 14:` (what was searched before a generic piece was written, or "nothing generic, no search") and findings for others as `TIP8-F03-<n>` under `For the chain session:`. No commit, no push, nothing online.
- Decisions, and every choice no brief settles: `docs/DECISIONS.md`, end of `## Final build, track TIP8`, one line each, starting `- TIP8S03:`.
- Neutral words only, in code, data, keys and tests of this product: no industry's word (car, boat, workshop …) outside `packages/industry-packs/{packs,fixtures}`. Keys that come from data are read with `Object.hasOwn` or a `Map`. `await fc.assert(...)`.
- Where this brief and `docs/design/part-48.md` differ, this brief holds; name the difference in the report.
- Reviewer: never run a whole `pnpm verify`, whatever `autobuild/RULES.md` (rule 4 for reviewers) says. After a change run this step's own tests, and `pnpm typecheck`, `pnpm lint`, `pnpm check` side by side; list each changed frozen file by its full path in the review report.

## Done when

- `packages/config/test/layers/module-file.test.ts` passes with the counts above
- both samples parse without a fault, and `stackIssues` of each alone names only missing references that its `when` or `requires` explains (a test says which)
- `MODULE_KEYS` already holds `agreements` (48), `campaigns` (85) and `market` (87): checked, no line added, said in the report
- `pnpm verify` exits 0, run by you as above, and the report says so

## Out of scope

- Reading folders and publishing (TIP8S14); comparing with an earlier version (TIP8S14); composing (TIP8S04).
