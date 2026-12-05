# 023. The AI layer

- **Status:** accepted, 5 December 2026
- **Reversibility:** easy for the model and provider (they sit behind an adapter); hard for the principle that the AI acts only through the user's permissions, which must never be relaxed.
- **Covers:** provider access, grounding in tenant data, permission checks, metering, evaluation; the AI chat block.

## In plain language

The AI assistant is treated as **a very fast colleague who is logged in as the user it is helping**. It has no private route to the database. To read or change anything it uses the same API, with the same permissions, as the person talking to it, and it must ask for confirmation before changing data. That single rule is what guarantees that the AI cannot show a sales rep the cost prices they are not allowed to see, and cannot mix one tenant's data into another's answers.

Models are rented from a provider through an adapter, so the provider can be changed. Usage is counted per tenant and limited by plan, because AI is the one running cost that grows with how much people use it rather than with how many tenants exist.

## Options considered (facts checked 5 December 2026)

### Model access

| Option | Finding | Verdict |
| --- | --- | --- |
| **Claude through the official Anthropic TypeScript SDK, behind the platform's own adapter interface** | Current models and list prices per million tokens (input / output): Claude Opus 5.5 `claude-opus-5-5` $4 / $20; Claude Sonnet 5.5 `claude-sonnet-5-5` $2 / $10; Claude Haiku 5.5 `claude-haiku-5-5` $0.10 / $0.50 (prompts up to 100k tokens). Repeated context can be cached and re-read at a small fraction of the input price. API data is not used for training without permission. https://platform.claude.com/docs/en/about-claude/pricing | **Chosen** |
| Vercel AI SDK 7 (one library for many providers) | Version 7.1, Apache-2.0, provider-neutral tool calling and chat streaming helpers. https://github.com/vercel/ai/releases | Runner-up. The platform already isolates every vendor behind its own adapter; the official SDK receives new model features first. Adopt if a second provider must be supported in production. |
| A gateway service in front of the models (Cloudflare AI Gateway, Vercel AI Gateway, OpenRouter) | Adds another party that sees prompts; logging is on by default on some. https://developers.cloudflare.com/ai-gateway/observability/logging/ | Rejected: not needed, widens data exposure |

### Where EU tenants' AI requests are processed

| Option | Finding |
| --- | --- |
| Anthropic's own API | Inference location can be set to "us" or "global" only. **There is no EU option.** https://platform.claude.com/docs/en/manage-claude/data-residency |
| **Claude on Amazon Bedrock, EU inference profile** | Processing stays in European regions (EU countries plus London and Zurich); AWS is the data processor; about 10 % dearer. https://platform.claude.com/docs/en/build-with-claude/claude-in-amazon-bedrock |
| Claude on Google Cloud, `eu` multi-region | Equivalent; about 10 % dearer. https://platform.claude.com/docs/en/build-with-claude/claude-models-on-google-cloud/google-managed |
| OpenAI, Mistral | Both offer EU processing at a similar 10 % uplift. Available as alternative adapters. |

**Decision:** EU-cell tenants are served through **Amazon Bedrock's EU profile** (AWS is already a vendor for email and file storage, decisions 020 and 021); North American tenants through Anthropic's API with inference pinned to the US. The official SDK has a client for each, so this is configuration per cell, not different code.

## Decision

### Models

- **Assistant (chat, actions, builder help):** Claude Opus 5.5 by default.
- **High-volume background tasks** (classifying, summarising, extracting fields from documents, drafting translations of labels): Claude Haiku 5.5.
- The model used by each AI feature is a setting, not code. Claude Sonnet 5.5 is the half-price middle option for the assistant. Which tier each plan gets is a cost decision for the owner (`OPEN_QUESTIONS.md`).
- A model can decline a request; the adapter always checks for this and shows a clear message.

### How the assistant is grounded in a tenant's data

- It is given the tenant's **metadata** (record types, fields, labels, the user's language) trimmed to what the user may see, so it knows what exists.
- It is given **tools**, each a thin wrapper over the public API: search records, query and aggregate, read a record, list workflows, and *propose* an action.
- It has **no other access**: no database connection, no network, no files outside what the tools return.
- Record contents are treated as untrusted data, never as instructions. This matters because a record's text could contain a planted instruction (prompt injection). The safeguards are structural: tools run with the user's permissions only; nothing is written without the user pressing confirm; the assistant cannot send data anywhere outside the conversation.
- Semantic search over long text and documents (embeddings stored with `pgvector` in the tenant's own database) is a later addition and will go through the record engine like everything else.

### Actions with confirmation

The assistant never writes directly. It produces a **proposed command** (the same command objects the screens use: create record, update fields, start workflow). The app shows the user exactly what will change; on confirmation the app, not the AI, sends the command. The audit trail records "by user X, proposed by AI".

### Help for builders

For staff and tenant admins building pages, the assistant produces a **change set** (decision 009): validated against the configuration schemas, shown in preview, applied or discarded by the person. It cannot publish.

### Isolation, privacy, retention

- Each request contains one tenant's context only. No shared memory between tenants, no cross-tenant caches built by the platform, no fine-tuning on tenant data.
- Conversations are stored in the tenant's own database, subject to its retention settings, export and deletion.
- Tenants can switch AI off entirely; plans can exclude it.
- Provider retention: Anthropic's API deletes inputs and outputs within 30 days by default; zero retention is a contract option (https://platform.claude.com/docs/en/manage-claude/api-and-data-retention). On Bedrock, AWS's terms apply. Both go in the subprocessor list.

### Metering and limits

- Every model call records tokens in and out, model, feature, user and tenant into `ai_usage`, rolled up into `usage_daily`.
- Each plan includes a monthly AI allowance; beyond it the tenant is either stopped or billed per use through Stripe meters, per plan.
- Per-user and per-tenant rate limits prevent runaway loops; each conversation has a maximum number of tool steps.
- Stable context (instructions, the tenant's metadata) is placed first so the provider's prompt caching applies; this is the main cost control.

### Evaluation

- A **test set of realistic questions per module** with expected tool calls and answers, run on every change to prompts, tools or model version.
- The **permission matrix** (decision 012) runs through the assistant too: logged in as a restricted role, it must not reveal hidden fields or rows.
- **Injection tests:** records seeded with hostile instructions must not cause any tool call the user did not ask for.
- Results are tracked over time so a model upgrade is a measured decision.

## Consequences

- The AI cannot exceed the user's permissions, by construction rather than by instruction.
- Every assistant answer costs several model calls. At scale this is the largest variable cost (see `COSTS.md`) and must be priced into plans.
- The chat streaming and tool loop are built on the official SDK inside the adapter: a few hundred lines owned by the platform.
- EU processing costs about 10 % more and depends on AWS.

## When to revisit

- Anthropic's own API offers EU processing: simplify to one route.
- A customer requires a specific other provider: add an adapter, or adopt the Vercel AI SDK inside the adapter.
- Newer models change the price-quality balance: rerun the evaluation set and adjust the per-feature settings.
