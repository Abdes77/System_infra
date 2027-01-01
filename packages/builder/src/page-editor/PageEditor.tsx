// The page editor (S060): the page list, the tree of the selected page's blocks with add, move,
// nest, duplicate and remove, the settings and events of the selected block, and the page's own
// title, parameters, variables and role limits. Every edit becomes a `DraftOp` through the store.
import { type AnyBlockDefinition, blockAudiences, settingsJsonSchema } from '@erp/blocks';
import type { Action, BlockNode, JsonObject, PageBody } from '@erp/config';
import { newId } from '@erp/db/id';
import { text, useTranslation } from '@erp/i18n';
import { Button } from '@erp/ui';
import { Suspense, useEffect, useMemo, useState } from 'react';
import { useBuilder } from '../context.tsx';
import { TypeScopeProvider } from '../forms/context.tsx';
import { emptySettings } from '../forms/index.ts';
import { lazySection } from '../lazy-section.tsx';
import { PortalNote, portalRolesIn, rolePickerRoles } from '../portal-notes.tsx';
import { offeredIn, previewsDocument, templateTypeOf } from '../print/registry.ts';
import { PORTAL_FEATURE } from '../roles-editor/portal-model.ts';
import { limitsOf } from '../source.ts';
import { NewPage } from '../starters/index.ts';
import { AddBlock } from './AddBlock.tsx';
import { BlockPanel } from './BlockPanel.tsx';
import { BlockTreeView } from './BlockTreeView.tsx';
import { draftModes, lookupsOf, useSame } from './lookups.ts';
import { metaValid, PageMeta } from './PageMeta.tsx';
import { canonical, raiseNode } from './raise.ts';
import {
  allChildren,
  countNodes,
  depthOf,
  duplicateBlock,
  findNode,
  idsIn,
  insertBlock,
  locate,
  moveBlock,
  nestBlock,
  PAGE_DEPTH_MAX,
  type Place,
  removeBlock,
  slotNames,
  unnestBlock,
  updateBlock,
} from './tree.ts';

// The visual mode is a chunk of its own, fetched only when a tenant that has `editor.visual`
// switches to it; a tenant without the feature never loads it. When it cannot be loaded the page
// says so in its place, and switching to it again asks anew.
const PuckEditor = lazySection(() => import('../puck/PuckEditor.tsx').then((m) => m.PuckEditor));
// The preview of a template's document, a chunk of its own with the parts that draw it.
const DocumentPreviewPanel = lazySection(() =>
  import('../print/DocumentPreviewPanel.tsx').then((m) => m.default),
);

/** The feature that switches on the visual (drag-and-drop) mode of the page editor. */
export const VISUAL_FEATURE = 'editor.visual';

