# TIP8S14: Publishing modules and packs

## Outcome

`pnpm seed:templates` publishes `templates/modules/<key>` and packs like `crm`: checked on every stack they can stand in, only when they changed, and refused when they take something back. `pnpm check` does the same for the files (`module-layers`). Staff can copy a base, and cannot edit a module.

Needs of a later part of TIP1: none, to build it or to pass its gate: the folder of packs is read when it is there. The real packs, `shippedPacks()` and the check `neutral-words` come with a later head; what they show is looked at when it is merged.

## Read

- `autobuild/RULES.md`; `autobuild/SPEC.md`: "Rules that hold for every step" and Q48.809
- `docs/design/part-48.md` lines 65 to 66 (D4), 79 to 84 (D7, D8), 102 (D14), 325, 331 to 333, 611 to 633 (10.3)
- `tools/seed/templates.mjs` whole (224 lines; `oneWayMembers`, `refusedMembers`, `--new-build-serves`), `tools/seed/template-order.test.ts`, `tools/seed/index.mjs` around 360, `tools/seed/crm-seed.test.ts`; every reader of `templateFolders` (grep in `tools`, `packages/*/test`, `e2e`)
- `packages/server-admin/src/config/template-store.ts` whole, `change-sets.ts`; `packages/server-admin/test/contract/templates.test.ts` (frozen); `packages/api-contract-admin/src/contract.ts` 365 to 411; `docs/contracts/configuration.md` section 9
- `packages/industry-packs/src/index.ts` (`checkPack`, `packObjects`, `packRefs`), `src/check/` for the codes against the version before; `packages/config/src/{module-file,compose}.ts`, `packages/config/src/server/testing.ts`
- a check with fixtures (`tools/checks/one-layer-door.mjs`, `tools/checks/index.json`)

## Owns

`tools/seed/templates.mjs`; new `packages/server-admin/src/config/{publish-layers,module-changes}.ts` and lines in `template-store.ts`; `change-sets.ts` where it checks a base; `templates.copy` and the new members of `templates.list` and `.get` (contract and procedure); new `tools/checks/module-layers.mjs` with fixtures and its line; `packages/server-admin/test/layers/publish.test.ts`, `tools/seed/layers.test.ts`; `templates/modules/README.md` (three lines: what goes here).

## Do not change

No file of TIP1 (the list in `autobuild/SPEC.md`, "What TIP1 owns"): a fault there is a finding for the chain session. Everything under `protect` of this step in `autobuild/plan.json`; existing tests and checks; nothing in `templates/crm`.

## Interfaces and rules

