// `aiBuilder.propose` (feature `ai.builder`; design part 13, 2.29, 2.30, 4.4): proposed draft
// operations for the signed-in member, written nowhere. The request path has checked the feature
// (else NOT_FOUND) and that the member holds one of the three edit grants (else FORBIDDEN), read
// from the member's published grants. The handler then reads the draft and its template layers
// exactly as `builder.draftGet` gives them (`draftWithLayers`), takes the object kinds the
// member may change from `ctx.grants` and the tenant's features only (`allowedKindsOf`, never
// `role`, never the input), and hands both to `proposeDraftOps` (`../ai/builder-help.ts`), which
// applies the model's operations to a copy only. The draft's `rev` is unchanged by the call; the
// person applies a proposal through `builder.draftApply`, which runs every check of part 4 again.
//
// The call is metered like `ai.ask`: the same daily allowance (`countDaily` of `../ai-limit.ts`,
// `limits.aiRequests`), one `ai_requests` and each model step's tokens as
// `ai_tokens.builder.propose`. Nothing is counted for a call refused before the model is asked.
import {
  configLimitsOf,
  effectiveConfig,
  limitOr,
  materialize,
  TENANT_KEY_PREFIX,
} from '@erp/config';
import { getPublished } from '@erp/config/server';
import { ModelUnavailableError, type ModelUsage } from '../adapters/model.ts';
import { allowedKindsOf, FOCUS_KINDS, proposeDraftOps } from '../ai/builder-help.ts';
import { routeOf } from '../ai/route.ts';
import { countModelUsage } from '../ai/usage.ts';
import { countDaily, DEFAULT_DAILY_REQUESTS } from '../ai-limit.ts';
import { tenantContext } from '../middleware/context.ts';
import { UsageCounters } from '../usage.ts';
import { impl } from './base.ts';
import { draftWithLayers } from './builder.ts';

/** The feature the builder itself needs; `ai.builder` alone opens no draft. */
const BUILDER_FEATURE = 'builder';
const TASK = 'builder.propose';

/** The token figures `counted` already holds, read back from its items. */
function countedUsage(counted: UsageCounters): ModelUsage {
  const sum = new Map<string, number>();
  for (const item of counted.items('', new Date(0))) sum.set(item.metric, item.value);
  return {
    input: sum.get('ai_input_tokens') ?? 0,
    output: sum.get('ai_output_tokens') ?? 0,
    cacheRead: sum.get('ai_cache_read_tokens') ?? 0,
    cacheWrite: sum.get('ai_cache_write_tokens') ?? 0,
  };
}

/** What `total` holds beyond `counted`, never below zero. */
function beyond(total: ModelUsage, counted: ModelUsage): ModelUsage {
  const less = (a: number, b: number) => Math.max(0, a - b);
  return {
    input: less(total.input, counted.input),
    output: less(total.output, counted.output),
    cacheRead: less(total.cacheRead, counted.cacheRead),
    cacheWrite: less(total.cacheWrite, counted.cacheWrite),
  };
}

export const aiBuilder = {
  propose: impl.aiBuilder.propose.handler(async ({ input, context, errors }) => {
    const t = tenantContext(context);
    if (!t.features.includes(BUILDER_FEATURE)) {
      throw errors.VALIDATION({ data: { issues: [{ path: 'feature', code: 'feature_off' }] } });
    }
    const found = await draftWithLayers(t.db);
    if (!found) throw errors.NOT_FOUND();
    const { draft, layers } = found;
    if (input.draftRev !== draft.rev) throw errors.CONFLICT({ data: { reason: 'draft_rev' } });
    // The document the draft is based on, as the store's `applyOps` call is given it.
    const published = await getPublished(t.db);
    if (!published) throw errors.NOT_FOUND();

    const allowedKinds = allowedKindsOf(t.grants, t.features);
    const focusKinds =
      input.focus === 'any'
        ? allowedKinds
        : FOCUS_KINDS[input.focus].filter((k) => allowedKinds.includes(k));
    if (focusKinds.length === 0) {
      throw errors.VALIDATION({ data: { issues: [{ path: 'focus', code: 'not_allowed' }] } });
    }
    if (input.pageId !== undefined) {
      // Only a live page of this draft: an id of another tenant, a removed page or an object of
      // another kind answer exactly as an unknown id, naming nothing.
      const live = effectiveConfig({ layers, doc: materialize(layers, draft.doc) }).objects;
      if (!live.some((o) => o.id === input.pageId && o.kind === 'page')) {
        throw errors.VALIDATION({ data: { issues: [{ path: 'pageId', code: 'not_found' }] } });
      }
    }

    const limit = limitOr(t.limits.aiRequests, DEFAULT_DAILY_REQUESTS);
    if (!(await countDaily(t.tenant.id, limit))) {
      throw errors.VALIDATION({ data: { issues: [{ path: 'aiRequests', code: 'daily_limit' }] } });
    }
    t.usage?.add('ai_requests', 1);

    // The steps' tokens are counted as each step returns (here first, then on the request's
    // counters), so a run that fails half-way keeps the steps it made, and a failure carrying more
    // usage than the steps reported adds only the rest.
    const steps = new UsageCounters();
    const keep = () => {
      for (const item of steps.items('', new Date(0))) t.usage?.add(item.metric, item.value);
    };
    let proposal: Awaited<ReturnType<typeof proposeDraftOps>>;
    try {
      proposal = await proposeDraftOps({
        owner: 'tenant',
        doc: draft.doc,
        layers,
        base: published.doc,
        patches: true,
        limits: configLimitsOf(t.limits),
        allowedKinds,
        features: t.features,
        description: input.description,
        focus: input.focus,
        ...(input.pageId !== undefined ? { pageId: input.pageId } : {}),
        route: routeOf(t.features),
        usage: steps,
        keyPrefix: TENANT_KEY_PREFIX,
      });
    } catch (error) {
      keep();
      if (error instanceof ModelUnavailableError) {
        const rest = beyond(error.usage, countedUsage(steps));
        countModelUsage(t.usage, TASK, { usage: rest, tokens: rest.input + rest.output });
        throw errors.AI_UNAVAILABLE({ data: { reason: error.reason } });
      }
      throw error;
    }
    keep();
    if (proposal.stop === 'refusal') throw errors.AI_DECLINED({ data: { model: proposal.model } });
    return {
      ops: proposal.ops,
      summary: proposal.summary,
      issues: proposal.issues,
      // The copy holds an update of an object below as the store writes it (a patch entry);
      // the preview gets every body whole, the form `builder.draftGet` gives.
      doc: materialize(layers, proposal.doc),
    };
  }),
};
