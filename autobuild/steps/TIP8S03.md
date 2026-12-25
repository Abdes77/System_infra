# TIP8S03: Manifest and sample modules

## Outcome

`parseModule` reads a `module.json` with its objects and answers every fault with a path and a code, and `parseBaseManifest` reads the `when` of a base. Two sample modules, `alpha` and `beta`, stand in `packages/config/fixtures/modules/` and are used by every later test of this track.

## Read

- `autobuild/RULES.md`; `autobuild/SPEC.md`: "Rules that hold for every step" and Q48.802 and Q48.812
- `docs/design/part-48.md` lines 611 to 633 (10.3), 40 to 80 (D2 to D7), 323 to 334 (4.2), 845 to 854 (section 18, the `module.json` point)
- `packages/config/src/contract.ts` (`ModuleFile`, `LayerManifest`, `BaseManifest`, from TIP8S01); `packages/config/src/portal.ts` (`isPortalRole`), `packages/config/src/portal-policy.ts`, `packages/config/src/features.ts` (`FEATURES`)
- `packages/config/src/format/{schema,document,stack}.ts` (`parseConfigDoc`, `stackIssues`)
- `packages/industry-packs/src/lists.ts` (`MODULE_RANKS`), `src/words/resolve.ts` (`wordsIn`), `src/words/index.ts` (`WORDS`)
- `templates/crm/template.json` and one file of `templates/crm/objects` (the form of an objects file); `packages/db/migrations/tenant/0004_records.sql` (`rt_sample`); `packages/db/src/tenant-tables.ts`

## Owns

New `packages/config/src/module-file.ts` with its lines in `src/index.ts`; `packages/config/fixtures/modules/{alpha,beta}/{module.json,objects/*.json}`; `packages/config/test/layers/{module-file.test.ts,support.ts}`.

## Do not change

Everything under `protect` of this step in `autobuild/plan.json`; existing tests and checks; nothing in `templates/crm`.

## Interfaces and rules

- `parseModule(input: { file: unknown; objects: unknown }, refs: ModuleRefs): { module: ModuleFile; doc: ConfigDoc; words: boolean } | { faults: ModuleFault[] }`, pure, never throws, all faults at once, sorted by path. `ModuleRefs = { ranks: Record<string, number>; features: readonly string[]; tables: readonly string[]; requires: Record<string, Record<string, number>> }`; the caller gives `MODULE_RANKS`, `FEATURES` and the keys of `TENANT_TABLES`, tests give their own, so `alpha` (rank 11) and `beta` (rank 12) need no line in a real list. `ModuleFault = { path, code, message? }` with a closed list `MODULE_FAULT_CODES`.
- Refused: a member that is not in the schema (`unknown_member`, strict Zod schema); a rank that differs from `refs.ranks[key]` (`rank_changed`) or used by two keys there (`duplicate_rank`); a feature key that does not exist (`unknown_feature`); a table that is not one word of `^[a-z][a-z0-9_]{0,62}$` and a key of `refs.tables` (`unknown_table`: TIP8S06 puts it into SQL); `when`, `types`, `options`, `roles`, `extensible` that name nothing of the layer (`missing_ref`); a list of the pack that is not `unit.classes` or `unit.states` (`unknown_list`); a field under `options` that is no `choice` or has no options of its own (`invalid_options`: its own are the neutral ones); `requires` in a circle, itself included (`circular`); an object with `base` or `removed` (`invalid_base`); a key beginning with `x_` (`reserved_key`).
- Roles: `grants` present (`role_grant`), whatever it holds; `for: "admins"` with a rule for a type not in `types`, or a rule for a tag that no own field carries (`foreign_type`); a role object without its entry in `roles`, or the other way round (`missing_ref`); `for: "portal"` without `audience: "portal"` or the other way round (`audience_mismatch`).
- **Portal roles** (T20B is in `main`, so the full rules hold and there is no `portal_not_available`): rules only for types of this file (`foreign_type`); every rule that allows is tied to `user.portalRecord`: its `when` is `eq` of one of the type's reference fields with it, or an `and` with such a comparison among its direct parts, or it has no `when` and only `via` entries whose types have, in the same role, a read rule that meets this (a circle of `via` alone does not). Anything else, an `or` around it, a `not`, or `when` beside `via`, is `portal_rule_open`. Read in `portal-policy.ts` how the operand is written; do not guess it.
- `$t(words:` anywhere but in a language map or the strings inside a page's `settings` is `word_out_of_place`; a word or form that does not exist is `unknown_word`; a text of a language map that has more than 200 characters when each word counts 40 is `too_long`. `words` of the answer is true when any stands in the layer.
- `parseBaseManifest(file, doc)` checks `{ when }` of a base's `template.json` by the same rules for `when`; keys `<role id>:<type id>` are for a base only.
- The samples, made for the tests that follow: `alpha` has a record type in JSON storage, a reference to a contact-like type of the base left out (it needs nothing), pages with a node under `when: ["beta"]`, a field with `options` `unit.classes` and one with `unit.states`, texts with words in every place where they may stand, a menu item, a workflow, a view, `extensible` with the field of the class, an `admins` role with a tag rule, a `choose` role that also names a type of `beta`. `beta` has a typed table (`rt_sample`, storage `table`, with its columns as `packages/records/src/testing.ts` describes that type), `requires: { alpha: 1 }`, a `portal` role with one direct rule and one by `via`, and `tables: ["rt_sample"]`. Ids once from `newId()`, then permanent. Keys begin with the module's key.
- `support.ts`: `sampleModule(name)`, `sampleRaw(name, version?)` as `RawLayer`, `sampleRefs`, and a change helper that clones a sample and changes one thing.

