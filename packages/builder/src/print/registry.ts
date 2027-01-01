// The registry the builder works with (design part 10, sections 4.2 and 7; step TUI10S09): the
// given blocks and the thirteen inner print blocks of `@erp/blocks/template-parts`, which no app's
// first load registers. The builder is a lazy chunk, so they stay out of it.
//
// A company with `print.emails` and without `print.templates` designs e-mail templates: for it the
// parts carry `print.emails` (so the canvas draws them) and are offered only in a page whose root is
// `email.document`.
import { type AnyBlockDefinition, type BlockRegistry, createRegistry } from '@erp/blocks';
import { registerTemplateParts } from '@erp/blocks/template-parts';
import type { BlockNode } from '@erp/config';

/** The definitions that are offered in an e-mail template only. */
const emailOnly = new WeakSet<AnyBlockDefinition>();

/** A new registry with everything of `registry` and the inner print blocks it lacks. */
export function builderRegistry(
  registry: BlockRegistry,
  features: readonly string[],
): BlockRegistry {
  const parts = createRegistry();
  registerTemplateParts(parts);
  const out = createRegistry();
  for (const def of registry.list()) out.register(def);
  const emails = features.includes('print.emails') && !features.includes('print.templates');
  for (const part of parts.list()) {
    if (out.get(part.type)) continue;
    if (!emails) {
      out.register(part);
      continue;
    }
    const own: AnyBlockDefinition = { ...part, feature: 'print.emails' };
    emailOnly.add(own);
    out.register(own);
  }
  return out;
}

/** Whether `def` may be added to a page whose root block is of the type `rootType`. */
export function offeredIn(def: AnyBlockDefinition, rootType: string | undefined): boolean {
  return !emailOnly.has(def) || rootType === 'email.document';
}

/**
 * The record type the blocks of a template read: that of its root (`print.document`,
 * `email.document`), from which the pickers of an inner block offer the fields. Undefined for any
 * other page.
 */
export function templateTypeOf(root: BlockNode | undefined): string | undefined {
  if (root?.type !== 'print.document' && root?.type !== 'email.document') return undefined;
  const { typeId } = root.settings;
  return typeof typeId === 'string' ? typeId : undefined;
}

/**
 * Whether a page with this root has a document to preview for a company with these features: a
 * print template with `print.templates`, an e-mail template with `print.emails`.
 */
export function previewsDocument(
  rootType: string | undefined,
  features: readonly string[],
): boolean {
  if (rootType === 'print.document') return features.includes('print.templates');
  return rootType === 'email.document' && features.includes('print.emails');
}
