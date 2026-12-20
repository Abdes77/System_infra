// `email.document`: the root of an e-mail template, with the slot `body` (design part 10, section
// 4.2). `emailParts` walks the body. Without `typeId` the e-mail is about no record: the scope
// loses its printed record, so the blocks that need one print empty.
import type { DocNode } from '../model.ts';
import {
  type BlockNode,
  buildTree,
  definePrint,
  type PrintCtx,
  type PrintNeed,
  type PrintNotice,
  type PrintWalk,
  type Scope,
} from '../walk.ts';
import { PRINT_TYPE_KEY, printedRecord } from './common.ts';
import { type EmailSettings, emailSettingsDef } from './settings/email.ts';
import { textFormulas } from './settings/segments.ts';

/**
 * The scope an e-mail's blocks print in: the given scope when it prints a record of the
 * template's `typeId`, otherwise the scope without `page.$typeId` (no printed record).
 */
export function emailScope(settings: EmailSettings, scope: Scope): Scope {
  const printed = printedRecord(scope);
  if (settings.typeId !== undefined && printed?.typeId === settings.typeId) return scope;
  if (!scope.page || !Object.hasOwn(scope.page, PRINT_TYPE_KEY)) return scope;
  const { [PRINT_TYPE_KEY]: _dropped, ...page } = scope.page;
  return { ...scope, page };
}

export const emailDocument = definePrint<EmailSettings>({
  ...emailSettingsDef,
  feature: 'print.emails',
  // The subject's formulas on the record the e-mail is about, every language, once each.
  needs: (settings, scope) => {
    const printed = printedRecord(emailScope(settings, scope));
    if (!printed) return [];
    const formulas = new Set(Object.values(settings.subject).flatMap(textFormulas));
    return [...formulas].map(
      (formula): PrintNeed => ({
        source: 'formula',
        typeId: printed.typeId,
        id: printed.id,
        formula,
      }),
    );
  },
  print: (_settings, _ctx, children) => ({ kind: 'stack', children: children.body ?? [] }),
});

/** The root's settings at the definition's version and valid; `null` when they cannot be. */
function rootSettings(root: BlockNode, walk: PrintWalk): EmailSettings | null {
  const def = walk.registry.get(root.type) ?? emailDocument;
  if (!Number.isInteger(root.v) || root.v < 1 || root.v > def.version) return null;
  let settings: unknown = root.settings;
  if (root.v < def.version) {
    try {
      settings = def.migrate(structuredClone(root.settings), root.v);
    } catch {
      return null;
    }
  }
  const parsed = emailDocument.settings.safeParse(settings);
  return parsed.success ? parsed.data : null;
}

/**
 * The parts of a template whose root is `email.document`: its settings and the body printed in
 * the e-mail's scope (`emailScope`). `null` when the root is not an `email.document` or its
 * settings do not migrate.
 */
export function emailParts(
  root: BlockNode,
  walk: PrintWalk,
  ctx: PrintCtx,
): { settings: EmailSettings; body: DocNode; notices: PrintNotice[] } | null {
  if (root.type !== emailDocument.type) return null;
  const settings = rootSettings(root, walk);
  if (!settings) return null;
  const scope = emailScope(settings, walk.scope);
  const ownWalk: PrintWalk = { ...walk, scope };
  // The caller's context with the e-mail's scope; its methods stay its own (prototype chain).
  const ownCtx: PrintCtx = Object.assign(Object.create(ctx) as PrintCtx, {
    scope: emailScope(settings, ctx.scope),
  });
  const slots = root.slots ?? {};
  const nodes = Object.hasOwn(slots, 'body') ? (slots.body ?? []) : [];
  const notices: PrintNotice[] = [];
  const children: DocNode[] = [];
  for (const node of nodes) {
    const { tree, notices: own } = buildTree(node, ownWalk, ownCtx);
    if (tree.kind === 'stack') children.push(...tree.children);
    else children.push(tree);
    notices.push(...own);
  }
  return { settings, body: { kind: 'stack', children }, notices };
}
