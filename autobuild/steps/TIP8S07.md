# TIP8S07: The rollback that refuses

## Outcome

A rollback that would take data of a module or a pack out of sight is refused in both stores, whoever asks for it, with a sentence a person understands: when a layer leaves, and when it goes back to a lower version that lacks what holds the data.

Needs of a later part of TIP1: none; what is held in this branch (TIP1S01 to S07, S15, S16) is enough.

## Read

- `autobuild/RULES.md`; `autobuild/SPEC.md`: "Rules that hold for every step" and Q48.805
- `docs/contracts/configuration.md` 7.5, 7.15, 7.16
- `docs/design/part-48.md` lines 41 to 54 (D2), 328 (stores)
- `packages/config/src/server/tenant-store.ts` 768 to 822 (`rollback`), `object-store.ts` 622 to 673 (`rollback`), `turn.ts`, `store.ts` (the dispatcher), `layers.ts` (`rawLayersOf`), `contract.ts` there (`RollbackInput`, the check)
- `packages/db/src/tenant-db.ts` 67 to 127 (limits of a transaction) and where a statement's time limit is set (about 659); `packages/records/src/store/get.ts` around 87 (`tableOf`), `packages/records/package.json` (exports), `.dependency-cruiser.cjs` 132 to 151 and 416 to 423; `tools/checks/record-tables.mjs`
- `packages/builder/src/store.ts` 66 to 134 (`PUBLISH_ISSUES`, `publishIssueText`, `describeError`), `packages/builder/src/versions/VersionsSection.tsx` 65 to 113; `apps/admin/src/routes/upgrades/rollback.tsx`; `packages/server/src/procedures/publishing.ts` 340 to 380; `packages/server/src/emails/text.ts` 26 to 45
- the reports of TIP8S06b and TIP8S09

## Owns

New `packages/config/src/server/layer-data.ts`; `rollback` in both stores; new `packages/records/src/presence.ts` with the export `@erp/records/presence` and the lines in `.dependency-cruiser.cjs`; new `packages/server/src/industry/layer-data-text.ts` with its line in `industry/index.ts` and its four callers; the texts in the catalogs; the branch in the builder and in the staff undo page that shows them; tests `packages/config/test/layers/rollback.test.ts`, `packages/server/test/industry/layer-data-text.test.ts`, and a component test beside each of the two pages.

## Do not change

No file of TIP1 (the list in `autobuild/SPEC.md`, "What TIP1 owns"): a fault there is a finding for the chain session. Everything under `protect` of this step in `autobuild/plan.json`; existing tests and checks; nothing in `templates/crm`.

## Interfaces and rules

