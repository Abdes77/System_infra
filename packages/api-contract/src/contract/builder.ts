// `builder`: the tenant's draft, publishing and rollback (configuration.md §6, §7). Feature
// `builder`, and the grant that fits each procedure (design part 4, 4.5); only a user with one of
// the five `config.*` grants is given the draft and its layers (§5.10). `customize` implies the
// five. `draftApply` checks each operation against the kind it touches in its handler.
// `themeUpload` stores a logo or an app icon for the theme: feature `builder.theme` (and, in its
// handler, `builder`), grant `config.edit.pages`.
import { CONFIG_EDIT_GRANT_KEYS, CONFIG_GRANT_KEYS } from '@erp/permissions';
import { z } from 'zod';
import { procedure } from '../meta.ts';
import {
  configLayerSchema,
  draftOpSchema,
  draftViewSchema,
  versionInfoSchema,
} from '../schemas/config.ts';

/** Reading the draft and the versions: any of the five builder grants. */
const reader = { feature: 'builder', scope: 'tenant', grant: CONFIG_GRANT_KEYS } as const;
/** Changing the draft: any of the four edit grants; then each operation in the handler. */
const editor = { feature: 'builder', scope: 'tenant', grant: CONFIG_EDIT_GRANT_KEYS } as const;
/** Discarding, publishing and rolling back: `config.publish`. */
const publisher = { feature: 'builder', scope: 'tenant', grant: 'config.publish' } as const;
/** Uploading a file of the theme: `builder.theme` and the grant of pages, navigation and theme. */
const themer = { feature: 'builder.theme', scope: 'tenant', grant: 'config.edit.pages' } as const;

/** What an uploaded file of the theme is: the logo, or one of the three app icons. */
export const THEME_FILE_PURPOSES = ['logo', 'icon192', 'icon512', 'iconMaskable512'] as const;
export type ThemeFilePurpose = (typeof THEME_FILE_PURPOSES)[number];

export const builder = {
  /** The draft and the documents of the template layers under it. */
  draftGet: procedure({ ...reader, effect: 'read' }).output(
    z.object({ draft: draftViewSchema, layers: z.array(configLayerSchema) }),
  ),
  /**
   * Refuses the whole call with `VALIDATION`: `feature_off` at `ops.<index>`, its `message` the
   * feature key the operation needs; at `objects.<id>`
   * `portal_role_grant` (a portal role with a grant) and `audience_changed` (a role whose
   * `audience` differs from the published role, or from the template's when it is not published),
   * the first one found (design part 20, 4.4); and what the format of the document refuses.
   */
  draftApply: procedure({ ...editor, effect: 'change' })
    .input(z.object({ expectedRev: z.number().int(), ops: z.array(draftOpSchema) }))
    .output(draftViewSchema),
  draftDiscard: procedure({ ...publisher, effect: 'change' })
    .input(z.object({ expectedRev: z.number().int() }))
    .output(draftViewSchema),
  publish: procedure({ ...publisher, effect: 'change' })
    .input(
      z.object({
        baseVersion: z.number().int(),
        expectedRev: z.number().int(),
        note: z.string().optional(),
      }),
    )
    .output(versionInfoSchema),
  /** The published versions, newest first. */
  versions: procedure({ ...reader, effect: 'read' }).output(
    z.object({ versions: z.array(versionInfoSchema) }),
  ),
  /**
   * Publishes an earlier version again. Refuses with `VALIDATION` what `publish` refuses of roles
   * and workflows, and `feature_off` at `objects.<id>` for each object of which it would take away
   * or change parts that a feature the workspace does not have governs, its `message` the key of
   * that feature. `expectedVersion`: the published version the caller saw; when another one is
   * published by now, nothing is changed and the answer is `CONFLICT` `stale_base`. Left out, it is
   * not checked, and a version published meanwhile by somebody else stops being the live one.
   */
  rollback: procedure({ ...publisher, effect: 'change' })
    .input(
      z.object({
        toVersion: z.number().int(),
        expectedVersion: z.number().int().optional(),
        note: z.string().optional(),
      }),
    )
    .output(versionInfoSchema),
  /**
   * Stores a file of the theme and gives its id for the theme object. `data` is the file in
   * base64, at most 512 kB decoded. A logo is a PNG, JPEG or WebP, an icon a PNG of 192 by 192
   * (`icon192`) or 512 by 512 pixels, judged by the bytes and not by `contentType`; anything else
   * is `VALIDATION`.
   */
  themeUpload: procedure({ ...themer, effect: 'change' })
    .input(
      z.object({
        purpose: z.enum(THEME_FILE_PURPOSES),
        contentType: z.string(),
        data: z.string(),
      }),
    )
    .output(z.object({ fileId: z.string() })),
};
