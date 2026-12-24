> The owner's two documents themselves ("Dealership-features", 27 pages, and "Dealership-build-report", 28 pages) are not kept in this repository, which is public; the owner has them. `inventory.md` carries every feature and the build report's ids, which is what the designs need.

> Made on 23 December 2026 from the owner's two documents; statuses were read from code, specs and designs, nothing was run.
> The documents describe five commercial products, whose functions may be built and whose texts, screens and names are never copied (CLAUDE.md, Licences).

# Which document is the better base for the build plan

**B (Dealership-build-report.pdf) is the base. A (Dealership-features.pdf) stays beside it for detail.**

| | A: feature catalogue, 27 pages | B: build report, 28 pages |
| --- | --- | --- |
| What it is | Market research: what five Swedish suppliers (Wayke, STIRA, DealerPro, Carostock, TradeMatch) say publicly they offer | A scope made from A for "an existing shell", with extra requirements from the owner's scope |
| Author (inferred) | An AI research assistant; no author is named | The same; it cites A |
| Structure | By supplier: 393 entries, 305 sources; the same job appears up to five times | By job: 24 modules, 217 numbered requirements, 4 waves |
| Precision | One or two sentences each. No rules, data or tests, but concrete values | What to build plus one acceptance check each, one end-to-end check and dependencies per module. No data model |
| Limits it states | No product was signed in to; one sitemap was blocked | No source code was available |

**Only in A:** sources; suppliers' names and which features are optional, planned or unclear; concrete values (45-day consignment, 30-day partner links, archiving 16 days after sale, five payout lines, chats deleted within 90 days).

**Only in B:** acceptance checks, order, dependencies; reservations with one winner; which system owns a field; saved units; auction rules and disputes; privacy, recovery and scale checks. Its 04.02 lets the vehicle class change fields and labels: the owner's industry idea in small.

**Where they differ**
- A lists webhooks to an outside CRM and a public website API; B excludes both.
- A marks TikTok and register transfer as planned or outside; B makes them requirements.

**What B gets wrong for us**
- Its labels (build, extend, connect, reuse) are guesses. The inventory replaces them.
- It is written for cars and Sweden; names, fields and providers must move into packs and adapters.
- It does not design the choice of industry; our first wave must be the industry pack and the unit record.
- Its companion tracker (A's entries linked to B's requirements) was not uploaded.

**Conflicts with docs/REQUIREMENTS.md, which wins**
- No public API or webhooks (B p2, p28): section 9 wants both; T09A and T09E are planned.
- iOS and Android apps (B p7, p27, p28): section 2 says web app only.
- No own accounting ledger (B p28): section 7 wants accounting; part 18 is planned.
- Swedish and English at once (B p5, p28): section 7 says English only at launch.
- Visual website editor and custom snippets (B p22): section 19 says a tenant need not build by hand; TWS7 leaves both out.
- Marketplace and auctions (B p26) show companies each other's stock: needs an owner decision and an isolation design.

**Take from A:** the values above as editable defaults, its optional and unclear marks, and its sources.