- `leavingLayersWithData(db, from: Pin[], to: Pin[], { mode: 'full' | 'indexed', tx? }): Promise<LayerData[]>`, `LayerData = { key, name, kind, count: number | null }`. A module: a row of one of its types, or of a table in `tables`; a pack: a unit whose class field (named by `extensible` of a pinned module) holds one of its classes, or a value in one of its fields. Not leaving: a pack that only stops being the active one.
- **A lowered pin asks too.** For a module or a pack that stays with a lower version (`from` 2, `to` 1), the question is about what the higher version has and the lower one lacks: record types, `tables`, fields of its types, a pack's classes and fields; found by comparing the two raw layers from `rawLayersOf`. For a field: any value in it. The base keeps today's behaviour. An upgrade that brought a type, a record in it, then the undo of that upgrade: refused.
- **Mode full**, before `commitChange` opens: per leaving layer one read of its own with a statement limit of 4 s, first the questions an index answers, then the scan. A read that ends on the limit is caught (by its SQL state, no other error) and is "has data" with `count: null`. The count stops at 1,000 (`more than 1,000`).
- **Mode indexed**, under the lock of the state row, in the change's own transaction, no scan: `exists` over the index of the type, of the class. A layer that has data now is refused like before. **The full reads are for one published version**: remember it, and when the state row names another one under the lock, end the change and start again with new reads, three times at most, then `stale_base`. `builder.rollback` takes the version its caller saw since main ebb138158a, as an input that may be missing (`procedures/publishing.ts`): where it is given its refusal stays first; where it is missing this is the only guard.
- Deleted rows count (they are restorable). The indexes on record types leave deleted rows out, so the indexed questions see live rows only and the full read finds the deleted ones; the later look of TIP8S11 asks everything again. Write this into the decisions.
- `@erp/records/presence`: `presenceOf(tx, schema, { typeId, live: boolean })` and `valueCount(tx, schema, { typeId, fieldIds, limit })`, reading ids only, never a value, `tenant_id` first in every condition. Config may import this entry in `src/server/layer-data.ts` alone. A name of a table from a manifest goes into SQL only when it is a key of `TENANT_TABLES`, quoted.
- The refusal is `LayerHasDataError extends ValidationError` in `packages/config`: one issue per layer, path `pins.<layer key>`, code `layer_has_data`, with the members `{ key, name, kind, count }` and **no sentence**: `packages/config` may import neither the server nor the catalogs (`.dependency-cruiser.cjs`). One function in the server makes the sentence, `layerHasDataText(error, languages)` in `packages/server/src/industry/layer-data-text.ts`, with `catalogText` (`packages/server/src/emails/text.ts` 26), and puts it into `message` of each issue. Its callers, all of them: `packages/server/src/procedures/publishing.ts` (the builder), and in `packages/server-admin/src`: `procedures/tenant-config.ts`, `config/upgrade.ts` (`rollbackUpgrade`), `fleet/rollouts/control.ts` (`rollbackRollout`). A test names the callers.
- The sentences. Module: "You cannot go back to this version. It is from before {{name}} was added, and it has {{count}} entries. Choose a later version, or switch {{name}} off. Nothing is deleted then." A module that would only be lowered: "You cannot go back to this version. It has no place for {{count}} entries of {{name}}. Choose a later version." Pack: "Going back would hide {{count}} entries. Choose {{name}} again instead." The builder and the staff page show this sentence, not `path: code`. No text of a record goes into it, and the count goes only to someone who may roll back.
- The caller's check (`runPublishCheck`) keeps its place after the refusal and its frozen tests. `expectedVersion` stays first. A rollback that takes no pin away and lowers none asks nothing and costs no query more.
- `presence.ts` stands in `packages/records/src/`, not in `store/`: the folder rules match `packages/records/src/<name>`. Add `'presence'` to the `subs` of the one `T('records', …)` of `packages/config` and a rule of its own that allows it from `src/server/layer-data.ts` only (pattern: `config-parser-only-in-workflow-check`).
- Both stores take the turn of the configuration (`takeConfigTurn`, `turn.ts`) before they lock the state row, and record writes wait for it. So the full reads come before the change opens and the indexed ones stay short.
- `describeError` shows a text only for codes in `PUBLISH_ISSUES`, else the general message and `path: code`; `apps/admin/src/routes/upgrades/rollback.tsx` reads only the code of the error. Both get a branch that shows the `message` of a `layer_has_data` issue.
- `packages/server/test/procedures/builder-rollback-features.test.ts` rolls back between versions of a base that is pinned from the start; that goes on as today (TIP8-F06-2).

## Tests, by title

The titles are the text of the `it`, not of its `describe`; the counts are minimums the gate counts. A test file stays at most at 1.5 s per test alone.