export function PageEditor() {
  const { t, i18n } = useTranslation('builder');
  const { store, registry, features, pageId, setPageId, newBlockType, setNewBlockType, viewsNote } =
    useBuilder();
  const limits = limitsOf(store.state);
  const page = store.pages.find((p) => p.id === pageId);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [notice, setNotice] = useState<string | null>(null);
  const [mode, setMode] = useState<'tree' | 'visual'>('tree');
  const canVisual = features.includes(VISUAL_FEATURE);
  const visual = canVisual && mode === 'visual';

  // A page starts with its top block selected.
  useEffect(() => {
    setSelectedId(null);
    setNotice(null);
  }, [pageId]);

  // `store.objects` is made from `store.state`, so both change together.
  const lookups = useSame(
    useMemo(
      () => ({
        ...lookupsOf(store.objects, { modes: draftModes(store.state), features }),
        viewsNote,
      }),
      [store.objects, store.state, features, viewsNote],
    ),
  );
  const roles = useMemo(() => rolePickerRoles(store.objects), [store.objects]);
  // The draft's portal roles; none without the feature, and then nothing is counted.
  const portalRoles = useMemo(
    () => (features.includes(PORTAL_FEATURE) ? portalRolesIn(store.objects) : []),
    [store.objects, features],
  );
  const pages = useMemo(
    () =>
      [...store.pages].sort((a, b) =>
        text(a.body.title, i18n.language).localeCompare(text(b.body.title, i18n.language)),
      ),
    [store.pages, i18n.language],
  );
  const rootType = page?.body.root.type;
  const defs = useMemo(
    () => registry.list().filter((d) => features.includes(d.feature) && offeredIn(d, rootType)),
    [registry, features, rootType],
  );
  const defOf = (type: string) => registry.get(type);

  const body = page?.body;
  const root = body?.root;
  const selected = root ? (findNode(root, selectedId ?? root.id) ?? root) : undefined;

  /** Changes the page's block tree; refuses what would leave the page's limits. */
  function change(
    fn: (root: BlockNode) => BlockNode | undefined,
    options: { select?: string; delayMs?: number; source?: string; valid?: boolean } = {},
  ) {
    if (!page) return;
    let refused = false;
    store.editPage(
      page.id,
      (b) => {
        const next = fn(b.root);
        if (!next) return undefined;
        if (countNodes(next) > limits.pageNodes || depthOf(next) > PAGE_DEPTH_MAX) {
          refused = true;
          return undefined;
        }
        return { ...b, root: next };
      },
      {
        delayMs: options.delayMs ?? 0,
        ...(options.source ? { source: options.source } : {}),
        ...(options.valid === undefined ? {} : { valid: options.valid }),
      },
    );
    setNotice(
      refused ? t('pages.limit', { nodes: limits.pageNodes, depth: PAGE_DEPTH_MAX }) : null,
    );
    if (options.select && !refused) setSelectedId(options.select);
  }

  function add(def: AnyBlockDefinition, place: Place) {
    if (!root) return;
    const node: BlockNode = {
      id: newId(),
      type: def.type,
      v: def.version,
      settings: emptySettings(settingsJsonSchema(def)) as JsonObject,
    };
    store.setInvalid(`settings:${node.id}`, !def.settings.safeParse(node.settings).success);
    const textDef = registry.get('text');
    const rootSlots = slotNames(root, defOf(root.type));
    if (rootSlots.length === 0 && place.parentId === root.id) {
      // The top block holds no other blocks: a text block goes around it.
      if (!textDef) return;
      const wrapper: BlockNode = {
        id: newId(),
        type: 'text',
        v: textDef.version,
        settings: emptySettings(settingsJsonSchema(textDef)) as JsonObject,
        children: [root, node],
      };
      change(() => wrapper, { select: node.id });
      return;
    }
    change((r) => insertBlock(r, place, node), { select: node.id });
  }

  function remove(id: string) {
    if (!root) return;
    const gone = findNode(root, id);
    const at = locate(root, id);
    if (!gone || !at) return;
    for (const dead of idsIn(gone)) store.setInvalid(`settings:${dead}`, false);
    change((r) => removeBlock(r, id), { select: at.parent.id });
  }

  /**
   * Settings the block's schema refuses stay on screen and hold the page back (store.ts). A block
   * whose settings changed is stored in its current version (raise.ts).
   */
  function setSettings(node: BlockNode, value: Record<string, unknown>, valid: boolean) {
    const def = defOf(node.type);
    change(
      (r) =>
        updateBlock(r, node.id, (n) => {
          const next = { ...n, settings: value as JsonObject };
          return def && canonical(value) !== canonical(n.settings) ? raiseNode(def, next) : next;
        }),
      { delayMs: 300, source: `settings:${node.id}`, valid },
    );
  }

  function setAction(node: BlockNode, event: string, action: Action | undefined) {
    change(
      (r) =>
        updateBlock(r, node.id, (n) => {
          const { on: _, ...rest } = n;
          const on = { ...(n.on ?? {}) };
          if (action) on[event] = action;
          else delete on[event];
          return Object.keys(on).length > 0 ? { ...rest, on } : rest;
        }),
      { delayMs: 300, source: `action:${node.id}` },
    );
  }

  /** The roles a block is shown to; none chosen removes the member (everyone sees it). */
  function setNodeRoles(node: BlockNode, list: string[]) {
    change((r) =>
      updateBlock(r, node.id, (n) => {
        const { roles: _, ...rest } = n;
        return list.length > 0 ? { ...rest, roles: list } : rest;
      }),
    );
  }

  function setMeta(next: PageBody) {
    if (!page) return;
    store.editPage(page.id, () => next, {
      delayMs: 300,
      valid: metaValid(next, limits.rolesPerItem),
      source: `meta:${page.id}`,
      from: page.body,
    });
  }

  // The container a new block goes into: the selected block when it holds blocks, else the top.
  const selectedSlots = selected ? slotNames(selected, defOf(selected.type)) : [];
  const target = selected && selectedSlots.length > 0 ? selected : root;
  const nameOf = (n: BlockNode) => t(`pages.block.${n.type}`, { defaultValue: n.type });

  // On a page that names a portal role, the blocks the portal does not draw.
  const portalPage = portalRoles.some((r) => body?.roles?.includes(r.id));
  const forMembersOnly = (n: BlockNode) => {
    const def = defOf(n.type);
    return def !== undefined && !blockAudiences(def).includes('portal');
  };
  const countMembersOnly = (n: BlockNode): number =>
    allChildren(n).reduce((sum, c) => sum + countMembersOnly(c), forMembersOnly(n) ? 1 : 0);
  const unseen = portalPage && root ? countMembersOnly(root) : 0;

  return (
    <div data-slot="page-editor" className="grid gap-4 lg:grid-cols-[14rem_1fr]">
      <nav aria-label={t('pages.list')} data-slot="page-list" className="flex flex-col gap-1">
        <h2 className="m-0 text-base font-medium">{t('pages.list')}</h2>
        <NewPage />
        {pages.length === 0 ? (
          <p className="text-sm text-muted-foreground">{t('pages.none')}</p>
        ) : (
          <ul className="m-0 flex list-none flex-col gap-1 p-0">
            {pages.map((p) => (
              <li key={p.id}>
                <Button
                  type="button"
                  variant={p.id === pageId ? 'secondary' : 'ghost'}
                  size="sm"
                  className="w-full justify-start"
                  aria-current={p.id === pageId ? 'page' : undefined}
                  data-page-key={p.key}
                  onClick={() => setPageId(p.id)}
                >
                  {text(p.body.title, i18n.language) || t('pages.untitled')}
                </Button>
              </li>
            ))}
          </ul>
        )}
      </nav>

      {!page || !body || !root || !selected || !target ? (
        <p className="text-sm text-muted-foreground">{t('pages.choose')}</p>
      ) : (
        <div data-slot="page-work" className="flex min-w-0 flex-col gap-4">
          {/* "New page" moves the focus here once it has made one. */}
          <h2 data-slot="page-heading" tabIndex={-1} className="m-0 text-lg font-semibold">
            {text(body.title, i18n.language) || t('pages.untitled')}
          </h2>
          {portalRoles.length > 0 ? (
            <PortalNote>{unseen > 0 ? t('portal.blocks', { count: unseen }) : ''}</PortalNote>
          ) : null}
          {notice ? (
            <p role="alert" className="text-sm text-destructive">
              {notice}
            </p>
          ) : null}

          {canVisual ? (
            <fieldset
              aria-label={t('pages.visual.mode')}
              data-slot="editor-mode"
              className="m-0 flex gap-1 border-0 p-0"
            >
              {(['tree', 'visual'] as const).map((m) => (
                <Button
                  key={m}
                  type="button"
                  size="sm"
                  variant={mode === m ? 'secondary' : 'outline'}
                  aria-pressed={mode === m}
                  data-mode={m}
                  onClick={() => setMode(m)}
                >
                  {t(`pages.visual.${m}`)}
                </Button>
              ))}
            </fieldset>
          ) : null}

          {visual ? (
            <Suspense
              fallback={
                <p role="status" className="text-sm text-muted-foreground">
                  {t('pages.visual.loading')}
                </p>
              }
            >
              <PuckEditor />
            </Suspense>
          ) : (
            // The document stands under the editor, and beside it from 1280 px.
            <div className="flex min-w-0 flex-col gap-4 xl:flex-row xl:items-start">
              <div className="flex min-w-0 flex-1 flex-col gap-4">
                <section aria-label={t('pages.blocks')} className="flex flex-col gap-3">
                  <h3 className="m-0 text-base font-medium">{t('pages.blocks')}</h3>
                  <AddBlock
                    defs={defs}
                    type={newBlockType}
                    onType={setNewBlockType}
                    target={{
                      id: target.id,
                      name: target.id === root.id ? t('pages.root') : nameOf(target),
                      slots: slotNames(target, defOf(target.type)),
                    }}
                    wraps={slotNames(target, defOf(target.type)).length === 0}
                    blocked={
                      slotNames(target, defOf(target.type)).length === 0 && !registry.get('text')
                    }
                    onAdd={add}
                  />
                  <BlockTreeView
                    root={root}
                    selectedId={selected.id}
                    onSelect={setSelectedId}
                    defOf={defOf}
                    onMove={(id, delta) => change((r) => moveBlock(r, id, delta))}
                    onMoveOut={(id) => change((r) => unnestBlock(r, id))}
                    onMoveInto={(id, place) => change((r) => nestBlock(r, id, place))}
                    onDuplicate={(id) => {
                      let copy: string | undefined;
                      change((r) => {
                        const done = duplicateBlock(r, id, newId);
                        copy = done?.id;
                        return done?.root;
                      }, {});
                      if (copy) setSelectedId(copy);
                    }}
                    onRemove={remove}
                  />
                </section>

                {/* An inner block of a template picks its fields from the root's record type. */}
                <TypeScopeProvider value={templateTypeOf(root)}>
                  <BlockPanel
                    node={selected}
                    def={defOf(selected.type)}
                    lookups={lookups}
                    page={body}
                    onSettings={(value, valid) => setSettings(selected, value, valid)}
                    onAction={(event, action) => setAction(selected, event, action)}
                    roles={roles}
                    maxRoles={limits.rolesPerItem}
                    onRoles={(list) => setNodeRoles(selected, list)}
                    portalNote={
                      portalRoles.length === 0
                        ? undefined
                        : portalPage && forMembersOnly(selected)
                          ? t('portal.block')
                          : ''
                    }
                  />
                </TypeScopeProvider>
              </div>
              {previewsDocument(root.type, features) ? (
                <Suspense fallback={null}>
                  <DocumentPreviewPanel key={page.id} />
                </Suspense>
              ) : null}
            </div>
          )}

          <details data-slot="page-settings" className="rounded-md border p-3">
            <summary className="cursor-pointer text-base font-medium">
              {t('pages.page.settings')}
            </summary>
            <div className="mt-3">
              <PageMeta
                body={body}
                roles={roles}
                maxRoles={limits.rolesPerItem}
                onChange={setMeta}
              />
            </div>
          </details>
        </div>
      )}
    </div>
  );
}
