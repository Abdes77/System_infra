// `aiBuilder`: builder help (design part 13, 2.29, 2.30, 4.4). One procedure: a description of a
// page, fields or a workflow becomes proposed draft operations in the exact shape
// `builder.draftApply` takes, with the draft after them (for the preview) and the issues found.
// Nothing is written: the person applies the operations through `builder.draftApply`, which runs
// every grant and kind check again. Feature `ai.builder` (off unless granted), any of the three
// edit grants of the kinds a proposal may touch; the handler also needs `builder`.
import { BUILDER_FOCUSES, ID_PATTERN } from '@erp/config';
import { z } from 'zod';
import { procedure } from '../meta.ts';
import { configDocSchema, draftOpSchema } from '../schemas/config.ts';

/** The longest description, and the most operations one proposal holds. */
export const AI_BUILDER_DESCRIPTION_MAX = 2000;
export const AI_BUILDER_OPS_MAX = 60;

/**
 * A proposal: the operations (as `builder.draftApply` takes them), a summary for the person, the
 * issues left after the one repair round, and the draft with the operations applied, in the form
 * `builder.draftGet` gives it.
 */
export const aiBuilderProposalSchema = z.object({
  ops: z.array(draftOpSchema).max(AI_BUILDER_OPS_MAX),
  summary: z.string(),
  issues: z.array(z.object({ path: z.string(), code: z.string(), message: z.string().optional() })),
  doc: configDocSchema,
});
export type AiBuilderProposal = z.infer<typeof aiBuilderProposalSchema>;

export const aiBuilder = {
  /**
   * Proposed changes to the caller's draft, only of the object kinds the caller's grants open
   * (never `role`). `draftRev` must be the draft's `rev` (else `CONFLICT` `draft_rev`); without
   * `builder` the answer is `VALIDATION` `feature_off`; a focus none of whose kinds the caller
   * may change is `VALIDATION` at `focus` (`not_allowed`); a `pageId` that is no live page of the
   * draft is `VALIDATION` at `pageId` (`not_found`). Counted like `ai.ask`, against the same
   * daily limit (`daily_limit`). A tenant whose AI tokens of the month reached its quota
   * `ai.tokens_month` gets `QUOTA_EXCEEDED` (when limits are enforced).
   */
  propose: procedure({
    feature: 'ai.builder',
    scope: 'tenant',
    effect: 'spend',
    quota: 'ai.tokens_month',
    grant: ['config.edit.pages', 'config.edit.data', 'config.edit.workflows'],
  })
    .input(
      z.object({
        description: z.string().min(1).max(AI_BUILDER_DESCRIPTION_MAX),
        focus: z.enum(BUILDER_FOCUSES),
        pageId: z.string().regex(ID_PATTERN).optional(),
        draftRev: z.number().int(),
      }),
    )
    .output(aiBuilderProposalSchema),
};
