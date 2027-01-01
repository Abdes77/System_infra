# TIP8S10: Sections of packs, and admins who come later

## Outcome

A module asks `packSection(ctx, 'buying', { classKey })` and gets the values of the pack the class comes from, at the pinned version. And a person who becomes an admin later gets the admins' roles of the company's modules in the same change, by every road on which roles are given.

Needs of a later part of TIP1: none; what is held in this branch (TIP1S01 to S07, S15, S16) is enough.

## Read

- `autobuild/RULES.md`; `autobuild/SPEC.md`: "Rules that hold for every step" and Q48.813 and Q48.807 (`withAdminRoles`)
- `docs/design/part-48.md` line 100 (D13), 67 to 76 (D5), 634 to 651 (10.4)
- `packages/industry-packs/src/index.ts` (`defineSection`, `SECTIONS`, `Section`), `src/sections/` whole, `testing.ts`
- `packages/config/src/server/{layers,loader}.ts` (`getPublished`, `layersOf`); `packages/server/src/industry/` (TIP8S09)
- the five places that write roles: `packages/server/src/procedures/members.ts` 179 to 227 (`assignRoles`); `packages/server/src/auth/instance.ts` 952 to 1012 (an invitation accepted) and 420 to 440; `packages/server/src/scim/mapping.ts` 320 to 480; `packages/server/src/sso/membership.ts` 61 to 209; `packages/server/src/provision.ts` around 284
- `packages/server/src/delegation.ts`; tests in `packages/server/test/{scim,sso}` and `packages/server/test/procedures` that pin what each of them writes

## Owns

New `packages/server/src/industry/sections.ts`; `withAdminRoles` in `packages/server/src/industry/roles.ts` and its call in the five places; tests `packages/server/test/industry/{sections,later-admins}.test.ts`. New `packages/server/src/industry/admins-job.ts` with its line in `jobs/index.ts`, its test `packages/server/test/industry/admins-job.test.ts`, `packages/server-admin/test/layers/new-admins-role.test.ts` and its isolation input. `pnpm kpi:k2` writes `autobuild/kpi.json`; the row in `docs/KPI_LOG.md` is written by hand, once, in TIP8S17.

## Do not change

No file of TIP1 (the list in `autobuild/SPEC.md`, "What TIP1 owns"): a fault there is a finding for the chain session. Everything under `protect` of this step in `autobuild/plan.json`; existing tests and checks; nothing in `templates/crm`.

## Interfaces and rules

