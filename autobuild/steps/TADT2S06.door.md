# The door in main, read for TikTok (24 December 2026, main 60cd040ec)

Read by a Sonnet agent, for TADT2S05 and TADT2S06. The pure functions ran (`checkRequest`, `checkAccount`, `staysInAccount`), not
`sendWire` or `sendDiscovery`. Read it again when main has moved on: lines may differ.

**Fixtures.** 81 recorded requests of the TikTok wire. Managed row: 68 pass, 13 refused. Connected row: 70 pass, 11 refused. Every refusal is
meant (discovery and manager calls, which pass at their own doors) or comes from how the probe built its rows. No ordinary account operation is refused.

**Attack cases.** 69 of 69 door cases ran, 61 as expected.

- Four cases are not refused in `main` yet (isolation, managed accounts, severity medium). TADM repairs it in TADMS07b. Which cases, and how: the
  orchestrator says it in the prompt, not in a pushed file (order 685).
- attack-53 to 56: refused as expected, but the code is `manager_call`, not `other_manager`. A name, not a behaviour: correct the case.

**`/identity/get/` with our Business Center**: refused for managed, connected (also when our Business Center is the row's parent) and discovery
(`accounts.ts:799-801`, `discovery.ts:54-56`). One state is still to be judged by
TADT2S06, with a case; the orchestrator says which in the prompt (order 685).

**`sendManager` has no row for `/identity/get/`** (`MANAGER_CALLS` in `accounts.ts`). TADM brings it. Until then no door answers the yes or no
about a managed account's identity: TADT2S05 checks that TADM's row is there before TADT2S06 closes the path.

**`identity_authorized_bc_id`**: role `manager` with `ofIdentity` (`accounts.ts:97`, `184-185`). Equal to the parent, also twice with two videos:
passes. Another Business Center, or no parent: `other_manager` (`accounts.ts:830-831`). `staysInAccount` alone says true there and relies on
`checkAccount`. Taken out only inside `creative_list[].creative_info` with type `BC_AUTH_TT` (`reach.ts:246-270`). Nothing is left to build here.

**The two new paths are not in the list** `TIKTOK_CALLS` (`reach.ts:227-236`), so a managed account cannot send them:

- `GET creative/cta/recommend/`: add the path.
- `POST creative/portfolio/create/`: add the path, **and** `asset_ids` in the body is a member the door does not know (`accounts.ts:89-100`), so the
  path alone does not open it.

Connected rows are not affected. TADT2S06 adds both, each named, each with an attack test, read in Fable review 1. Every request of a managed row
carries `objects`.