- `refused: storage 1 <case>` and `refused: storage 2 <case>`, 13 each: one record; one deleted record; a row in a table; a unit of a class; a value of a pack's field; two layers; a limit of the statement (`count` null); a record saved between the two looks; another error stays an error; **a lowered module whose new type has a record; a lowered module whose new field has a value; a lowered pack whose new class has a unit; a version published between the full reads and the lock, which brings a layer with data**
- `allowed: storage 1 <case>` and `allowed: storage 2 <case>`, 6 each: no data; only the active pack changes; data of another company; no pin leaves and no question is asked (statements counted); a lowered module without data in what is new; a lowered base, as today
- `sentence:` 6 (module, lowered module, pack, without a number, shown by the builder's versions list, shown by the staff undo page); `callers:` 1 (the four, compared with a grep of the tree)

## Working on this machine

- `pg_ctlcluster 16 main start` first. The gate's checks are printed by `node -e "for(const c of require('./autobuild/plan.json').steps.find(s=>s.id==='TIP8S07').checks)console.log(c.cmd||c)"`.
- Before the whole verify: `node tools/db/ensure.mjs`, then `pnpm typecheck`, `pnpm lint` and `pnpm check` side by side (one command each, in the background, each with its log); after them, alone, this step's tests in one vitest run and its small checks, once. A vitest or KPI run never stands beside those three or beside another one: tests that measure time go red that way. Never drop a test to be faster. After the verify: the report. The checks that read the report or the log are the gate's, not yours.
- Last of all one whole verify, started detached: `mkdir -p .tmp && rm -f .tmp/tip8s07-verify.log && nohup setsid sh -c 'pnpm verify; echo "TIP8S07 verify exit $?"' > .tmp/tip8s07-verify.log 2>&1 < /dev/null &`. It took about 88 minutes here on 29 and 30 December 2026. Wait with **one** command run in the background (it may last longer than the ten minutes of a command in front; give it two hours) and do nothing until it ends: `until tail -n 1 .tmp/tip8s07-verify.log | grep -q "^TIP8S07 verify exit "; do sleep 15; done; tail -n 3 .tmp/tip8s07-verify.log`.
- **While the whole verify runs, start nothing that uses the processors and change no file.** Only after exit 0 write `Verify: exit 0` alone on a line and `Verify time: <s> s` into the report. A change of any file outside `autobuild/` and `docs/` after it needs a new one: the gate compares the times.
- When it fails: in your own work, repair it. Elsewhere, run that file alone; if it passes alone, run the whole verify again, three full runs in all at most (exit 0 of a whole run stays required); name each red file and its run in the report. After the third red run, or when the file fails alone too, the report ends with `STATUS: BLOCKED` and the reason. Never skip, retry in code, raise a limit or loosen a test or check. Stop only processes you started.
- Under `autobuild/` write only `autobuild/reports/TIP8S07.md`, with a line `Rule 14:` (what was searched before a generic piece was written, or "nothing generic, no search") and findings for others as `TIP8-F07-<n>` under `For the chain session:`. No commit, no push, nothing online.
- Decisions, and every choice no brief settles: `docs/DECISIONS.md`, end of `## Final build, track TIP8`, one line each, starting `- TIP8S07:`.
- Neutral words only, in code, data, keys and tests of this product: no industry's word (car, boat, workshop …) outside `packages/industry-packs/{packs,fixtures}`. Keys that come from data are read with `Object.hasOwn` or a `Map`. `await fc.assert(...)`.
- Where this brief and `docs/design/part-48.md` differ, this brief holds; name the difference in the report.
- Reviewer: never run a whole `pnpm verify`, whatever `autobuild/RULES.md` (rule 4 for reviewers) says. After a change run this step's own tests, and `pnpm typecheck`, `pnpm lint`, `pnpm check` side by side; list each changed frozen file by its full path in the review report.

## Done when

- the tests pass with the counts above
- `node tools/checks/record-tables.mjs`, `imports` and `frozen` pass
- the tests of `packages/config`, builder rollback and staff upgrades pass unchanged otherwise
- `pnpm verify` exits 0, run by you as above, and the report says so

## Out of scope

- The look 60 s later and the matrix of all ways (TIP8S11); a tenant restore, which goes round `rollback` on purpose (TIP8S11).
