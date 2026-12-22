// `templates.aiPropose` (design part 13, 2.32, 4.4 "Staff"; attack case T13E 4): the builder help
// on a template draft. Staff holding `templates.write` describe a page, fields or a workflow and
// get proposed draft operations in the shape `templates.draftApply` takes, with the draft after
// them; nothing is written to the template (applying stays `templates.draftApply`).
//
// The same `proposeDraftOps` of `@erp/server` the tenant procedure calls, given what the template
// preview gives: every object kind but `role` and every feature on. Its inputs come from the
// platform's template tables alone (`getTemplateDraftWithBase` of the template store, on the admin
// role's platform connection): a template has no records and no tenant, so no tenant connection
// is opened on any path and nothing of a tenant reaches the model. The run takes the default route
// and is not metered per tenant; each call that reached the model leaves the request's one staff
// audit row with its tokens and model (never the description: `REDACTED_INPUT` of `../audit.ts`),
// and one staff member makes at most `STAFF_AI_DAILY_LIMIT` calls per UTC day, counted under a key
// of their own (`ai-builder-staff:<staff id>:<UTC day>`), which no tenant's
// `ai-requests:<tenant id>:<UTC day>` can equal.
import { effectiveConfig, FEATURE_KEYS, OBJECT_KINDS } from '@erp/config';
import { BuilderRunError, countDailyKey, proposeDraftOps } from '@erp/server';
import { ModelUnavailableError } from '@erp/server/adapters';
import { getTemplateDraftWithBase } from '../config/index.ts';
import { inStore } from '../config/store-conn.ts';
import { impl } from './base.ts';
import { checkId, mapped } from './templates.ts';

/** The most `templates.aiPropose` calls of one staff member in one UTC day. */
export const STAFF_AI_DAILY_LIMIT = 200;

/** The daily counter of one staff member; `countDailyKey` adds the UTC day. */
export const staffAiKey = (staffId: string): string => `ai-builder-staff:${staffId}`;

/** Every kind a template object may have, but `role`: a proposal never touches permissions. */
const TEMPLATE_KINDS = OBJECT_KINDS.filter((kind) => kind !== 'role');

export const templatesAiPropose = impl.templates.aiPropose.handler(
  async ({ input, context, errors }) => {
    checkId(errors, input.templateId);
    if (!(await countDailyKey(staffAiKey(context.staff.staffId), STAFF_AI_DAILY_LIMIT))) {
      throw errors.VALIDATION({ data: { issues: [{ path: 'aiRequests', code: 'daily_limit' }] } });
    }
    // The draft and the document the store applies operations on, read in one transaction.
    const { draft, base } = await mapped(errors, () =>
      inStore((conn) => getTemplateDraftWithBase(conn, input.templateId)),
    );
    if (input.pageId !== undefined) {
      // Only a live page of this draft: any other id answers as an unknown one.
      const live = effectiveConfig({ layers: [], doc: draft.doc }).objects;
      if (!live.some((o) => o.id === input.pageId && o.kind === 'page')) {
        throw errors.VALIDATION({ data: { issues: [{ path: 'pageId', code: 'not_found' }] } });
      }
    }

    let proposal: Awaited<ReturnType<typeof proposeDraftOps>>;
    try {
      proposal = await proposeDraftOps({
        owner: 'template',
        doc: draft.doc,
        layers: [],
        base,
        patches: false,
        allowedKinds: TEMPLATE_KINDS,
        features: FEATURE_KEYS,
        description: input.description,
        focus: input.focus,
        ...(input.pageId !== undefined ? { pageId: input.pageId } : {}),
        // A template's own keys never start with `x_` (configuration.md §1.4).
        keyPrefix: '',
      });
    } catch (error) {
      if (error instanceof ModelUnavailableError) {
        // The tokens the failure reports are kept in the row all the same.
        await context.audit.record(undefined, {
          detail: { tokens: error.tokens, model: null, error: error.reason },
        });
        throw errors.AI_UNAVAILABLE({ data: { reason: error.reason } });
      }
      if (error instanceof BuilderRunError) {
        await context.audit.record(undefined, {
          detail: { tokens: error.tokens, model: null, error: 'failed' },
        });
      }
      throw error;
    }
    const detail = { tokens: proposal.tokens, model: proposal.model };
    if (proposal.stop === 'refusal') {
      await context.audit.record(undefined, { detail: { ...detail, error: 'refusal' } });
      throw errors.AI_DECLINED({ data: { model: proposal.model } });
    }
    await context.audit.record(undefined, { detail });
    return {
      ops: proposal.ops,
      summary: proposal.summary,
      issues: proposal.issues,
      doc: proposal.doc,
    };
  },
);
