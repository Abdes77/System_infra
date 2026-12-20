STATUS: DONE

- `pnpm verify`: "verify: ok in 722.5 s", exit 0.
- `docs/HOWTO.md`: "OAuth is not supported." replaced by a pointer; `## Add a connector with OAuth` added (all `oauth` fields, fixed-host rule, reserved secret names, Bearer secret, env names, redirect URL, feature rule, fake vendor).
- `docs/ARCHITECTURE.md` `## OAuth connections (track TOAU)`, `docs/RUNBOOK.md` `## Connections: an OAuth refresh failed` (with the tenant-deletion line), `docs/BUILD_REPORT.md` `## Final build, track TOAU` (readings from TOAUS11), `autobuild/UI_DEFERRED.md` row `| TOAU | TOAUS04 | ...`, `.env.example` commented `OAUTH_<VENDOR>_CLIENT_ID=` / `_CLIENT_SECRET=` block: all added.
- `node tools/checks/report.mjs --extras`: "report: ok"; `owner-docs.mjs`: ok; `findings.mjs --report`: ok; `env-example.mjs`: ok (118 variables); `pnpm check:licences`: "licences ok: 770 packages".
- `git diff --numstat HEAD -- docs/ARCHITECTURE.md docs/RUNBOOK.md docs/HUMAN_TODO.md docs/BUILD_REPORT.md`: 39/0, 11/0, 23/0 (HUMAN_TODO unchanged); 0 deleted lines.
- `THIRD_PARTY.md`: already complete: TOAUS02 ported two files (`pkce.ts`, `authorizeUrl` of `flow.ts`), both have rows; nothing added. `docs/HUMAN_TODO.md`: nothing added; the only finding F-29 is closed.

Deviations: the UI_DEFERRED row was put in a new "Track TOAU" subsection at the end of the deferred-screens section (the file's pattern), with full procedure names `connections.oauth.start`, `connections.oauth.status`.
Skipped: none.
