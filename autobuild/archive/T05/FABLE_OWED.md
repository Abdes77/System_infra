# Fable reviews owed by track T05

- T05 T05S02: independent review of the sign-in tables, the `auth_*` and `signin_*` definer functions, the `client-role.allow.json` and tenancy §1.3 change (design 5.5) — commits: 1309dd4a, c08ddff1
- T05 T05S03a: independent review of `effectivePolicy` against design 2.5 (fallbacks), `deployedMethods` and the start-up refusal of the local-only provider settings — commits: eebca04c, 2842a528
- T05 T05S03b: independent review of the allow-list by host and switch, the three router conditions, `auth-routes.test.ts` and tenancy §7/§7.1 — commits: 5fa17a3e, dbf5b78e
- T05 T05S04: independent review of the session rule (no request input reaches the session columns, renewal off, `signin_session_touch`, old sessions, per-request cost, R-A second layer, tenancy §6.1/§6.4/§6.6) — commits: 2bf3ddbe, af7ddc84
- T05 T05S05: independent review of the hand-off carrying the sign-in (acceptance rule and clock, invited people, `host`, `next`, support hand-offs, tenancy §6.3/§3) — commits: 15a4c075, d71148d3
- T05 T05S06: independent review of the tenant policy (grant and step-up, `own_session`, the race with a sign-in, looser policy lengthens nothing, `signin.sessionsEnd`, tenancy §6.5) — commits: e671378e, 6ec32dd6
- T05 T05S07a: independent review of password sign-in (no password without the emailed code, equal answers, limits, nothing logged) and of the 11 rewritten dormancy assertions (one in the frozen `auth-routes.test.ts`) — commits: 45f20766, fe8114d6
- T05 T05S08a: independent review of the authenticator challenge, the step cookie, enrolment and backup codes, the end of weak sessions — commits: 9de25a26, 9194839d
- T05 T05S08b: independent review of enrolment-only sessions, `gateSession`, R-A/R-B at the hand-off and the totp-removal rule — commits: 5dad8bbd, 626bcb60
- T05 T05S09: independent review of passkeys (origin and rpID, user verification, our freshness gate, `signin_session_add_passkey`) — commits: a7fd9e7a, 35e91aed
- T05 T05S10: independent review of staff passkeys and `signin.authenticatorRemove` (router gate before the library, the mark, who may remove, what is written and sent) — commits: 64b52a90, a1d8bf30
- T05 T05S11: independent review of account and devices (a person reaches only their own sessions and credentials, no token leaves the server) — commits: 4381ac51, 297e61ee
- T05 T05S13: independent review of Google and Microsoft sign-in (the six rules of design 2.13, verified address and Microsoft claims, local-only settings, no token stored) — commits: a241f3f3, 2fef9da1
- T05 T05S14a: threat-model pass over the finished flows (design 5.5 "The whole"): findings and the `docs/THREAT_MODEL.md` sign-in section, run on Opus at high — commits: 1eaf4b2e
- T05 T05S14b: independent review of the repairs of T05S14a's findings and the completed attack cases and takeover rows — commits: 37f04a9a, df4aa64c
- T05 plan review: completeness and architecture critic of the plan (was fable high, ran on opus high) — commits: c124c07