- `activePack(ctx): Promise<IndustryPack | null>`: the last pin of kind `pack`, from the pins of the published version alone; no query but those of the published version, and through the memory of TIP8S05.
- `packSection<T>(ctx, section: Section<T>, of?: { classKey: string }): Promise<T>`: with a class, the pinned pack whose `prefix` the class key begins with (`<prefix>_`), also when it is no longer the active one and when the class is retired; that pack has no such section: the **neutral value**, never the active pack's. A class that no pinned pack brought (the company's own) and `'*'` count as the active pack's. Without a class the active pack. Without a pack the neutral value. The design's `key: string` is replaced by the `Section` object, which carries schema and type; keep an overload by key when a caller only has a key, with the type `unknown`.
- `packSections(ctx, section): Promise<{ pack: string; value: T }[]>`: the active pack first, then the others from newest to oldest; packs without the section are left out.
- A stored section that no longer fits its schema (a later release changed it): the neutral value and one report per pack version, never a throw to a user.
- `withAdminRoles(tenantId, { before, after }, delegation, published): string[]`: when `after` holds a role with `manageMembers` and `before` holds none, `after` plus the ids of the roles `for: 'admins'` of all pinned modules **that `systemAdminRoles` (TIP8S09) gives**: one the company changed so that it no longer meets the manifest's rule is given on no road, and is reported once per version. The directory and sign-on ask no delegation rule (`scim/mapping.ts` 334), so this is their only guard. An admin who takes such a role off themselves later keeps it off. Losing the last role with `manageMembers` takes nothing else away.
- "As far as the acting person covers them": in the members' procedures and the invitation these ids are judged with the others by `uncovered`, and one that is not covered is **left out**, not a refusal of the whole change (the base role was allowed); the answer's roles show what was given, the shape of the procedures does not change. By directory and sign-on there is no acting person: the system gives them, as at the install.
- The directory computes a person's whole set at each run (`wantedOf`): the ids are added there every time the set holds a role with `manageMembers`, else the next run would take them off. **The ids are added after the cut to the limit of roles** (`wantedOf`, `scim/mapping.ts` 203), and `max` is raised by their number in `writePerson` (336) and in `assignRoles` (`members.ts` 192): the limit counts the other roles only. Added before the cut they could push out the very role with `manageMembers`; with `max` as it is, `setUserRoles` throws and the people after that one are never computed. **An admins' role of a pinned module that the person holds already stays in the set as long as the set holds a role with `manageMembers`, also when `systemAdminRoles` would no longer give it**: the publish that changed it was judged, and other admins keep theirs too. For the same reason `keepHeld` and `lastAdmin` rules stay as they are.
- **The same version decides and is held (main ebb138158a).** What a road adds is computed from the published version it loaded, and under the lock it is asked whether that version is still the published one: `stillPublished(change)` of `withDelegation`, which begins again when it moved. Members and the invitation have it already; the directory, sign-on, provisioning and the job get the same where they write these ids, never a judgment made before the lock alone. A test hook between the look and the write shows it once for the directory (inside the 12 of `later admin:` or beside them).
- No other code gives a role because of a layer: list in the report every caller of `setUserRoles` (grep) and why it is or is not one of the five.
- Tests use `samplePack()` and a second pack made from it with another prefix (a dealer of two kinds of units), and give a section schema through the package's testing helper, since `suppliers` is the only section that exists.
- **Hard rule (design D5): the roles of a module never give anybody more than the acting person may give.** Only `covers` with `withDelegation` (`packages/server/src/delegation.ts`) and `roleDelegationIssues` (`packages/config/src/delegation-check.ts`) decide it; no second judgment is written, and a doubt is a refusal. The one exception is the system giving `for: "admins"` roles to holders of `manageMembers`, and only through `systemAdminRoles`.
- Callers of `setUserRoles` today that are not one of the five: `packages/server/src/auth/left-roles.ts` 40 (takes all roles of somebody who left) and `giveBack` in `members.ts` 269 (puts back what a refused removal took). They stay as they are. `procedures/portal-users.ts` uses `withDelegation` for portal roles, which this step never touches.
- Provisioning gives the founder their role **before** the first version is written, so there `withAdminRoles` gets the pins about to be written. Today that is the base alone and nothing is added; the test hands it a list with a module.
- **The roads without a role write** (a sixth and a seventh): a publish, rollback or upgrade can give `manageMembers` to a role people already hold, and an upgrade or a rollout can bring a module's new `for: "admins"` role to people who are admins already. No `setUserRoles` runs there. The job `industry.admins`, an `onEvent('config.published', …)` for every source, does both: it compares the version with the nearest lower one that exists; people whose held roles are managers now and were not get all of `systemAdminRoles`, people who were managers before get only the admins' roles that are newly live. It passes a version over whose number stands in `industry_changes`: that one is `installLayers`' own. The company without a module ends before a query to the members. **For a version with source `publish` or `rollback` whose `created_by` is a user, the ids given to people who became managers by it are judged by `delegation.uncovered` with the roles that person holds now, under the lock; what is not covered is left out, and a person no longer a member covers nothing.** Else somebody could give by a publish what `members.setRoles` refuses them, to a colleague or to themselves. For staff, upgrades and rollouts the system gives them. Every write asks under the lock whether the person is still a member (`auth/left-roles.ts`, rule 1).
- That job needs no row of its own: the event is written in the transaction of the version, so a stop between the two loses nothing, and a second run gives nothing twice. It gives under `withDelegation`; a role that is no longer live or a person who is no longer an admin gets nothing. `account: 'records'`, feature `core`: it ends what a live version brought, in every stage. A closed workspace: as `industry.finish` (TIP8S09b).

## Tests, by title

The titles are the text of the `it`, not of its `describe`; the counts are minimums the gate counts. A test file stays at most at 1.5 s per test alone.

