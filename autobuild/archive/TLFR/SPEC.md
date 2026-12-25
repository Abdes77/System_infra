# Track TLFR: the redesign of lead finding together with advertising (part 39)

The final brief of the track, kept as the record of what was asked. Documents only: no code, no migration, no test.
Home: chain E. Branch `claude/final-build-tlfr`. Pull request 130, in `main` since 23 December 2026 (inside pull request 119).

## What was asked

`docs/REQUIREMENTS.md` section 15 (corrected 22 December 2026): the design of 16 December 2026 (pull request 50) does not land as it is.
Lead finding is redesigned together with advertising (section 16) as one thing, run by the owner's staff from the admin app; a tenant only
orders it and sees what it brought. What section 16 says about staff management, money safety, the record of changes and "only the front
door" applies to it.

To deliver:

1. `docs/design/part-39.md`: the new design. First what exists already, need by need, above all what is taken from part 41 instead of built again;
   one order for the tenant; the points of `autobuild/COORDINATION.md` section 15 with a measured KPI each; what the law asks where people are
   contacted who did not ask, and how sure that is; for each part of the old design whether it is kept, changed or dropped, and why.
2. `autobuild/specs/<track id>/SPEC.md` for each build track.
3. `autobuild/tracks/part-39.json` corrected: this track marked as the redesign itself, and the build tracks with needs and steps.
4. The choices in `docs/DECISIONS.md` under "Part 39 (redesign)"; what stays open for the owner in `docs/OPEN_QUESTIONS.md`, each with its default.

Numbers: requirements `Q39.<n>`, measurements `KLF <n>`, migrations 3900 to 3999, tracks `TLF<letter>`.
