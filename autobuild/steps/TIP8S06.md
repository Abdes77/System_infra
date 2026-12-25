# TIP8S06: Several pins in the stores, and the rollback that refuses

## Outcome

Both stores take up to 40 pins in the order of design D1, refuse every other list by name, and **refuse a rollback that would take a layer with data out of sight**, whoever asks for it, with a sentence a person understands.

## Read

- `autobuild/RULES.md`; `autobuild/SPEC.md`: "Rules that hold for every step" and Q48.805
- `docs/contracts/configuration.md` 3.1, 7.5, 7.15, 7.16; `packages/config/test/contract/layers/pins-cases.ts` (`PinIssues`)
- `docs/design/part-48.md` lines 41 to 54 (D2), 328 (stores)
- `packages/config/src/server/tenant-store.ts` 575 to 860; `object-store.ts` 605 to 780; `store.ts` (the dispatcher); `layers.ts` (TIP8S05); `packages/config/src/server/contract.ts` (`RollbackInput`, the check)
- `packages/db/src/tenant-db.ts` 60 to 120 (limits of a transaction) and where a statement's time limit is set (about 619); `packages/records/src/store/get.ts` around 83 (`tableOf`), `packages/records/package.json` (exports), `.dependency-cruiser.cjs` 125 to 140; `tools/checks/record-tables.mjs` (config may not name a record table)
- `packages/config/test/contract/lifecycle.test.ts` 240 to 275 (the case of two pins) and `helpers.ts`; `packages/builder/src/store.ts` 60 to 80 (`describeError`), `packages/builder/src/versions/VersionsSection.tsx` 65 to 100; `apps/admin/src/routes/upgrades/rollback.tsx`; `packages/server/src/procedures/builder.ts` 415 to 440; `packages/server/src/emails/text.ts` 26 to 45 (`catalogText`)

## Owns

`PINS_MAX` in `contract.ts`; new `packages/config/src/pins.ts` (`pinIssues`) and `packages/config/src/server/layer-data.ts`; `rollback` and `commitVersion` in both stores; new `packages/records/src/store/presence.ts` with the export `@erp/records/presence` and the line in `.dependency-cruiser.cjs`; `packages/config/test/contract/{lifecycle.test.ts,layers/pins.test.ts}` with record lines; the texts and the places that show them; `packages/config/test/layers/{stores,rollback}.test.ts`.

## Do not change

Everything under `protect` of this step in `autobuild/plan.json`; existing tests and checks; nothing in `templates/crm`.

## Interfaces and rules

- `PINS_MAX` 40. `commitVersion` refuses in the order of clause 7.16, all at `pins`, by `pinIssues(refs, before)`, which passes the frozen suite. A provision may have several pins. No existing company has more than one, so no data changes.
- The frozen case "two pins refused `out_of_range`" becomes "two bases refused `two_bases`", plus 41 pins `out_of_range`. Nothing else in `lifecycle.test.ts` changes. Record line with clause 3.1, 7.16 and the reason.
- `leavingLayersWithData(db, from: Pin[], to: Pin[], { mode: 'full' | 'indexed', tx? }): Promise<LayerData[]>`, `LayerData = { key, name, kind, count: number | null }`. A module: a row of one of its types, or of a table in `tables`; a pack: a unit whose class field (named by `extensible` of a pinned module) holds one of its classes, or a value in one of its fields. Not leaving: a pack that only stops being the active one.
- **Mode full**, before `commitChange` opens: per leaving layer one read of its own with a statement limit of 4 s, first the questions an index answers, then the scan. A read that ends on the limit is caught (by its SQL state, no other error) and is "has data" with `count: null`. The count stops at 1,000 (`more than 1,000`).
- **Mode indexed**, under the lock of the state row, in the change's own transaction, no scan: `exists` over the index of the type, of the class. A layer that has data now is refused like before.
- Deleted rows count (they are restorable). The indexes on record types leave deleted rows out, so the indexed questions see live rows only and the full read finds the deleted ones; the later look of TIP8S11 asks everything again. Write this into the decisions.
- `@erp/records/presence`: `presenceOf(tx, schema, { typeId, live: boolean })` and `valueCount(tx, schema, { typeId, fieldIds, limit })`, reading ids only, never a value, `tenant_id` first in every condition. Config may import this entry in `src/server/layer-data.ts` alone. A name of a table from a manifest goes into SQL only when it is a key of `TENANT_TABLES`, quoted.
- The refusal is `LayerHasDataError extends ValidationError`: one issue per layer, path `pins.<layer key>`, code `layer_has_data`, `message` the finished sentence of the server's catalog (`catalogText`, English at least), with the layer's name, the number when there is one, and what to do instead. Module: "You cannot go back to this version. It is from before {{name}} was added, and it has {{count}} entries. Choose a later version, or switch {{name}} off. Nothing is deleted then." Pack: "Going back would hide {{count}} entries. Choose {{name}} again instead." The builder and the staff page show this sentence, not `path: code`. No text of a record goes into it, and the count goes only to someone who may roll back.
- The caller's check (`runPublishCheck`) keeps its place after the refusal and its frozen tests. `expectedVersion` stays first. A rollback that takes no pin away asks nothing and costs no query more.

