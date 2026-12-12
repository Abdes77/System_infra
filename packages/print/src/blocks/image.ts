// `print.image`: the tenant's logo or an image of an attachment field of the printed record
// (design part 10, decision 2.17). The loader reads and checks the bytes; `ctx.image` gives
// `null` when it refused them, and the image prints without data (an empty frame).
import type { DocNode } from '../model.ts';
import { definePrint, type PrintImageRef, type Scope } from '../walk.ts';
import { pickText, printedRecord, recordTypeOf } from './common.ts';
import { type ImageSettings, imageSettingsDef } from './settings/image.ts';

/** The image of the settings; `null` for a field image without a printed record. */
export function imageRef(settings: ImageSettings, scope: Scope): PrintImageRef | null {
  if (settings.source.kind === 'logo') return { kind: 'logo' };
  const printed = printedRecord(scope);
  if (!printed) return null;
  return {
    kind: 'field',
    typeId: printed.typeId,
    id: printed.id,
    fieldId: settings.source.fieldId,
    index: settings.source.index,
  };
}

export const printImage = definePrint<ImageSettings>({
  ...imageSettingsDef,
  feature: 'print.templates',
  needs: (settings, scope) => {
    const ref = imageRef(settings, scope);
    return ref ? [{ source: 'image', ref }] : [];
  },
  print: (settings, ctx) => {
    const ref = imageRef(settings, ctx.scope);
    if (!ref) return null;
    let alt: string;
    if (ref.kind === 'field') {
      const field = recordTypeOf(ctx, ref.typeId)?.fields.find((f) => f.id === ref.fieldId);
      alt = pickText(field?.name, ctx.lang);
    } else alt = ctx.t('print:logo');
    const node: DocNode & { kind: 'image' } = { kind: 'image', data: ctx.image(ref), alt };
    if (settings.widthMm !== undefined) node.widthMm = settings.widthMm;
    if (settings.heightMm !== undefined) node.heightMm = settings.heightMm;
    if (settings.align !== undefined) node.align = settings.align;
    return node;
  },
});
