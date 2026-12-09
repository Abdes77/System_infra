# Fable reviews owed by track T08C

No agent runs on Fable until the owner says so (`autobuild/CHAIN.md`, "Fable reviews wait for the
owner", 9 December 2026). Each review below ran on Opus at `high` by an agent that did not see the
work; the Fable look is owed. A second look reads the step's brief, the diff of its commits and
its review report, repairs what it finds with a test, and keeps `pnpm verify` green.

- T08CS05 | `buildServicePolicy` and `coverIssues` against permissions.md §2.11 and §2.12: the never-true rule for `user.id`, what "conservative" refuses, the workflow principal matrix | commits: filled at closing
- T08CS06 | the editing path of workflows: the feature rule of `draftApply`, the grant of `connections.*` and the client gates, permissions.md §1.2 | commits: filled at closing
- T08CS06 (T08CS01's row) | the `workflow` → `config.edit.workflows` row of `grantOfKind` and `forbiddenOp` written in T08CS01, configuration.md §7.3 | commits: filled at closing
- T08CS07 | the publish and rollback check: the holder from the published version, the hidden-field rule, the template and staff exemptions, nothing written on a refusal in both storages | commits: filled at closing
- T08CS08 | `workflows.check`: hidden fields answered as missing ones, another tenant's ids, the preview header, the isolation entry | commits: filled at closing
- T08CS09 | the hardening pass: every path by which a workflow or role reaches a published version, the threat-model row | commits: filled at closing
