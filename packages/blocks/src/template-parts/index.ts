// @erp/blocks/template-parts: the inner print blocks, for the builder and the AI's block catalogue
// only (design part 10, section 4.2). An entry of its own, so that their thirteen settings schemas
// stay out of the first load: no app's first chunk imports it.
import { printBlockSettings } from '@erp/print/blocks/settings';
import { defineBlock } from '../contract.ts';
import type { BlockRegistry } from '../registry.ts';

export { summary } from './summary.ts';

/** The roots of a template are standard blocks of their own. */
const ROOTS = new Set(['print.document', 'email.document']);

/** Registers the thirteen inner print blocks. */
export function registerTemplateParts(registry: BlockRegistry): void {
  for (const half of printBlockSettings) {
    if (ROOTS.has(half.type)) continue;
    registry.register(
      defineBlock({
        type: half.type,
        version: half.version,
        // As a literal, so that the check `feature-keys` reads it; a test holds it to the halves.
        feature: 'print.templates',
        settings: half.settings,
        migrate: half.migrate,
        ...(half.slots === undefined ? {} : { slots: half.slots }),
        component: () => import('./Part.tsx').then((m) => ({ default: m.partOf(half.type) })),
      }),
    );
  }
}
