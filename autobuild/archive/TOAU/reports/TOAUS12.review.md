# Review of TOAUS12 (documents of track TOAU)

Diff reviewed: `git diff 0d57863c 0446e578`. I checked each statement in the documents against the code: `connectors/registry.ts` (ConnectorOAuth, the checks in `checkOAuth`, OAUTH_SECRET_NAMES, oauthUsable), `connectors/index.ts` exports, `oauth/{redirect,callback,store,refresh,revoke,start}.ts`, `routes/oauth-callback.ts`, `jobs/connections-oauth-refresh.ts`, `notifications/kinds.ts`, `procedures/connections.ts`, the contract `connections.ts`, migrations 3740/3741 and `server-admin/src/procedures/delete.ts`.

## Problems found

1. **Low (accuracy), docs/ARCHITECTURE.md, Tables.** The text said `platform.oauth_states` holds "tenant, user, connection and the sealed verifier", and that the table is "reached only through" the three definer functions. In fact the user id is not a column. It sits inside the sealed `code_verifier_box`, together with the verifier and the start host. And `erp_admin` also has the table verbs, which the tenant deletion uses. **Fixed:** I added one bullet with the exact columns, the 10-minute life, the 20-live-row limit (`OAUTH_STATE_LIMIT`) and who holds which privilege.
2. **Low (completeness), docs/ARCHITECTURE.md, Procedures table.** `NOT_FOUND` was not listed. Both procedures return it when the tenant has no connection with that id (`ConnectionNotFoundError`, mapped in `procedures/connections.ts`). **Fixed:** I added one line under the table.
3. **Low (completeness), docs/HOWTO.md, "Add a connector with OAuth", step 2.** The fixed-host rule left out what `defineConnector` actually enforces: an OAuth connector needs `hosts.fixed` (`fromSetting` is refused), and each OAuth URL must be `https` with no port, user info or fragment. **Fixed:** I reworded that step. It is in the step's own new section, so no other track's text was changed.

The done-when check compares `docs/ARCHITECTURE.md` against HEAD and must show 0 deleted lines. That is why fixes 1 and 2 are new lines, not edits.

## Checked, no change needed

- **HOWTO:** the line "OAuth is not supported" is replaced by a pointer (the one change the brief allows). All nine `oauth` fields, the reserved names, `Bearer {{secret:oauthAccessToken}}` (matches `oauth-fake.ts`), the 60-second refresh before a call, the env variable names, the redirect URL (`OAUTH_CALLBACK_PATH`, `platformAppHost()`), `oauthUsable`, the client-credentials rule and the fake vendor (`defineFakeOAuthConnector`, `createTestEgress`) all match the code.
- **ARCHITECTURE:** these all match the code:
  - the flow, the peek and take, the 400 answer `oauth_state_invalid`, and the `/settings/connections?oauth=ok|failed&code=` redirects;
  - where the tokens live (`openTokens` is not exported);
  - the 30-second lease, the audit row `connection.oauth.lease` and `OAuthLeaseLostError`;
  - the 15-minute retry for client credentials;
  - the job (1800 s, 20 per run, 15 s budget, `again` after 60 s), the notification kind and its subject `{connectionId, code}`;
  - the exports for TSCH2 and TINT2.
- **RUNBOOK:** these match the code: the notification defaults (inbox, instant email), the link, the status fields, that a new sign-in clears the failure (`refresh_failed_at = null` in `storeTokens`), the schedule, and the line on tenant deletion (`delete.ts` line 62).
- **BUILD_REPORT:** the readings match `autobuild/reports/TOAUS11.md`. The reviews for TOAUS01–08 and 10 exist, and `FABLE_OWED.md` has their rows (lines 114–122). F-29 is closed, and `findings.mjs --report` passes.
- **UI_DEFERRED:** the row matches the row given in the brief and in `autobuild/SPEC.md` "Screens for later". It sits under "Screens deferred until the owner's mockups".
- **.env.example:** comments only, no value, no secret. No secret appears in any document.
- **THIRD_PARTY.md:** rows exist for the two files that TOAUS02 ported (`pkce.ts`, `authorizeUrl` of `flow.ts`). No other TOAU file says it was ported. Nothing was copied from a forbidden source.
- **HUMAN_TODO.md:** unchanged, as the brief requires.
- **Duplicates (rule 15):** no duplicate was found. The documents describe code that reuses the existing registry, egress gate, secret box and `platformAppHost` (DECISIONS lines 2649–2667). There is no other PKCE or OAuth code in `packages`.
- **Edits to other tracks' text:** none. The step only added lines, apart from the sanctioned HOWTO line.
- **Frozen contract files:** none changed.

## Commands run after the fixes

- `pnpm verify`: "verify: ok in 746.2 s", exit 0.
- These all exited 0: `node tools/checks/report.mjs --extras`, `owner-docs.mjs`, `findings.mjs --report`, `env-example.mjs` and `pnpm check:licences`.
- `git diff --numstat HEAD -- docs/ARCHITECTURE.md docs/RUNBOOK.md docs/HUMAN_TODO.md docs/BUILD_REPORT.md`: `3 0 docs/ARCHITECTURE.md`, so 0 deleted lines.
- `docs/HOWTO.md` contains "OAuth is not supported" 0 times.