- **The reader first**: `templates/modules/` would be read as a template today. `templateFolders` skips `modules`; `moduleFolders` reads it in the order of `rank`. All readers of `templateFolders` keep their answers.
- Order: bases, modules by rank, packs. Packs are read from `packages/industry-packs/packs/*.json` when that folder is there (it comes with a later part of TIP1, with an `index.ts` beside the files, which is not read; without the folder nothing happens and nothing fails). A base's `template.json` may hold `when`, stored as its `manifest`.
- `publishLayer(conn, actor, { kind, …, refs? })`: `refs` (as in `composeStack`), which the seed function takes too, is for tests of the samples only; the command `pnpm seed:templates` and the check `module-layers` never pass it. modules and packs never have a draft edited by staff here; one transaction writes version, `doc`, `manifest` (with `words` set by code) or `pack`. Unchanged content publishes nothing: twice gives nothing new.
- `rev`: `packObjects` always gives 1, and a module's file holds none. The publisher sets it: an object equal to the one before keeps its `rev`, a changed one gets it plus 1, a new one 1. `opsBetween` gives that for a draft; use one rule for both.
- **Checked at publishing**, with `stackIssues` and `changeIssues` on composed stacks: a module on the base with what it requires, then with every optional module of its `when`, once more without each, without a pack and with each published pack; a base with a `when` with and without; a pack with every published module it names. At most 100 formulas on a record type is part of `stackIssues`; do not test it apart. Modules it could stand with are read once, not per stack.
- **Nothing taken back** (`module-changes.ts`, pure): against the version before, a type, field, role or option id that is gone is `removed_type`, `removed_field`, `removed_role`, `removed_option`; `key` changed `key_changed`, `rank` `rank_changed`, a type's key in `types` `type_changed`. `features` and `when` may grow and change. Retired is allowed.
- **"There is none" and "could not be read" are different**: `checkPack(pack, before, refs)` with `before` undefined means "not given" and skips the comparison. So the first version passes no `before` only after the database said that there is none; a version that cannot be read or parsed stops the publishing (`before_unreadable`).
- What passes by design is **shown to a person**: a new label of an option or class, another `unitOf`, a field newly in `publicFields`. `publishLayer` answers `notes: { path, what }[]`; the seed prints them; TIP13 shows them. Nothing about `post_kinds`, which needs the pack's key in `PackRefs`: a finding for TPO9.
- A pack in the database whose newest published `pack` equals the starter it came from takes the new starter by itself; one that staff changed answers `starter_has_changes` and is not touched. Equality is by canonical JSON against the versions the seed published (`published_by` null), not against the file of today.
- `templates.copy({ templateId, key, name })`: a new base with the newest published document **and its manifest**, **the same object ids**, no draft; only for kind `base` (`not_a_base`); right `templates.write`; audit row as `createTemplate`. Any draft write to a module's template is refused `module_is_code`, in the store, so change sets and every procedure meet it; for a pack `pack_is_a_document`.
- `module-layers` in `pnpm check`: the same functions over the files alone, plus ids unique over all folders and `crm`, keys unique per kind over all modules and `crm`, every pair of modules sound, and against the version in git's merge base with `origin/main` when it is there, else only a note. At most 10 s on this tree; with no module it passes. Fixtures: two modules with one id, one key twice, a removed field, a rank changed, one good.
- What `checkPack` does today, tried on 29 December: `before` undefined skips the comparison, `null` or an unreadable value answers `@before format`. So the publisher needs no repair in TIP1; it only never turns "could not be read" into undefined.
- The seed command refuses a version with a new one-way member (`via.action`) until `--new-build-serves`. Modules and packs go through the same question, and `manifest` and `pack` of a kind an old build does not know are only published after the build that reads them serves: say it in the line for `docs/RUNBOOK.md` that you hand to TIP8S19.
- `templates.aiPropose` (`packages/server-admin/src/procedures/templates-ai.ts`) proposes on a draft: for a module it is refused like the draft itself. `templates/crm/intake` is a folder inside a template, not a template.
- **A base keeps its manifest through the staff editor.** Today `saveTemplateDraft` writes `doc` alone and `publishTemplateVersion` only the state, so the next version of `crm` would lose `when`. The store takes the newest published manifest into a base's draft, sets `words` anew from the document, and drops nothing in silence: a `when` that names an object the draft removed is an issue of the draft (`missing_ref`).
- **A base is checked as it is used.** `templateDraftIssues` looks at the raw document alone, where a workflow under `when` that names a module's type is `missing_ref` for ever. For a base with a `when` it checks the composed stacks instead: without any module, and with each module it names (with what that requires); for one without a `when` nothing changes, not even the number of statements. Change sets use the same function (`change-sets.ts` 331 to 360 and 460).
- The seed compares the manifest as well as the document: `ops.length === 0` alone no longer means unchanged.
- For the pages of TIP8S15: `templates.list` and `.get` answer `kind`, `archivedAt`, `starterHasChanges` (false but for a pack), and for a module `rank`, `requires`, `features` and `roles: { id, name, for }[]` (`templateSummarySchema`, line 343); null for the others.

## Tests, by title

The titles are the text of the `it`, not of its `describe`; the counts are minimums the gate counts. A test file stays at most at 1.5 s per test alone.

