# 023. The AI layer

**Status (7 December 2026): Holds, with changes.** The principle holds and is built: the AI reads only through the record store with the user's own permissions. Built in the MVP (extra `ai.chat`, part of the paid plan and on in practice once `ANTHROPIC_API_KEY` and `AI_MODEL` are set, R60; `docs/DECISIONS.md`, S096): a read-only chat block whose tools list, total and describe records through the record store; the provider sits behind the `askModel` adapter, built with the Vercel AI SDK (`ai` 7.1 with `@ai-sdk/anthropic`), not the official Anthropic SDK, and calls Anthropic's own API, not Amazon Bedrock's EU profile; the server keeps no conversation (the block holds it on screen); at most six model turns per question; a daily limit per tenant (`limits.aiRequests`, default 200); requests and tokens counted per tenant and day. Models, decided by the owner on 7 December 2026 (`docs/REQUIREMENTS.md` section 10, C2): the best model by default on every plan (today Claude Opus 5.5), Claude Fable 5.2 where a task needs it, and a cheaper model only for a task where measurement shows it performs as well; the code has no default (`AI_MODEL`). The harness, the loop that runs the model's turns and tools, is the platform's own (`packages/server/src/procedures/ai.ts`); the choice of harness for what comes next is the section "Harness" below, added at the owner's request. Not built: actions with confirmation, help for builders, usage limits by plan, the evaluation set, stored conversations and a model route that keeps EU data in the EU (roadmap group F13). Until that route exists, EU tenants' AI requests are processed outside the EU, which the owner accepted (`docs/REQUIREMENTS.md` section 3, B1); zero data retention at the provider is vendor check E5.

- **Status:** accepted, 5 December 2026; revised the same day after the independent review (decision 027)
- **Reversibility:** easy for the model and provider (they sit behind an adapter); hard for the principle that the AI acts only through the user's permissions, which must never be relaxed.
- **Covers:** provider access, grounding in tenant data, permission checks, metering, evaluation; the AI chat block.

## In plain language

The AI assistant is treated as **a very fast colleague who is logged in as the user it is helping**. It has no private route to the database. To read or change anything it goes through the same record engine and the same named commands, with the same permissions, as the person talking to it, and it must ask for confirmation before changing data. That single rule is what guarantees that the AI cannot show a sales rep the cost prices they are not allowed to see, and cannot mix one tenant's data into another's answers.

Two further rules close the less obvious routes. **Answers are shown as plain text and the platform's own screen components only** (no images loaded from the internet, no web content), so a planted instruction cannot make the assistant smuggle data out through something the browser fetches. And **a conversation ends when the user's permissions change**, so an old chat cannot keep showing what the user may no longer see.

Models are rented from a provider through an adapter, so the provider can be changed. Usage is counted per tenant and limited by plan, because AI is the one running cost that grows with how much people use it rather than with how many tenants exist.

## Options considered (facts checked 5 December 2026)

### Model access

| Option | Finding | Verdict |
| --- | --- | --- |
| **Claude through the official Anthropic TypeScript SDK, behind the platform's own adapter interface** | Current models and list prices per million tokens (input / output): Claude Opus 5.5 `claude-opus-5-5` $4 / $20; Claude Sonnet 5.5 `claude-sonnet-5-5` $2 / $10; Claude Haiku 5.5 `claude-haiku-5-5` $0.10 / $0.50 (prompts up to 100k tokens). Repeated context can be cached and re-read at a small fraction of the input price. API data is not used for training without permission. https://platform.claude.com/docs/en/about-claude/pricing | **Chosen** on 5 December 2026; the MVP uses the Vercel AI SDK instead, behind the same kind of adapter |
| Vercel AI SDK 7 (one library for many providers) | Version 7.1, Apache-2.0, provider-neutral tool calling and chat streaming helpers. https://github.com/vercel/ai/releases | Runner-up. The platform already isolates every vendor behind its own adapter; the official SDK receives new model features first. Adopt if a second provider must be supported in production. **Used by the MVP** inside the `askModel` adapter (`docs/SPEC.md` section 4). |
| A gateway service in front of the models (Cloudflare AI Gateway, Vercel AI Gateway, OpenRouter) | Adds another party that sees prompts; logging is on by default on some. https://developers.cloudflare.com/ai-gateway/observability/logging/ | Rejected: not needed, widens data exposure |

### Where EU tenants' AI requests are processed

