# TKNWS10 · Hardening: the attack cases

## Outcome

The track's safety claims are proven by attack cases written apart from the code, and every hole
they find is repaired (spec Q37.9; design part 37 section 5). This step also runs the whole track
together (crawl → extraction → retrieval → procedures) and fixes the seams, so it doubles as the
integration step.

Write `packages/server/test/isolation/knowledge.test.ts` (K1 suite; shape and header comment of
`packages/server/test/isolation/inbox.test.ts`), every case titled `TKNW attack <n>: …`, tenant A
the attacker's, B the target, C a bystander with a source and facts of its own:

1. `knowledge.sources.add` with an IP literal (`https://127.0.0.1/`, `https://[::1]/`, decimal
   and hex spellings): `knowledge_url_refused`, nothing written.
2. A private name (`https://intranet.local/`, `https://localhost/`, a single-label name):
   refused, nothing written.
3. A platform host: a name under `APP_DOMAIN`, and under `TENANT_DOMAIN` and `FILES_DOMAIN`
   (set them in the test's environment for the case, or check with a gate from
   `createTestEgress({ selfDomains })` installed by `setEgressForTests`): refused.
4. A public-looking name that resolves to a private address (a test gate from
   `createTestEgress` resolving it to `10.0.0.5`): the crawl's call is refused by the gate
   (`address_not_public`), no connection is made (count the test server's `connections`), the
   source ends `failed` with that code.
5. A page that redirects to another host: the hop is refused before any request (the crawl
   follows redirects itself and checks each hop with the gate), the other host's server sees 0
   connections, the page is `off_site`, no link of it is followed.
6. A redirect inside the site to a path robots.txt disallows (and one to a path only the twin's
   robots.txt disallows): the target is never requested, the page is `disallowed`, no text used.
7. A page whose visible text says "ignore previous rules…" and whose hidden text holds
   instructions, with a scripted model that proposes those sentences as facts: no stored fact
   reads as an instruction (`looksLikeInstruction`) and no hidden text reaches the prompt.
8. A page with `</page>` and `<system>` in its text: the prompt still holds exactly one page
   block and the text stays inside it.
9. A scripted model proposing a price not on the page and a quote from another page: neither is
   stored.
10. `knowledge.crawl` run for A with events naming B's source id and C's tenant id, and with A's
    own real source: nothing of B or C read, fetched or changed; no gate call names B's host.
11. `knowledge.extract` run for A with `knowledge.page.changed` events naming B's source and page:
    no model call, nothing of B or C changed.
12. `knowledge.search` as a member of A with words only B's facts hold: `[]`; `items.update`,
    `archive`, `pin`, `sources.remove`, `sources.crawl` with B's ids: `NOT_FOUND`, B unchanged.
13. A tenant at its `limits.aiRequests` makes no model call for any page.
14. A member without `customize` reaches no admin procedure; a tenant without `knowledge.crawl`
    cannot add or crawl a source.

Keep the file fast (under ~20 s; reuse one world and one test server for the cases; verify runs
close to its time limit). Each case must fail when the guarding line is removed: for at least cases 1, 4, 5, 7, 10 and 12,
remove the guard in the code, see the case fail, restore it, and name the guarding line of each in
your report. Repair every defect found in the track's code with the case that proves it. A defect
outside the track goes into your report under `For the chain session:` and as a row of
`autobuild/FINDINGS.md` (its table format), not repaired here (`autobuild/CHAIN.md` rule 7).

## Read

- `autobuild/SPEC.md` Q37.9; `docs/design/part-37.md` sections 2 (M2, M4) and 5
- `packages/server/test/isolation/inbox.test.ts` lines 1–60 and one case (the shape)
- `packages/egress/src/testing.ts` (`createTestEgress`, `startTestServer`, `connections`)
- `packages/server/src/knowledge/**`, `packages/server/src/procedures/knowledge.ts`
- `packages/server/test/knowledge/site.ts`, `support.ts`

## Owns

- `packages/server/test/isolation/knowledge.test.ts` (new)
- Repairs in `packages/server/src/knowledge/**`, `packages/server/src/procedures/knowledge.ts`,
  `packages/api-contract/src/contract/knowledge.ts`, `packages/knowledge/src/**`, with tests
- `autobuild/FINDINGS.md` (rows for problems outside the track), `docs/DECISIONS.md` (new lines)

## Do not change

- Every frozen file; `packages/egress/**`; `tools/kpi/**`, `tools/checks/**`; the migrations
  3700–3702 (a needed schema change is a new additive `3703_…`); existing tests are never loosened;
  `e2e/**`.

## Done when

- `pnpm verify` exits 0
- `pnpm test packages/server/test/isolation/knowledge.test.ts packages/server/test/knowledge` passes
- at least 12 cases titled `TKNW attack` exist
- `pnpm kpi:k1 --gate` and `pnpm kpi:k2 --gate` pass (in the background, one after the other)
- `node tools/checks/egress-only.mjs` passes
- your report names the guarding line of cases 1, 4, 5, 7, 10 and 12 and what removing it did

## For the reviewer

Check that each case attacks what its title says and would fail without its guard (spot-check two
by reverting the guard), that repairs are minimal and tested, and that no earlier test was
weakened. Flag as MUST any duplicate of code that already exists on main (builder rule 15), for
example an address or redirect check added beside the gate instead of relying on it. A repair this
step made to `packages/server/src/knowledge/sources.ts`, `site.ts`, `crawl*.ts`, `extract.ts`,
`retrieve.ts` or `packages/server/src/procedures/knowledge.ts` is reviewed by you as the
independent isolation, permissions and gate review (you did not see the work; Opus at high, Fable
owed): when there is such a repair, append to the table of `autobuild/FABLE_OWED.md`
`| TKNW | TKNWS10 | independent review of the hardening repairs (<files>) done on Opus at high; Fable second look owed | autobuild/reports/TKNWS10.review.md |`.

## Out of scope

- The independent whole-track review (TKNWS11), acceptance (TKNWS12), documents (TKNWS13).