- `section:` 11 (active pack; class of the earlier pack; that pack without the section: neutral; a retired class; own class; `'*'`; no class; no pack; the pinned version, not the newest; a stored value that no longer fits; nothing of another company)
- `sections:` 3 (order; a pack without it left out; none)
- `later admin: <road> <case>` 12 (the directory at the limit of roles: all kept and the next person computed; the directory, a changed role already held: kept; members, invitation, sign-on, directory first run, directory second run, provisioning: gets them; a role without `manageMembers`: none; an uncovered one left out; taken off by hand stays off; no module: nothing changes and no statement more)
- `changed role:` 3 (an admins role that the company gave a rule on customers: not by the directory, not by sign-on, not by an invitation)
- `admins job:` 10 (a publisher without the admins' role of module A: left out; the grant taken from the own role and published again: not regained; a publish gives `manageMembers` to a role that is held; an upgrade brings a new admins role; a rollback likewise; a version of `installLayers` is passed over; a role taken off by hand stays off at the next publish; the changed role is not given; twice is once; a gap in the version numbers)
- `new admins role:` 2 in `packages/server-admin/test/layers/new-admins-role.test.ts` (`applyUpgrade` with one module; the process stops between the version and the job)
- `no other road:` 1 (a list of the callers of `setUserRoles` in `packages/*/src`, compared with the known ones)

## Working on this machine

- `pg_ctlcluster 16 main start` first. The gate's checks are printed by `node -e "for(const c of require('./autobuild/plan.json').steps.find(s=>s.id==='TIP8S10').checks)console.log(c.cmd||c)"`.
- Before the whole verify: `node tools/db/ensure.mjs`, then `pnpm typecheck`, `pnpm lint` and `pnpm check` side by side (one command each, in the background, each with its log); after them, alone, this step's tests in one vitest run and its small checks, once. A vitest or KPI run never stands beside those three or beside another one: tests that measure time go red that way. Never drop a test to be faster. After the verify: the report. The checks that read the report or the log are the gate's, not yours.
- Last of all one whole verify, started detached: `mkdir -p .tmp && rm -f .tmp/tip8s10-verify.log && nohup setsid sh -c 'pnpm verify; echo "TIP8S10 verify exit $?"' > .tmp/tip8s10-verify.log 2>&1 < /dev/null &`. It took about 88 minutes here on 29 and 30 December 2026. Wait with **one** command run in the background (it may last longer than the ten minutes of a command in front; give it two hours) and do nothing until it ends: `until tail -n 1 .tmp/tip8s10-verify.log | grep -q "^TIP8S10 verify exit "; do sleep 15; done; tail -n 3 .tmp/tip8s10-verify.log`.
- **While the whole verify runs, start nothing that uses the processors and change no file.** Only after exit 0 write `Verify: exit 0` alone on a line and `Verify time: <s> s` into the report. A change of any file outside `autobuild/` and `docs/` after it needs a new one: the gate compares the times.
- When it fails: in your own work, repair it. Elsewhere, run that file alone; if it passes alone, run the whole verify again, three full runs in all at most (exit 0 of a whole run stays required); name each red file and its run in the report. After the third red run, or when the file fails alone too, the report ends with `STATUS: BLOCKED` and the reason. Never skip, retry in code, raise a limit or loosen a test or check. Stop only processes you started.
- Under `autobuild/` write only `autobuild/reports/TIP8S10.md`, with a line `Rule 14:` (what was searched before a generic piece was written, or "nothing generic, no search") and findings for others as `TIP8-F10-<n>` under `For the chain session:`. No commit, no push, nothing online.
- Decisions, and every choice no brief settles: `docs/DECISIONS.md`, end of `## Final build, track TIP8`, one line each, starting `- TIP8S10:`.
- Neutral words only, in code, data, keys and tests of this product: no industry's word (car, boat, workshop …) outside `packages/industry-packs/{packs,fixtures}`. Keys that come from data are read with `Object.hasOwn` or a `Map`. `await fc.assert(...)`.
- Where this brief and `docs/design/part-48.md` differ, this brief holds; name the difference in the report.
- Reviewer: never run a whole `pnpm verify`, whatever `autobuild/RULES.md` (rule 4 for reviewers) says. After a change run this step's own tests, and `pnpm typecheck`, `pnpm lint`, `pnpm check` side by side; list each changed frozen file by its full path in the review report.

## Done when

- the test files pass with the counts above; `packages/server/test/{scim,sso,auth,procedures}` pass with no line changed
- the job has its isolation input, and `pnpm kpi:k1 --gate` passes
- `pnpm kpi:k2 --gate` passes
- `activePack`, `packSection`, `packSections` are exported by `packages/server/src/industry/index.ts` with the signature in the report under `For other tracks:`
- `pnpm verify` exits 0, run by you as above, and the report says so

## Out of scope

- `wordsOf`, `industryPrompt` (TIP11); which packs are offered (TIP4); the sections themselves (each part's own track).
