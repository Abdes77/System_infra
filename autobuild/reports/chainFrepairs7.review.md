# Review: chain F repairs 7, the frozen contracts

Independent Claude review of 25 December 2026; the reviewer did not see the work. Branch `claude/chain-f-repairs-7` at 84788b06b5. The whole review, with every finding and planted fault, is `autobuild/reviews/chain-f/R7-repairs-7.md`. Verdict there: APPROVED, no "must".

## `docs/contracts/configuration.md` (§10.4 and the new §10.8, finding J-1)

**Read:** the clause against `packages/config/src/kept-tags.ts` and `keepTags`, `rewrittenDoc` and `rebaseDraftPatches` of `packages/config/src/diff.ts`. **Ran:** `packages/config/test/upgrade-kept-tags.test.ts` (15 tests, pass) and nine probes of the reviewer's own: a tag stated by a whole type rule, by the template's role and the tenant's patch at once, two tags of which one is named, a conflict on `/tagRules`, a field the tenant tagged itself, the template dropping its role, the tag on two fields, a removed template role beside a role of the tenant. In each the role saw the same fields hidden and locked after the upgrade as before. The clause says what the code does: the unit `/tags` with status `both` and take `tenant`, only the choice `template` gives the tag up, a tag that only the template's own roles name goes as the template says, the open draft keeps the tag.

**Planted faults:** six. Four were caught (a tag stated by `/rules/<type>/tags` not seen; the draft losing the kept tags; another choice than `template` taken; the template's role alone keeping a tag). Two were not, both on the side of keeping too much: every lost tag kept whether a rule names it or not, and a rule staff gave up at the same upgrade still counting. A test for each is asked for (R7-4, low).

## `docs/contracts/permissions.md` (§7.3, finding J-2)

**Read:** `rolesPerUserLimit` of `packages/permissions/src/contract.ts` and its callers (`members.setRoles`, `members.invite`, SCIM, single sign-on). The clause says what the code does: a whole number of 0 or more counts, 0 allows no role, anything else is the default 200. **Planted fault:** 0 read as the default; caught by `packages/config/test/limits-zero.test.ts`.

No test under `test/contract` changed. `node tools/checks/frozen.mjs --reviewed` passes with this file.
