// `checklists`: checklists on any record (docs/design/part-50.md 6.1, track TPREP1), feature
// `checklists.core`. `checklists.templates.*` are the templates a checklist is started from: any
// member reads them, an administrator (grant `customize`) writes a draft, publishes it as a version
// that never changes, archives a template and takes the document of its origin as a draft.
//
// `doc` is the document of `@erp/preparation` (`ChecklistDoc`) as plain JSON: the server judges it
// with `parseChecklistDoc` and answers with the place of each fault (`doc.sections.0.items.1.key`).
// An id of another workspace is `NOT_FOUND`, a stale `expectedVersion` `CONFLICT` with the reason
// `version`: the client reads the template again. No answer holds a person's id.
import { z } from 'zod';
import { procedure } from '../meta.ts';
import { jsonObjectSchema, localizedTextSchema } from '../schemas/config.ts';

const member = { feature: 'checklists.core', scope: 'tenant' } as const;
const admin = { ...member, grant: 'customize' } as const;

/** The most record types, and the most classes, one template names. */
export const CHECKLIST_OFFER_MAX = 100;
/** Characters of a class key and of an origin key. */
export const CHECKLIST_CLASS_KEY_MAX = 100;
export const CHECKLIST_ORIGIN_KEY_MAX = 200;

/** A template without its document. */
export const checklistTemplateSchema = z.object({
  /** Null for a template of an origin that nobody used or changed yet: `originKey` names it. */
  id: z.string().nullable(),
  originKey: z.string().nullable(),
  name: localizedTextSchema,
  /** The record types it is offered for; none: every type. */
  typeIds: z.array(z.string()),
  /** The classes it is offered for; none: every class. */
  classKeys: z.array(z.string()),
  /** `origin`: it came with the platform, a pack or a module; `own`: written here. */
  from: z.enum(['own', 'origin']),
  /** A template of an origin of which the company has published a version of its own. */
  changed: z.boolean(),
  /** The origin has another document than the one this template last took from it. */
  newerOrigin: z.boolean(),
  /** For `expectedVersion`; null for one that is not written yet. */
  version: z.number().int().nullable(),
  /** The published version that new checklists take; null before the first one. */
  live: z.object({ id: z.string(), number: z.number().int() }).nullable(),
  /** There is a draft that is not published. */
  draft: z.boolean(),
  archived: z.boolean(),
});

const change = z.object({
  commandId: z.string(),
  id: z.string(),
  expectedVersion: z.number().int().min(1),
});
const originKey = z.string().min(1).max(CHECKLIST_ORIGIN_KEY_MAX);

export const checklists = {
  templates: {
    /**
     * Every template of the workspace, archived ones too, and those of the origins that are not
     * written yet.
     */
    list: procedure({ ...member, effect: 'read' }).output(
      z.object({ templates: z.array(checklistTemplateSchema) }),
    ),

    /**
     * One template with the document of its live version and its draft. An origin that is not
     * written yet answers its own document as `doc`.
     */
    get: procedure({ ...member, effect: 'read' })
      .input(z.union([z.strictObject({ id: z.string() }), z.strictObject({ originKey })]))
      .output(
        z.object({
          template: checklistTemplateSchema,
          doc: jsonObjectSchema.nullable(),
          draft: jsonObjectSchema.nullable(),
        }),
      ),

    /**
     * Writes the draft. `expectedVersion` null makes a new template with the `id` the client made
     * (`too_large` at the limit `checklists.templates`). The name and where the template is offered
     * hold at once; the document holds from `publish` on.
     */
    save: procedure({ ...admin, effect: 'change' })
      .input(
        z.object({
          commandId: z.string(),
          id: z.string(),
          expectedVersion: z.number().int().min(1).nullable(),
          name: localizedTextSchema,
          typeIds: z.array(z.string()).max(CHECKLIST_OFFER_MAX),
          classKeys: z
            .array(z.string().min(1).max(CHECKLIST_CLASS_KEY_MAX))
            .max(CHECKLIST_OFFER_MAX),
          doc: jsonObjectSchema,
        }),
      )
      .output(checklistTemplateSchema),

    /**
     * Makes the draft the live version. A document that was published before gets no second version.
     * `keys_changed` names each item or option whose key meant something else in a published
     * version.
     */
    publish: procedure({ ...admin, effect: 'change' })
      .input(change)
      .output(checklistTemplateSchema),

    /** Hides the template from starting, or brings it back; checklists under way keep it. */
    archive: procedure({ ...admin, effect: 'change' })
      .input(change.extend({ archived: z.boolean() }))
      .output(checklistTemplateSchema),

    /**
     * Takes the present document of the origin as the draft, in the place of a draft that is
     * there. `expectedVersion` null: only when no draft and no version of the company's own is there.
     */
    takeOrigin: procedure({ ...admin, effect: 'change' })
      .input(
        z.object({
          commandId: z.string(),
          originKey,
          expectedVersion: z.number().int().min(1).nullable(),
        }),
      )
      .output(checklistTemplateSchema),
  },
};
