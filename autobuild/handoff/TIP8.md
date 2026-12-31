# TIP8, state of the track (31 December 2026)

Chain F carries the track on since 31 December 2026, on `claude/final-build-tip8-f`. How far it is: `node autobuild/ab.mjs status`.

TIP8S08 is replaced by TIP8S08b (its brief, "What is there already", says why); its work is `autobuild/steps/TIP8S08b.work.patch`. After each merge of main run the tests of `apps/admin` and `packages/i18n` beside the static checks.

**Owed**
- S08b: whole verify, gate, independent review. The reviewer looks by itself at the line changed in `packages/config/src/delegation-check.ts`: it is outside "Owns" and helps to decide which rights a person may hand on.
- S17's review of rights and isolation goes to an unseen Opus at high, with a line in `autobuild/FABLE_OWED.md`.
- `portal-users.test.ts` ("hold the portal user id and never an address") can go over 5 s in a whole run (TIP8-F06-4, sent to the chain session).

**In a new container:** `pnpm install`, `pg_ctlcluster 16 main start`, `pnpm db:setup`, `pnpm db:migrate`; then `node autobuild/ab.mjs start`. Main is merged between two steps.

**To tell all tracks when it lands**
- A company's pins start with a base; an upgrade never takes a pinned template out (`pin_removed`). A test with a template of its own starts its workspace on it.
- The text of a layer is read through `layersOf` alone; the check `one-layer-door` refuses `template_version(`, `layer_versions(` and a read of `platform.template_versions.doc` elsewhere.
- Module tracks (parts 49 to 57) start when S09 is pushed. Until S07 a rollback of a module is not guarded; until S09c an install by a user is refused when it changes a role somebody holds; until S09b only the same command ends a crashed install.
- Installing does not judge `archived_at` or `offered_to` of a layer: whoever lets a company choose (TIP4) asks both.
