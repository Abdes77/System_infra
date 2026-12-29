# Independent reviews of chain F (24 and 25 December 2026)

Independent Claude reviews of main, of pull requests before they landed, and of chain F's own repairs. The
reviewers did not see the work being made. This repository is public: a report that says how a fault not yet
repaired in main is reached is not kept here. The table names area, number and severity; the full report joins this
folder with the repair. Until then the chain session of chain F answers questions about a finding by message.

| Review | Area | Findings |
| --- | --- | --- |
| A | Tenant isolation and the database | 1 medium, 4 low; none lets one tenant reach another |
| B | Permissions | 2 high, 3 medium, all inside one workspace |
| C | Sign-in, sessions, keys, portal, staff access | 4 low |
| D | AI, inbox, knowledge, scheduling | 2 medium, 3 low; none crosses a workspace |
| E | Billing and money | 3 high, 4 medium, 1 low |
| F | Files, imports, print, offline, scripts | 2 medium, 3 low |
| G | Races, jobs, lost writes | 7 medium, 5 low |
| H | Outer doors that are not sign-in | 1 medium, 2 low |
| I | What jobs do for a company that has not paid | 1 high, 2 medium |
| J | Open by default | 2 low, and 3 places open by design that nobody is told about |
| L1 to L4 | Pull requests 189, 208, 138, 220, 215, 232 and the restore of one company | in the pull requests; L4 here without steps |
| D1, D2 | The designs of parts 49, 52, 53, 55, 56, 57 | answered in this folder |

The repairs land in two bundles; what each holds and its Deploy lines are in
`autobuild/handoff/CHAIN_F_BUNDLES.md`.