| Option | Finding |
| --- | --- |
| Anthropic's own API | Inference location can be set to "us" or "global" only. **There is no EU option.** https://platform.claude.com/docs/en/manage-claude/data-residency |
| **Claude on Amazon Bedrock, EU inference profile** | Processing stays in European regions (EU countries plus London and Zurich); AWS is the data processor; about 10 % dearer. https://platform.claude.com/docs/en/build-with-claude/claude-in-amazon-bedrock |
| Claude on Google Cloud, `eu` multi-region | Equivalent; about 10 % dearer. https://platform.claude.com/docs/en/build-with-claude/claude-models-on-google-cloud/google-managed |
| OpenAI, Mistral | Both offer EU processing at a similar 10 % uplift. Available as alternative adapters. |

**Decision:** EU-cell tenants are served through **Amazon Bedrock's EU profile** (AWS is already a vendor for email and file storage, decisions 020 and 021); North American tenants through Anthropic's API with inference pinned to the US. The official SDK has a client for each, so this is configuration per cell, not different code. This is the target for roadmap group F13; the MVP calls Anthropic's API directly. (Superseded in part, Status above: in the kept stack AWS is a vendor from launch for the nightly copies (item 1.12) but not for email, AI or files yet, because email goes through Resend and file storage is not built, Amazon S3 being planned for F2; and the MVP uses the Vercel AI SDK, not the official SDK. Claude on Bedrock's EU endpoints behind `askModel` stays the exit for EU-only processing, `docs/plan/STACK.md`.)

## Decision

### Models

The owner's rule (`docs/REQUIREMENTS.md` section 10, C2), replacing the first version of this section (Sonnet on the launch plan, Opus for upper plans):

- **Every AI feature on every plan starts on the best model**, today Claude Opus 5.5 (`claude-opus-5-5`, $4 / $20 per million tokens in / out, checked 7 December 2026).
- **Claude Fable 5.2** (`claude-fable-5-2`, $8 / $40), Anthropic's most capable model, is used for a task where the evaluation set shows it answers better, for example long multi-step actions or building a template. It requires Anthropic's 30-day data retention and is not available under zero data retention unless Anthropic authorizes it (E5).
- **A cheaper model** (Claude Sonnet 5.5 at $2 / $10, Claude Haiku 5.5 at $0.10 / $0.50) is used for a task only when the evaluation set shows it performs as well on that task. Before switching model, the cheaper lever is tried first: the same best model at a lower effort setting, which often holds quality on simple tasks and keeps one prompt cache.
- The model and effort used by each AI feature are settings, not code (in the MVP the variable `AI_MODEL`, with no default in code). Prices: https://platform.claude.com/docs/en/about-claude/pricing
- A model can decline a request; the adapter always checks for this and shows a clear message. Opus 5.5 and Fable 5.2 can hand a declined request to a named fallback model inside the same call; the adapter turns this on and records which model answered.

### Harness

Added 7 December 2026 at the owner's request. The **harness** is the code around the model: it sends the conversation, runs the tools the model asks for, asks the user to confirm actions, keeps the conversation within limits and records usage. For this platform the harness is where the safety rules live (tools run with the user's own permissions, nothing is written without confirmation, a conversation closes when permissions change, usage is metered per tenant), so the choice matters as much as the model. Facts below checked 7 December 2026 against Anthropic's API documentation.