## Tests, by title

The titles are the text of the `it`, not of its `describe`; the counts are minimums the gate counts. A test file stays at most at 1.5 s per test alone.

- `sound:` 4 (alpha, beta, beta with alpha's list, a base manifest)
- `refused: <code>` at least one per code of `MODULE_FAULT_CODES`, and a test that every code has a case (24)
- `portal:` 12 (direct `eq`; `and` with it; `or` around it; `not`; `ne`; the operand on the other side; `via` whose type is tied; `via` whose type is open; a circle of `via`; allow without any condition; a foreign type; a `false` rule passes)
- `admins:` 5 (own type; foreign type; tag on an own field; tag of no own field; a tag rule on a foreign type)
- `word:` 6 (a workflow's text, a number pattern, a page's setting, a nav label, unknown form, 201 characters with words counted)
- `never throws:` 1 (property: 300 changed samples, any JSON in any place)

## Working on this machine

- `pg_ctlcluster 16 main start` first. Your checks: `node -e "for(const c of require('./autobuild/plan.json').steps.find(s=>s.id==='TIP8S03').checks)console.log(c.cmd||c)"`. Run them all before the full verify.
- Last of all one full verify, in the background, since it takes 50 to 60 minutes: `mkdir -p .tmp && rm -f .tmp/tip8s03-verify.log && nohup sh -c 'pnpm verify; echo "TIP8S03 verify exit $?"' > .tmp/tip8s03-verify.log 2>&1 &`. Wait with `timeout 540 sh -c 'until tail -n 1 .tmp/tip8s03-verify.log | grep -q "^TIP8S03 verify exit "; do sleep 10; done'`, again and again (one command may take ten minutes at most).
- **The machine is shared by the tests: while the full verify runs, start nothing that uses the processors and change no file.** Only after exit 0 write `Verify: exit 0` alone on a line and `Verify time: <s> s` into the report. A change after it needs a new one.
- When it fails: in your own work, repair it. Elsewhere, run that file alone; if it passes alone, one second full run at most, else the report ends with `STATUS: BLOCKED` and the reason. Never skip, retry in code, raise a limit or loosen a test or check. Stop only processes you started.
- Under `autobuild/` write only `autobuild/reports/TIP8S03.md`, with a line `Rule 14:` (what was searched before a generic piece was written, or "nothing generic, no search") and findings for others as `TIP8-F03-<n>` under `For the chain session:`. No commit, no push, nothing online.
- Decisions, and every choice no brief settles: `docs/DECISIONS.md`, end of `## Final build, track TIP8`, one line each, starting `- TIP8S03:`.
- Neutral words only, in code, data, keys and tests of this product: no industry's word (car, boat, workshop …) outside `packages/industry-packs/{packs,fixtures}`. Keys that come from data are read with `Object.hasOwn` or a `Map`. `await fc.assert(...)`.
- Where this brief and `docs/design/part-48.md` differ, this brief holds; name the difference in the report.
- Reviewer: do **not** run the full `pnpm verify`, whatever your general instructions say; run this step's checks after a change and list each changed frozen file by its full path in the review report.

## Done when

- `packages/config/test/layers/module-file.test.ts` passes with the counts above
- both samples parse without a fault, and `stackIssues` of each alone names only missing references that its `when` or `requires` explains (a test says which)
- `MODULE_KEYS` already holds `agreements` (48) and `campaigns` (85): checked, no line added, said in the report
- `pnpm verify` exits 0, run by you as above, and the report says so

## Out of scope

- Reading folders and publishing (TIP8S14); comparing with an earlier version (TIP8S14); composing (TIP8S04).
