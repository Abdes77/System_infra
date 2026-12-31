# Full verify of TPO12S07b

Commit: 72b089aa77764a9112fd7142f23859b0256fec39
Start: 2026-12-25T12:06:22Z
End: 2026-12-25T12:52:32Z
Verify: exit 1
Red: |node-isolated| packages/server/test/isolation/client-functions.test.ts > the client role’s function surface (CF-1) > CF-1: erp_client may execute exactly the pinned functions, each with its threat-model row
Red: |node-isolated| packages/server/test/isolation/client-functions.test.ts > the client role’s function surface (CF-1) > temporary objects of the caller (migration 0121) > CF-1: every function erp_client may execute answers a valid call as it does without them, and none runs the caller’s check as its owner
Red: |node-isolated| packages/server/test/isolation/client-role.test.ts > client role: the privileges of erp_client equal the allow list plus the extras, exactly
Red: |node-isolated| packages/server/test/isolation/definer-temp-types.test.ts > F-17: definer functions and the caller temporary types > calls every definer function each role may execute
Red: |node-isolated| packages/server/test/isolation/definer-temp-types.test.ts > F-17: definer functions and the caller temporary types > definer functions ignore the caller's temporary types
Red: |node-isolated| packages/server/test/isolation/platform-api.test.ts > the platform functions, as erp_client > platform function database_tenants: has an entry in packages/server/test/isolation-inputs/platform-api.ts
Red: |node-isolated| packages/server/test/isolation/platform-api.test.ts > the platform functions, as erp_client > platform function database_touch: has an entry in packages/server/test/isolation-inputs/platform-api.ts
Red: |node-isolated| packages/server/test/isolation/platform-api.test.ts > the platform functions, as erp_client > platform function dispatch_endpoint: has an entry in packages/server/test/isolation-inputs/platform-api.ts
Red: |node-isolated| tools/db/global-setup.test.ts > the scratch template > gives a copy with every migration of the test database and the privileges of the template
Red: |node| packages/db/test/contract/client-role.test.ts > the database role erp_client > holds nothing beyond client-role.allow.json plus client-role.extras.json (§1.2, R30)

10 of 120,171 tests, one known cause, a mistake of the session and none of the code: while this run went on, `main` (`1a94b9df1`) was merged and commands on the merged tree brought its four new migrations (`platform/3020` to `3023`) into the test database that all worktrees share. The run was of the commit before the merge, which knows neither the migrations nor their functions `database_tenants`, `database_touch` and `dispatch_endpoint`; every red test names one of them. The next block is a run on a later commit, with that merge in it.

Commit: d8d0914f49f7ab855d8000ce89d2c5bc283c3cba
Start: 2026-12-25T13:39:59Z
End: 2026-12-25T14:24:22Z
Verify: exit 0
