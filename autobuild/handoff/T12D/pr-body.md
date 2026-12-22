## What this track adds

- **Tags on fields.** A field can carry tags. A role can hide or lock every field with a tag in one rule, computed fields that read such a field included.
- **Named actions.** A role can hold finer rights per record type. The first is `export`: CSV export, server PDFs, report files and the browser PDF now ask for it. A role that does not name it keeps exporting what it can read.
- **The delegation rule.** Nobody can hand out, take away, invite with or publish rights they do not hold themselves, and a workspace keeps at least one admin (`exceeds_own_rights`, `last_admin`). It is checked on role changes, invitations, removals, publish and rollback.
- **"Why can this person see this?"** The procedure `access.explain` answers that for an admin. Its feature key starts off.
- **Repairs found on the way:** roles, units and groups no longer come back or stay behind when somebody is removed and invited again at the same moment; previews never give more than the live roles (main took that repair separately in #107).

No migration, no online step, no new variable, no new screen.

## What changes for people

Admins can no longer give or take rights they do not hold, nor publish a role wider than their own. Nothing else changes until a plan holds `access.explain`; existing roles keep exporting.

## Readings

| Measure | Target | Reading |
| --- | --- | --- |
| K1 isolation | 0 leaks | 0 leaks; 2519 cases, 0 failed; tenant tables covered 96 of 96; tenant procedures covered 226 of 226; tenant jobs covered 49 of 49 |
| K2 permissions | 100 % | 100 %; 18774 of 18774 matrix cases pass, 0 fail (frozen matrix 737, preview matrix 5890, workflow principal matrix 988, views resolve 165, matrix folder 10994) |
| K3 list page | not worse than before | list p95 68.7 ms against 71.9 ms, grouped total 824.8 ms against 860 ms (against main at ce9e5f39) |
| K6 shell and navigation | at most 1 kB more; 150 ms | 320.01 kB (main at the last merge but one: 319.67 kB), navigation p95 81.3 ms |
| Browser suite | all pass | 190 passed, 0 failed |
| Accessibility | 0 serious findings | 29 passed, 0 serious findings |
| `pnpm verify` | exit 0 | @@VERIFY@@ |

## Not met or not verified

- `pnpm verify` runs longer than its 1,000 s limit in this container. Its result comes from full untimed runs (the owner's rule of 18 December).
- K3 compares with main at ce9e5f39; it was not measured again after the two later merges of main.
- The independent reviews of permissions, tenant isolation and frozen contracts ran on Opus; a second look on Fable is owed (`autobuild/FABLE_OWED.md`, lines T12D).
- The screens (tag rules and named actions in the builder, "Check access") are deferred (`autobuild/UI_DEFERRED.md`).

Known and left, all low, written in `docs/THREAT_MODEL.md`, `autobuild/FINDINGS.md` or the review reports in `autobuild/archive/T12D/reports/`:

- several admins giving up or being removed from the admin role within the same moment can, in a rare order, leave a workspace without an admin; staff can repair it;
- two open invitations for one person, overlapping a removal, can leave roles of the wrong one;
- a member who may publish and whose read rule compares a computed field can widen that rule by changing the formula (a later design decides);
- running `provision` again for a signup gives the owner `admin` back;
- some tests outside this track fail now and then under load.

Frozen contracts changed, with record lines and independent reviews: `configuration.md`, `permissions.md`, `records.md`.

## For the owner

Nothing. At go-live Claude puts `access.explain` in the plans that should offer it (`docs/HUMAN_TODO.md`, 11.T12D-1).

🤖 Generated with [Claude Code](https://claude.com/claude-code)

https://claude.ai/code/session_01LiNex3fWLfHhJPGwXzPp15