## Tests, by title

The titles are the text of the `it`, not of its `describe`; the counts are minimums the gate counts. A test file stays at most at 1.5 s per test alone.

- every title of the frozen `pin issues:` cases, through `layers/pins.test.ts` (7)
- `stored: storage 1 <case>` and `stored: storage 2 <case>`, 8 each: 12 layers; 41; two bases; wrong order; unknown version; a pin gone; an older version; provision with three
- `refused: storage 1 <case>` and `refused: storage 2 <case>`, 9 each: one record; one deleted record; a row in a table; a unit of a class; a value of a pack's field; two layers; a limit of the statement (`count` null); a record saved between the two looks; another error stays an error
- `allowed: storage 1 <case>` and `allowed: storage 2 <case>`, 4 each: no data; only the active pack changes; data of another company; no pin leaves and no question is asked (statements counted)
- `sentence:` 4 (module, pack, without a number, shown by the builder's versions list)

## Working on this machine

- `pg_ctlcluster 16 main start` first. Your checks: `node -e "for(const c of require('./autobuild/plan.json').steps.find(s=>s.id==='TIP8S06').checks)console.log(c.cmd||c)"`. Run them all before the full verify.
- Last of all one full verify, in the background, since it takes 50 to 60 minutes: `mkdir -p .tmp && rm -f .tmp/tip8s06-verify.log && nohup sh -c 'pnpm verify; echo "TIP8S06 verify exit $?"' > .tmp/tip8s06-verify.log 2>&1 &`. Wait with `timeout 540 sh -c 'until tail -n 1 .tmp/tip8s06-verify.log | grep -q "^TIP8S06 verify exit "; do sleep 10; done'`, again and again (one command may take ten minutes at most).
- **The machine is shared by the tests: while the full verify runs, start nothing that uses the processors and change no file.** Only after exit 0 write `Verify: exit 0` alone on a line and `Verify time: <s> s` into the report. A change after it needs a new one.
- When it fails: in your own work, repair it. Elsewhere, run that file alone; if it passes alone, one second full run at most, else the report ends with `STATUS: BLOCKED` and the reason. Never skip, retry in code, raise a limit or loosen a test or check. Stop only processes you started.
- Under `autobuild/` write only `autobuild/reports/TIP8S06.md`, with a line `Rule 14:` (what was searched before a generic piece was written, or "nothing generic, no search") and findings for others as `TIP8-F06-<n>` under `For the chain session:`. No commit, no push, nothing online.
- Decisions, and every choice no brief settles: `docs/DECISIONS.md`, end of `## Final build, track TIP8`, one line each, starting `- TIP8S06:`.
- Neutral words only, in code, data, keys and tests of this product: no industry's word (car, boat, workshop …) outside `packages/industry-packs/{packs,fixtures}`. Keys that come from data are read with `Object.hasOwn` or a `Map`. `await fc.assert(...)`.
- Where this brief and `docs/design/part-48.md` differ, this brief holds; name the difference in the report.
- Reviewer: do **not** run the full `pnpm verify`, whatever your general instructions say; run this step's checks after a change and list each changed frozen file by its full path in the review report.

## Done when

- both new test files and the changed `lifecycle.test.ts` pass with the counts above
- the refusal reaches the builder and the staff undo as a sentence (component test for each)
- `node tools/checks/record-tables.mjs`, `imports` and `frozen` pass
- the tests of `packages/config`, builder rollback and staff upgrades pass unchanged otherwise
- `pnpm verify` exits 0, run by you as above, and the report says so

## Out of scope

- The look 60 s later and the matrix of all ways (TIP8S11); `activate` in a plan (TIP8S08); giving roles (TIP8S09).
