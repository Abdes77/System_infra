# Reviews of T09A owed to Fable

All done: on 23 December 2026 the end-to-end review of T09AS14 ran on Fable at high and covered the code of T09AS01 to
T09AS14, the two frozen clauses included (`reports/T09AS14.review.md`). It found nothing that needed a change. No line is open.

- T09A T09AS02: independent sign-in review of the API key (format, hash and constant-time compare, one read inside one tenant), of the credential registry (`tenantOf`, prefixes, what a later kind can change) and of the scrubber's new pattern — commits: see step — done
- T09A T09AS03: independent isolation and permissions review of the moves on the shared request path (error mapping, base context, fresh tenant state) and of `roleAccess` and the §5.8 rules moved out of `rolePrincipal` and `resolveConfig` — commits: see step — done
- T09A T09AS04: independent permissions review of `withKeyAccess`, `accessContext` and `serviceRecordTypes` (no user, no grant, never a draft, no shared totals, no hidden field) — commits: see step — done
- T09A T09AS05: independent review of the `commandId` per key on the write path of every record (migration 0902, `claimCommand`) and of the frozen `docs/contracts/records.md` §6.14 — commits: see step — done
- T09A T09AS06: independent sign-in and isolation review of the `/api/v1` stage (order of refusals, what a caller without a key may cost, one identical 401, cookie never read, only public procedures, plain error answers, route limit and front door) and of the frozen `docs/contracts/tenancy.md` §6.8 — commits: see step — done
- T09A T09AS09: independent permissions review of the delegation in `apiKeys.create` (the caller's rights read in the write, fresh sign-in, support session and preview, `coverIssues` and `conditionIssues`, the race at the limit), of the lock-exempt `list` and `revoke` and of the key shown only once — commits: see step — done
- T09A T09AS14: independent end-to-end review of the hardened path (stage, key, access, procedures, job, migrations, restore) — commits: see step — done
