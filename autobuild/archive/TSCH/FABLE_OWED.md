# Track TSCH: reviews owed to Fable

Fable did not run (owner, 9 December 2026: "Fable reviews wait for the owner"). Each review below
was done on Opus at `high` by an agent that did not see the work. A Fable second look is owed: the
agent reads the step's brief (`steps/<id>.md`), the diff of the step's commits and both reports
(`reports/<id>.md`, `reports/<id>.review.md`), repairs what it finds with a test, and keeps
`pnpm verify` green. Open lines: 7.

| Step | What Fable was to do | Commits (build, review) | Status |
| --- | --- | --- | --- |
| TSCHS03a | Independent review of the schedule tenant tables 3720, 3721, 3723, 3724 (tenant isolation, restore kinds) | d158fd10, 5d3cd7b8 | open |
| TSCHS03b | Independent review of `platform.schedule_hook_routes` and `platform_api.schedule_route_*` (tenant isolation) | 87898723, 7e432834 | open |
| TSCHS04a | Independent review of the frozen clause `docs/contracts/permissions.md` §6.1/§6.2 (`schedule/records.ts` as system importer) and the shared binding | 0f07d126, d82cd2fd | open |
| TSCHS07a | Independent review of Calendly connect and disconnect (route claim, sealed signing key, subscription) | ac409d6f, 56a61ac0 | open |
| TSCHS07b | Independent review of the Calendly webhook route (signature first, one tenant per route key) and the events | de022326, bddc3a63 | open |
| TSCHS09 | Independent review of the nine `schedule.*` procedures (grants, features, store rights) | 999a9f13, 689f2090 | open |
| TSCHS12 | Independent whole-track review (route, signature, system store, slot race, role rights; F-33) | 7fffbe0e, f7bf773b | open |