| Option | What it is | For this platform | Verdict |
| --- | --- | --- | --- |
| **Own harness on the official Anthropic SDK** (`@anthropic-ai/sdk`: a loop written by the platform, or the SDK's tool runner, which runs the loop over tools the platform defines) | The platform writes the loop (today about one file, `packages/server/src/procedures/ai.ts`) and calls the API. New model features arrive in the official SDK first: effort control, refusal fallbacks, prompt caching, compaction of long conversations, task budgets. | Every safety rule stays in the platform's code and its tests. Runs inside the platform's own functions, so time limits of the hosting apply to long answers (streaming keeps them visible). Works with zero data retention when it is arranged. | **Chosen for everything that touches tenant data**: chat, actions with confirmation, background tasks. The `askModel` adapter moves from the Vercel AI SDK to the official SDK when F13 starts; the adapter interface stays, so another provider remains possible (`docs/REQUIREMENTS.md` section 10). |
| Open-source harness (the Vercel AI SDK's own agent loop, used by the MVP only for single turns; agent frameworks such as Mastra or LangGraph) | A library runs the loop, provider-neutral. | Puts a further layer between the permission code and the model without adding anything the platform's loop lacks; features of new models arrive later than in the official SDK. | Rejected as the loop. The Vercel AI SDK stays only until the switch above. |
| **Harness run by the provider** (Anthropic's Managed Agents, in beta) | Anthropic runs the loop and a separate workspace (a container) per session; the platform's own tools can still be called back on the platform's server, so permissions stay enforced there. Sessions are stored at Anthropic until deleted; billed per session time on top of tokens; not eligible for zero data retention; not offered on Bedrock. | Strong for long, multi-step work that is not tenant data: drafting a template or a set of pages from a description, staff help in the admin app, long reports over data staff export for it. Weak for tenant chat: conversations would be stored outside the tenant's database and outside the EU, and deletion per tenant becomes a second system to keep right. | **Evaluate for staff-side builder help** (F13, F18) once it leaves beta; not for tenant data unless storage, retention and region fit the data-processing agreement. |
| Claude Agent SDK (Claude Code as a library: file, shell and web tools built in) | A full coding agent that runs where the platform hosts it. | Built for work on files and code, which tenants never do; its built-in tools would have to be switched off for tenant use. | Not for tenant features. Possible later for staff scripts (F18) or internal tooling. |

How the choice is checked: the evaluation set below runs each candidate (harness, model and effort) on the same tasks and compares answer quality, cost per completed task and time to answer; a change of harness or model is made only when the numbers show it.

### How the assistant is grounded in a tenant's data

- It is given the tenant's **metadata** (record types, fields, labels, the user's language) trimmed at serve time to what the user's roles may see, so it knows what exists. A field the user may not see is absent from that description: the assistant does not learn that it exists.
- It is given **tools**, each a thin wrapper over the record engine and the named commands that the screens and the public API use: search records, query and aggregate, read a record, list workflows, and *propose* an action. Every limit that applies to the user applies to the tool: row scopes, field rules, masked history, the search rule (every match tested again on the fields the user may see, `docs/contracts/permissions.md` section 5.2; this record first said sensitive fields are outside free-text search), the rollup rule and the guard on large record types (decisions 012 and 022). A computed field counts as sensitive when any of its inputs is.
- Tools run **on the server, inside the user's own session**. The model never receives a credential, and neither does the browser: the app authenticates with a session cookie that scripts cannot read (HttpOnly), and no access token or provider key exists in the page (decision 014). The model provider is called from the server only.
- It has **no other access**: no database connection, no network, no files outside what the tools return.
- Record contents are treated as untrusted data, never as instructions. This matters because a record's text could contain a planted instruction (prompt injection). The safeguards are structural, not a matter of asking the model to behave: tools run with the user's permissions only; nothing is written without the user pressing confirm; and the rendering rule below leaves no channel through which an answer could send data out of the conversation.
- Semantic search over long text and documents (embeddings stored with `pgvector` in the tenant's own database) is a later addition and will go through the record engine like everything else.

### How answers are shown

An answer can contain exactly two things:

1. **Plain text**, with simple formatting (headings, lists, emphasis).
2. **Platform components** chosen by the assistant from a fixed list: a record chip (a small link to a record), a small table, a chart, a proposed-action card. A component holds *references* (which record, which fields), not copies of values; it loads its data through the record engine with the viewer's permissions, like any other block.

Nothing else is rendered: **no HTML, no remote images, no embedded content, and no link is fetched or previewed automatically.** Web addresses in an answer appear as inert text. This closes the best-known way of stealing data through an assistant, in which planted text persuades the model to output an image address that carries private data to an attacker's server when the browser loads it.

### Actions with confirmation

The assistant never writes directly. It produces a **proposed command** (the same command objects the screens use: create record, update fields, start workflow). The app shows the user exactly what will change; on confirmation the app, not the AI, sends the command. The audit trail records "by user X, proposed by AI".

### Help for builders

For staff and tenant admins building pages, the assistant produces **proposed edits to a draft** (the same draft a person edits in the builder, decision 009): validated against the configuration schemas, shown in preview, applied or discarded by the person. It cannot publish, and it can only propose what the person themselves is allowed to change. This is roadmap group F13; the builder it works on exists since the MVP.

### Isolation, privacy, retention

- Each request contains one tenant's context only. No shared memory between tenants, no cross-tenant caches built by the platform, no fine-tuning on tenant data.
- **Conversations are stored per user** in the tenant's own database, visible to that user only, subject to the tenant's retention settings, export and deletion.
- **Re-opening a conversation re-checks permissions.** The components in old answers load their data again through the record engine, so they show only what the user may see today. Text the model wrote can paraphrase data, and text cannot be re-checked field by field, so a stricter rule covers it: every conversation records the user's permission counter (`authz_epoch`, decision 012) at the time it was held, and **when that counter changes the conversation is closed**. A closed conversation cannot be continued (so earlier tool results are never fed back to the model), and its text is no longer shown to that user. The user simply starts a new one.
- Tenants can switch AI off entirely; plans can exclude it.
- **Provider retention.** Anthropic's API deletes inputs and outputs within 30 days by default, but content flagged by its safety systems may be kept up to 2 years (open question E5); zero retention is a contract option (https://platform.claude.com/docs/en/manage-claude/api-and-data-retention). On Bedrock, AWS's terms apply. **Zero data retention is to be requested from each model provider before AI chat is switched on**; the request and the answer are tracked in `docs/OPEN_QUESTIONS.md` (E5). Until it is confirmed in writing, the default (up to 30 days at the provider, and up to 2 years for flagged content) is what the data-processing agreement states. Each provider in use goes in the subprocessor list (`docs/HUMAN_TODO.md` item 12.4).

### Metering and limits

- Every model call records tokens in and out, model, feature, user and tenant into `ai_usage`, summed daily and reported to the platform's `usage_daily` through the authenticated internal call that carries all usage figures (decision 006).
- **What one question costs is a range, not a number: about $0.06 to $0.25** on list prices, depending on the model, how much of the tenant's metadata and conversation is in context, and how many tool calls the answer needs. The low end assumes the mid-priced model or a short question with prompt caching working; the high end is the best model with several tool calls and little caching. Since the owner's rule makes the best model the default, plans are priced against the upper end until real usage is measured, and a task moved to Fable 5.2 costs about twice as much per token (`docs/plan/COSTS.md`).
- Each plan includes a monthly AI allowance; beyond it the tenant is either stopped or billed per use through Stripe meters, per plan.
- Per-user and per-tenant rate limits (applied in the API, where the user is known) prevent runaway loops; each conversation has a maximum number of tool steps and a maximum length.
- Stable context (instructions, the tenant's metadata) is placed first so the provider's prompt caching applies; this is the main cost control. Metadata is trimmed per role set, so users with the same roles share a cached prefix and users with different roles never do.

### Evaluation

- A **test set of realistic questions per module** with expected tool calls and answers, run on every change to prompts, tools or model version.
- The **permission matrix** (decision 012) runs through the assistant too: logged in as a restricted role, it must not reveal hidden fields or rows, through answers, search, totals, history or the metadata it describes.
- **Injection tests:** records seeded with hostile instructions must not cause any tool call the user did not ask for.
- **Rendering tests:** an answer that contains an image address, HTML or a link must cause no network request from the browser.
- **Permission-change test:** removing a role mid-conversation closes the conversation and hides its text.
- **Canary test:** the assistant, used as tenant A, must never produce tenant B's marker strings (decision 006).
- Results are tracked over time so a model upgrade is a measured decision.

## Consequences

- The AI cannot exceed the user's permissions, by construction rather than by instruction.
- Every assistant answer costs several model calls: about $0.06 to $0.25 per question. At scale this is the largest variable cost (see `docs/plan/COSTS.md`) and must be priced into plans.
- Answers are plainer than in consumer chat products: no pictures from the web, no rich embedded content. That is the price of closing the data-smuggling route.
- A change to a user's roles ends their open conversations. This is occasionally inconvenient and always safe.
- The chat streaming and tool loop are the platform's own: a few hundred lines. The MVP calls the model through the Vercel AI SDK inside `askModel`; the switch to the official SDK comes with F13 (section "Harness").
- EU processing costs about 10 % more and depends on AWS.

## When to revisit

- Anthropic's own API offers EU processing: simplify to one route.
- A customer requires a specific other provider: add an adapter, or adopt the Vercel AI SDK inside the adapter. (Superseded: the MVP already uses the Vercel AI SDK inside `askModel`, so another provider is a change inside that adapter; Status above.)
- Newer models change the price-quality balance: rerun the evaluation set and adjust the per-feature settings.