- `seed:` 9 (first run; second run nothing; one changed text: one version, `rev` of that object only; order by rank; no folder of packs; a pack; a folder `modules` is no template; a fault publishes nothing at all of that layer; two seeds at once)
- `taken back:` 9 (each code; retired passes; new passes; `features` and `when` grow)
- `before:` 4 (none; unreadable stops; not published yet; a draft does not count)
- `stacks:` 6 (sound alone, not with an optional module; not without it; a base's workflow; a pack's field on a type of no module; 101 formulas; a text too long with a pack whose word has 40 characters, made from `samplePack()`)
- `starter:` 4 (untouched follows; changed does not; changed back by hand; first)
- `copy:` 4 (ids kept and a module fits on it; a module refused; key taken; no right); `code:` 3 (draft save, change set, publish on a module)
- `notes:` 3
- `base manifest:` 7 (staff publish a draft of a base with `when`: the next version has it; `words` made anew when a text with a word goes or comes; a workflow under `when` that names a module's type can be published; the same by a change set; a fault that shows only without the module is refused; the seed publishes a change of `when` alone, once; a copy has it)
- `library data:` 4 (a module: rank, `requires`, features, roles; a pack with `starterHasChanges`; an archived one; a base)

## Working on this machine

- `pg_ctlcluster 16 main start` first. The gate's checks are printed by `node -e "for(const c of require('./autobuild/plan.json').steps.find(s=>s.id==='TIP8S14').checks)console.log(c.cmd||c)"`.
- Before the whole verify: `node tools/db/ensure.mjs`, then `pnpm typecheck`, `pnpm lint` and `pnpm check` side by side (one command each, in the background, each with its log); after them, alone, this step's tests in one vitest run and its small checks, once. A vitest or KPI run never stands beside those three or beside another one: tests that measure time go red that way. Never drop a test to be faster. After the verify: the report. The checks that read the report or the log are the gate's, not yours.
- Last of all one whole verify, started detached: `mkdir -p .tmp && rm -f .tmp/tip8s14-verify.log && nohup setsid sh -c 'pnpm verify; echo "TIP8S14 verify exit $?"' > .tmp/tip8s14-verify.log 2>&1 < /dev/null &`. It took about 88 minutes here on 29 and 30 December 2026. Wait with **one** command run in the background (it may last longer than the ten minutes of a command in front; give it two hours) and do nothing until it ends: `until tail -n 1 .tmp/tip8s14-verify.log | grep -q "^TIP8S14 verify exit "; do sleep 15; done; tail -n 3 .tmp/tip8s14-verify.log`.
- **While the whole verify runs, start nothing that uses the processors and change no file.** Only after exit 0 write `Verify: exit 0` alone on a line and `Verify time: <s> s` into the report. A change of any file outside `autobuild/` and `docs/` after it needs a new one: the gate compares the times.
- When it fails: in your own work, repair it. Elsewhere, run that file alone; if it passes alone, run the whole verify again, three full runs in all at most (exit 0 of a whole run stays required); name each red file and its run in the report. After the third red run, or when the file fails alone too, the report ends with `STATUS: BLOCKED` and the reason. Never skip, retry in code, raise a limit or loosen a test or check. Stop only processes you started.
- Under `autobuild/` write only `autobuild/reports/TIP8S14.md`, with a line `Rule 14:` (what was searched before a generic piece was written, or "nothing generic, no search") and findings for others as `TIP8-F14-<n>` under `For the chain session:`. No commit, no push, nothing online.
- Decisions, and every choice no brief settles: `docs/DECISIONS.md`, end of `## Final build, track TIP8`, one line each, starting `- TIP8S14:`.
- Neutral words only, in code, data, keys and tests of this product: no industry's word (car, boat, workshop …) outside `packages/industry-packs/{packs,fixtures}`. Keys that come from data are read with `Object.hasOwn` or a `Map`. `await fc.assert(...)`.
- Where this brief and `docs/design/part-48.md` differ, this brief holds; name the difference in the report.
- Reviewer: never run a whole `pnpm verify`, whatever `autobuild/RULES.md` (rule 4 for reviewers) says. After a change run this step's own tests, and `pnpm typecheck`, `pnpm lint`, `pnpm check` side by side; list each changed frozen file by its full path in the review report.

## Done when

- the named tests pass; `templates.test.ts` (frozen) passes with no line changed
- `pnpm seed:templates` on a fresh test database, twice: the second run publishes nothing (a test does it with the samples as extra folders and `sampleRefs`)
- `node tools/checks/module-layers.mjs` passes on the tree and `pnpm check:selftest` covers its fixtures
- `templates/crm` is unchanged
- `pnpm verify` exits 0, run by you as above, and the report says so

## Out of scope

- Any real module or pack; the pack editor (TIP13); a rollout after a seed; `offered_to` (TIP4, TIP13).
