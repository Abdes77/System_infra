# Track T15P: reviews owed to Fable

Fable did not run (autobuild/CHAIN.md, "Fable reviews wait for the owner"; autobuild/CHAIN_C.md difference 4). Each line below ran on opus at high instead, by an agent that did not see the work. All lines are open.

- T15P T15PS01a: review of the fail-safe provider choice rule (`taxProviderChoice`) and the input checks that must never echo an address, id or key — commits: 4ac70b035, 910066b4b
- T15P T15PS03: review of the Stripe driver's calculations: the secret key in the Authorization header, the Stripe-Account header, no key or address in logs, the error mapping — commits: c7ee2e712, db3a80ff2
- T15P T15PS04: review of transactions and reversals: the key on two more posts and a read, the idempotency keys that decide whether a tax transaction is recorded twice — commits: e0ea62838, 0301033a6
- T15P T15PS05: review of the start-up refusal without `STRIPE_TAX_API_KEY`, the fake refused in production, and the test seam — commits: 7aabbaccd, 6c6f9a3b7
- T15P T15PS06: the security pass and threat-model rows of the adapter, and their review — commits: 718e1dc01, 3a18c9203
- T15P plan review: completeness and architecture critic of the plan (was fable high, ran on opus high) — commits: 74f440bb7
